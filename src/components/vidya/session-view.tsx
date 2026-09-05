"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowRight, ChevronLeft, Flag, Loader2, PartyPopper, RotateCcw, Sparkles, Trophy, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/lib/vidya/i18n";
import {
  Chapter,
  DiagnosticSession,
  Question,
  pick,
  MASTER_THRESHOLD,
  ProgressRecord,
} from "@/lib/vidya/types";
import type { Lang } from "@/lib/vidya/types";
import {
  applyAnswer,
  pickQuestion,
  startSession,
  pickTarget,
  drillPath,
  getConcept,
  AnswerOutcome,
} from "@/lib/vidya/engine";
import { queueAttempt, saveProgressRow, pendingAttemptCount } from "@/lib/vidya/offline";
import { useVidya } from "@/lib/vidya/store";
import { speak, stopSpeaking } from "@/lib/vidya/speech";
import { QuestionCard } from "./question-card";
import { TutorChat } from "./tutor-chat";
import { ConceptMap, DrillBreadcrumb } from "./concept-map";
import { FractionBar } from "./fraction-visual";

type Phase = "intro" | "question" | "feedback" | "summary";

export function SessionView({
  chapter,
  lang,
  studentId,
  studentName,
  online,
  initialMastery,
  onExit,
  onSyncTick,
  onProgressUpdated,
}: {
  chapter: Chapter;
  lang: Lang;
  studentId: string;
  studentName: string | null;
  online: boolean;
  initialMastery: Record<string, number>;
  onExit: () => void;
  onSyncTick: () => void;
  onProgressUpdated: () => void;
}) {
  const [session, setSession] = useState<DiagnosticSession | null>(null);
  const [phase, setPhase] = useState<Phase>("intro");
  const [question, setQuestion] = useState<Question | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<AnswerOutcome | null>(null);
  const [viaVoice, setViaVoice] = useState(false);
  /** true while the AI writes the next progressive question */
  const [aiLoading, setAiLoading] = useState(false);
  /** how many AI-generated questions this session served */
  const [aiCount, setAiCount] = useState(0);
  /** stems of AI-generated questions, keyed by question id (for the avoid-list) */
  const aiStems = useRef<Map<string, string>>(new Map());
  const askedAt = useRef<number>(Date.now());
  const totalPlanned = 10;

  // ── start ──
  function begin() {
    const s = startSession(chapter, { ...initialMastery }, totalPlanned);
    setSession(s);
    setPhase("question");
    nextQuestionFor(s);
  }

  /** Static question at this concept that has not been asked yet (or null). */
  function unaskedStatic(ch: Chapter, conceptId: string, asked: string[]): Question | null {
    const c = getConcept(ch, conceptId);
    if (!c) return null;
    const unasked = c.questions.filter((q) => !asked.includes(q.id));
    return unasked.length > 0 ? unasked[0] : null;
  }

  /** Ask the AI (via /api/generate → OpenRouter free models) for the next question. */
  async function requestAiQuestion(s: DiagnosticSession): Promise<Question | null> {
    const conceptId = s.cursorId;
    const concept = getConcept(s.chapter, conceptId);
    if (!concept) return null;

    const recentResults = s.attempts
      .filter((a) => a.conceptId === conceptId)
      .slice(-5)
      .map((a) => (a.correct ? "correct" : "wrong"));

    // avoid repeating: stems of already-asked questions (static + AI) at this concept
    const askedHere = s.attempts.filter((a) => a.conceptId === conceptId).slice(-4);
    const avoid: string[] = [];
    for (const a of askedHere) {
      if (a.questionId.startsWith("ai-")) {
        const stem = aiStems.current.get(a.questionId);
        if (stem) avoid.push(stem);
      } else {
        const q = concept.questions.find((x) => x.id === a.questionId);
        if (q) avoid.push(pick(q.stem, lang));
      }
    }

    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "question",
          chapterId: s.chapter.id,
          conceptId,
          lang,
          mastery: Math.round(s.masterySnapshot[conceptId] ?? 0),
          recentResults,
          avoid: avoid.filter((x) => x.length > 0),
          studentName: studentName ?? undefined,
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.ok && data.question) return data.question as Question;
      return null;
    } catch {
      return null;
    }
  }

  async function nextQuestionFor(s: DiagnosticSession) {
    setSelected(null);
    setOutcome(null);
    setViaVoice(false);
    askedAt.current = Date.now();

    // 1) prefer authored static questions that have not been asked yet
    const staticUnasked = unaskedStatic(s.chapter, s.cursorId, s.askedQuestionIds);
    if (staticUnasked) {
      setQuestion(staticUnasked);
      return;
    }

    // 2) static pool exhausted at this concept → AI generates the next
    //    progressive question (difficulty follows live mastery & recent results)
    const st = useVidya.getState();
    const effectiveOnline = st.realOnline && !st.simulatedOffline;
    if (effectiveOnline) {
      setQuestion(null);
      setAiLoading(true);
      const ai = await requestAiQuestion(s);
      setAiLoading(false);
      if (ai) {
        aiStems.current.set(ai.id, pick(ai.stem, lang));
        setAiCount((n) => n + 1);
        setQuestion(ai);
        return;
      }
      // AI failed → fall through to static rotation
    }

    // 3) offline (or AI unavailable) → rotate the static pool deterministically
    const q = pickQuestion(s.chapter, s.cursorId, s.askedQuestionIds);
    setQuestion(q);
    if (!q) {
      // no questions at this concept at all → end
      setPhase("summary");
    }
  }

  // ── answer handling ──
  async function handleSelect(index: number, voice: boolean) {
    if (!session || !question || selected !== null || phase !== "question") return;
    setSelected(index);
    setViaVoice(voice);
    const correct = question.options[index]?.correct ?? false;

    const timeMs = Date.now() - askedAt.current;
    const askedConceptId = session.cursorId;
    const s: DiagnosticSession = { ...session, attempts: [...session.attempts] };
    const result = applyAnswer(s, question.id, askedConceptId, correct, timeMs);
    s.attempts.push({
      questionId: question.id,
      conceptId: askedConceptId,
      correct,
      timeMs,
      drillDown: result.drillDownTo,
    });
    s.askedQuestionIds.push(question.id);
    s.conceptVisits[askedConceptId] = (s.conceptVisits[askedConceptId] ?? 0) + 1;
    s.cursorId = result.nextCursorId;
    if (result.finished || result.goalReached) {
      s.finished = true;
      s.goalReached = (s.masterySnapshot[s.targetId] ?? 0) >= MASTER_THRESHOLD;
    }
    setSession(s);
    setOutcome(result);
    setPhase("feedback");

    // ── persist locally (offline-first) ──
    await queueAttempt({
      studentId,
      studentName: studentName ?? undefined,
      chapterId: chapter.id,
      conceptId: askedConceptId,
      questionId: question.id,
      correct,
      timeMs,
      offline: !online,
      createdAt: Date.now(),
    });
    // reflect the queue state in the header badge (pending count when offline)
    try {
      const pending = await pendingAttemptCount();
      useVidya.getState().setSyncState(pending, useVidya.getState().lastSync);
    } catch {
      /* ignore */
    }
    await persistProgress(s);
    onProgressUpdated();
    if (online) onSyncTick();

    // spoken feedback
    const praise = correct ? t(lang, "correct") : t(lang, "wrong");
    speak(praise, lang);
  }

  async function persistProgress(s: DiagnosticSession) {
    const rows: ProgressRecord[] = [];
    for (const c of chapter.concepts) {
      const score = s.masterySnapshot[c.id];
      if (score === undefined) continue;
      const attemptsOnConcept = s.attempts.filter((a) => a.conceptId === c.id);
      if (attemptsOnConcept.length === 0 && s.masteryStart[c.id] === score) continue;
      rows.push({
        studentId,
        chapterId: chapter.id,
        conceptId: c.id,
        score: Math.round(score),
        attempts: (initialMastery[c.id] !== undefined ? 1 : 0) + attemptsOnConcept.length,
        correct: attemptsOnConcept.filter((a) => a.correct).length,
        mastered: score >= MASTER_THRESHOLD,
        updatedAt: Date.now(),
      });
    }
    for (const r of rows) await saveProgressRow(r);
  }

  function next() {
    if (!session) return;
    if (session.finished) {
      setPhase("summary");
      stopSpeaking();
      return;
    }
    setPhase("question");
    nextQuestionFor(session);
  }

  useEffect(() => {
    return () => stopSpeaking();
  }, []);

  // ── derived ──
  const targetConcept = session
    ? getConcept(chapter, session.targetId)
    : getConcept(chapter, pickTarget(chapter, initialMastery));
  const cursorConcept = session ? getConcept(chapter, session.cursorId) : null;
  const path = session ? drillPath(session) : [];
  const answered = session?.attempts.length ?? 0;
  const correctCount = session?.attempts.filter((a) => a.correct).length ?? 0;

  const remedialConcept = useMemo(() => {
    if (!outcome || !session) return null;
    if (outcome.drillDownTo) return getConcept(chapter, outcome.drillDownTo);
    return getConcept(chapter, session.attempts[session.attempts.length - 1]?.conceptId ?? "");
  }, [outcome, session, chapter]);

  // ── INTRO ──
  if (phase === "intro" || !session) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onExit} className="gap-1 text-stone-500">
            <ChevronLeft className="h-4 w-4" /> {t(lang, "back")}
          </Button>
        </div>
        <Card className="border-amber-200 bg-gradient-to-b from-amber-50 to-white">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
              <span className="rounded-lg bg-amber-500/15 px-2 py-1 text-sm font-semibold text-amber-800">
                {t(lang, "sessionIntro")}
              </span>
              {pick(chapter.title, lang)}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-sm text-stone-600">{t(lang, "sessionIntroHint")}</p>
            {targetConcept ? (
              <div className="rounded-xl bg-white p-3 text-sm border border-amber-200">
                <span className="font-semibold text-amber-800">{t(lang, "goalLabel")} </span>
                {pick(targetConcept.name, lang)}
              </div>
            ) : null}
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-400">
                {t(lang, "chapterMap")}
              </p>
              <ConceptMap chapter={chapter} mastery={initialMastery} lang={lang} cursorId={null} />
            </div>
            <Button
              onClick={begin}
              size="lg"
              className="w-full rounded-xl bg-green-700 text-base font-semibold hover:bg-green-800"
            >
              {t(lang, "begin")} <ArrowRight className="ml-1 h-5 w-5" />
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ── SUMMARY ──
  if (phase === "summary") {
    const gains = Object.keys(session.masterySnapshot)
      .filter((k) => (session.masterySnapshot[k] ?? 0) > (session.masteryStart[k] ?? 0))
      .map((k) => ({
        conceptId: k,
        name: getConcept(chapter, k)?.name,
        from: Math.round(session.masteryStart[k] ?? 0),
        to: Math.round(session.masterySnapshot[k] ?? 0),
      }));
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
        <Card className="border-green-200">
          <CardHeader className="items-center">
            <div
              className={cn(
                "mb-1 flex h-14 w-14 items-center justify-center rounded-full",
                session.goalReached ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"
              )}
            >
              {session.goalReached ? <Trophy className="h-7 w-7" /> : <PartyPopper className="h-7 w-7" />}
            </div>
            <CardTitle className="text-center">
              {session.goalReached ? t(lang, "goalReached") : t(lang, "goalNotReached")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-3 gap-3 text-center">
              {[
                { label: t(lang, "questionsAttempted"), value: answered },
                { label: t(lang, "correctAnswers"), value: correctCount },
                {
                  label: t(lang, "accuracy"),
                  value: answered > 0 ? `${Math.round((correctCount / answered) * 100)}%` : "—",
                },
              ].map((s) => (
                <div key={s.label} className="rounded-xl bg-stone-50 p-3">
                  <p className="text-2xl font-bold text-green-800 tabular-nums">{s.value}</p>
                  <p className="mt-1 text-xs text-stone-500">{s.label}</p>
                </div>
              ))}
            </div>

            {gains.length > 0 ? (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-400">
                  {t(lang, "masteryGain")}
                </p>
                <div className="flex flex-col gap-2">
                  {gains.map((g) => (
                    <div key={g.conceptId} className="flex items-center gap-3 text-sm">
                      <span className="w-36 shrink-0 truncate font-medium">
                        {g.name ? pick(g.name, lang) : g.conceptId}
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100">
                        <div
                          className="h-full rounded-full bg-green-600"
                          style={{ width: `${g.to}%` }}
                        />
                      </div>
                      <span className="w-20 shrink-0 text-right tabular-nums text-stone-500">
                        {g.from}% → {g.to}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <ConceptMap
              chapter={chapter}
              mastery={session.masterySnapshot}
              lang={lang}
              cursorId={null}
            />

            {aiCount > 0 ? (
              <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-violet-600">
                <Sparkles className="h-3.5 w-3.5" />
                {aiCount} × {t(lang, "aiQuestionBadge")}
              </p>
            ) : null}

            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1 rounded-xl"
                onClick={() => {
                  setSession(null);
                  setPhase("intro");
                }}
              >
                <RotateCcw className="mr-1 h-4 w-4" /> {t(lang, "practiceMore")}
              </Button>
              <Button className="flex-1 rounded-xl bg-green-700 hover:bg-green-800" onClick={onExit}>
                {t(lang, "done")}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ── QUESTION + FEEDBACK ──
  const lastAttempt = session.attempts[session.attempts.length - 1];
  const currentConceptOfQuestion = lastAttempt
    ? getConcept(chapter, lastAttempt.conceptId)
    : cursorConcept;
  const wasCorrect = lastAttempt?.correct ?? false;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      {/* top bar */}
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onExit} className="gap-1 text-stone-500">
          <ChevronLeft className="h-4 w-4" /> {t(lang, "exitSession")}
        </Button>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-full bg-green-100 px-2.5 py-1 font-semibold text-green-800">
            {correctCount} ✓
          </span>
          <span className="rounded-full bg-stone-100 px-2.5 py-1 font-medium text-stone-500 tabular-nums">
            {answered}/{totalPlanned}
          </span>
        </div>
      </div>

      {/* drill path */}
      {path.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">
            {t(lang, "pathLabel")}
          </span>
          <DrillBreadcrumb path={path} chapter={chapter} lang={lang} />
        </div>
      ) : null}

      {/* question card */}
      <Card className="border-stone-200 shadow-sm">
        <CardContent className="pt-5">
          {aiLoading && phase === "question" ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center" data-testid="ai-generating">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-violet-100">
                <Loader2 className="h-6 w-6 animate-spin text-violet-600" />
              </span>
              <p className="text-sm font-semibold text-violet-700">{t(lang, "aiGenerating")}</p>
              <p className="text-xs text-stone-400">
                {cursorConcept ? pick(cursorConcept.name, lang) : ""}
              </p>
            </div>
          ) : question && phase === "question" ? (
            <QuestionCard
              key={question.id}
              question={question}
              lang={lang}
              index={answered}
              total={totalPlanned}
              disabled={selected !== null}
              selected={selected}
              revealed={false}
              onSelect={handleSelect}
            />
          ) : question ? (
            <div className="flex flex-col gap-4">
              {/* revealed state */}
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-600">
                  {answered}/{totalPlanned}
                </span>
                <span
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-bold",
                    wasCorrect ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"
                  )}
                >
                  {viaVoice ? `“${t(lang, "speakAnswer")}” · ` : ""}
                  {wasCorrect ? t(lang, "correct") : t(lang, "wrong")}
                </span>
              </div>
              <p className="text-lg font-semibold leading-relaxed sm:text-xl">
                {pick(question.stem, lang)}
              </p>
              {question.visual ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                  <FractionBar visual={question.visual} />
                </div>
              ) : null}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {question.options.map((o, i) => {
                  const isSel = selected === i;
                  return (
                    <div
                      key={i}
                      className={cn(
                        "flex min-h-[52px] items-center gap-3 rounded-xl border-2 px-4 py-3 text-base font-medium",
                        o.correct
                          ? "border-green-500 bg-green-100 text-green-900"
                          : isSel
                            ? "border-red-400 bg-red-50 text-red-800"
                            : "border-stone-200 bg-white opacity-60"
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                          o.correct ? "bg-green-600 text-white" : isSel ? "bg-red-500 text-white" : "bg-stone-100 text-stone-600"
                        )}
                      >
                        {String.fromCharCode(65 + i)}
                      </span>
                      <span className="tabular-nums">{o.text ? pick(o.text, lang) : o.value}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* remedial panel (wrong answer) */}
      {phase === "feedback" && !wasCorrect && remedialConcept ? (
        <Card className="border-amber-300 bg-amber-50/60" data-testid="remedial-panel">
          <CardContent className="flex flex-col gap-4 pt-5">
            <div className="flex flex-col gap-1">
              <p className="flex items-center gap-2 text-base font-bold text-amber-900">
                <Flag className="h-5 w-5" /> {t(lang, "letsBreakDown")}
              </p>
              {outcome?.drillDownTo ? (
                <p className="text-sm text-amber-800">
                  {t(lang, "needsFirst")}:{" "}
                  <span className="font-semibold">{pick(remedialConcept.name, lang)}</span>
                  {outcome?.drillDownTo && session ? (
                    <span className="ml-2 inline-flex items-center gap-1 text-xs text-amber-700">
                      <ArrowRight className="h-3.5 w-3.5" />
                      {t(lang, "simplerQuestionNext")}
                    </span>
                  ) : null}
                </p>
              ) : (
                <p className="text-sm text-amber-800">{t(lang, "stayOnIt")}</p>
              )}
            </div>

            <div className="rounded-xl bg-white p-4 border border-amber-200">
              <p className="mb-3 text-sm font-bold text-amber-900">
                {pick(remedialConcept.remedial.title, lang)}
              </p>
              <ol className="flex flex-col gap-3">
                {remedialConcept.remedial.steps.map((step, i) => (
                  <li key={i} className="flex gap-3 text-sm leading-relaxed text-stone-700">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-bold text-amber-800">
                      {i + 1}
                    </span>
                    <span>{pick(step, lang)}</span>
                  </li>
                ))}
              </ol>
            </div>

            <TutorChat
              lang={lang}
              online={online}
              fallbackText={`${pick(remedialConcept.remedial.title, lang)}\n${remedialConcept.remedial.steps
                .map((s, i) => `${i + 1}. ${pick(s, lang)}`)
                .join("\n")}`}
              contextPayload={{
                chapterId: chapter.id,
                conceptId: remedialConcept.id,
                questionText: question ? pick(question.stem, lang) : undefined,
                studentAnswer:
                  selected !== null && question
                    ? question.options[selected].text
                      ? pick(question.options[selected].text!, lang)
                      : question.options[selected].value
                    : undefined,
                correctAnswer:
                  question && question.options.find((o) => o.correct)
                    ? (() => {
                        const c = question.options.find((o) => o.correct)!;
                        return c.text ? pick(c.text, lang) : c.value;
                      })()
                    : undefined,
              }}
            />
          </CardContent>
        </Card>
      ) : null}

      {/* AI explanation for AI-generated questions */}
      {phase === "feedback" && question?.aiGenerated && question.explain ? (
        <Card className="border-violet-200 bg-violet-50/50" data-testid="ai-explain">
          <CardContent className="flex items-start gap-3 pt-5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-700">
              <Sparkles className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-violet-900">{t(lang, "aiExplainLabel")}</p>
                <button
                  type="button"
                  onClick={() => speak(question.explain!, lang)}
                  className="text-stone-400 hover:text-violet-700"
                  aria-label="Read aloud"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1 text-sm leading-relaxed text-stone-700">{question.explain}</p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* next button */}
      {phase === "feedback" ? (
        <Button
          size="lg"
          onClick={next}
          className="w-full rounded-xl bg-green-700 text-base font-semibold hover:bg-green-800"
          data-testid="next-button"
        >
          {session.finished ? t(lang, "viewSummary") : t(lang, "nextQuestion")}
          <ArrowRight className="ml-1 h-5 w-5" />
        </Button>
      ) : null}

      {/* mini concept map */}
      <details className="rounded-xl border border-stone-200 bg-white px-4 py-3">
        <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-stone-400">
          {t(lang, "chapterMap")}
        </summary>
        <div className="mt-3">
          <ConceptMap
            chapter={chapter}
            mastery={session.masterySnapshot}
            lang={lang}
            cursorId={session.cursorId}
          />
        </div>
      </details>
    </div>
  );
}
