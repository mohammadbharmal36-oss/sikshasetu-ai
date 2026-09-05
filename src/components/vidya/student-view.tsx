"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  CloudOff,
  Download,
  FlaskConical,
  Loader2,
  User,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/lib/vidya/i18n";
import { Chapter, ChapterMeta, ContentIndex, MASTER_THRESHOLD, ProgressRecord, RosterStudent, pick } from "@/lib/vidya/types";
import type { Lang } from "@/lib/vidya/types";
import {
  downloadChapter,
  fetchContentIndex,
  loadChapter,
  loadLocalProgressRows,
} from "@/lib/vidya/offline";
import { masteryBand } from "@/lib/vidya/engine";
import { useVidya } from "@/lib/vidya/store";
import { SessionView } from "./session-view";
import { useToast } from "@/hooks/use-toast";

export function StudentView({ lang, online }: { lang: Lang; online: boolean }) {
  const {
    studentId,
    studentName,
    step,
    activeChapterId,
    setStep,
    setActiveChapter,
    downloadedChapters,
    addDownloadedChapter,
  } = useVidya();
  const { toast } = useToast();

  const [roster, setRoster] = useState<RosterStudent[]>([]);
  const [index, setIndex] = useState<ContentIndex | null>(null);
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [mastery, setMastery] = useState<Record<string, number>>({});
  const [downloading, setDownloading] = useState<string | null>(null);
  const [rosterError, setRosterError] = useState(false);

  // ── load roster + content index ──
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/roster", { cache: "no-store" });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (alive) setRoster(data.students ?? []);
      } catch {
        if (alive) setRosterError(true);
      }
      try {
        const idx = await fetchContentIndex();
        if (alive) setIndex(idx);
      } catch {
        // offline fallback: build the index from chapters cached in IndexedDB
        try {
          const { downloadedChapterIds, loadChapter } = await import("@/lib/vidya/offline");
          const ids = await downloadedChapterIds();
          const metas: ChapterMeta[] = [];
          for (const id of ids) {
            const ch = await loadChapter(id, false);
            if (ch) {
              metas.push({
                id: ch.id,
                subject: ch.subject,
                grade: ch.grade,
                conceptCount: ch.concepts.length,
                questionCount: ch.concepts.reduce((n, c) => n + c.questions.length, 0),
                estMinutes: 10,
                title: ch.title,
                description: ch.description,
              });
            }
          }
          if (alive && metas.length > 0) setIndex({ version: "offline", chapters: metas });
        } catch {
          /* no cached content */
        }
      }
    })();
    return () => {
      alive = false;
    };
     
  }, []);

  const refreshMastery = useCallback(async () => {
    // read the LIVE studentId from the store — a closure over the render-time
    // value would be stale right after picking a different student
    const sid = useVidya.getState().studentId;
    if (!sid) return;
    const rows = await loadLocalProgressRows(sid);
    const m: Record<string, number> = {};
    for (const r of rows) m[r.conceptId] = r.score;
    setMastery(m);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async hydration from IndexedDB
    refreshMastery();
  }, [studentId]);

  // ── student picker ──
  if (step === "picker" || !studentId) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <div className="text-center">
          <h2 className="text-xl font-bold text-stone-800 sm:text-2xl" data-testid="picker-title">
            {t(lang, "chooseStudent")}
          </h2>
          <p className="mt-1 text-sm text-stone-500">{t(lang, "chooseStudentHint")}</p>
        </div>
        {rosterError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-sm text-red-700">
            {t(lang, "rosterLoadFailed")}
            <Button
              size="sm"
              variant="outline"
              className="ml-2"
              onClick={() => window.location.reload()}
            >
              {t(lang, "retry")}
            </Button>
          </div>
        ) : (
          <div className="vm-scrollbar grid max-h-[52vh] grid-cols-2 gap-2.5 overflow-y-auto p-1 sm:grid-cols-3 md:grid-cols-4">
            {roster.map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  useVidya.getState().setStudent(s.id, s.name);
                  useVidya.getState().setStep("chapters");
                  // merge server-side mastery for this student when online
                  if (online) {
                    fetch(`/api/roster?studentId=${s.id}`, { cache: "no-store" })
                      .then((r) => r.json())
                      .then(async (data) => {
                        if (Array.isArray(data.progress) && data.progress.length > 0) {
                          const { mergeServerProgress } = await import("@/lib/vidya/offline");
                          await mergeServerProgress(
                            s.id,
                            data.progress.map((p: any) => ({
                              studentId: s.id,
                              chapterId: p.chapterId,
                              conceptId: p.conceptId,
                              score: p.score,
                              attempts: p.attempts ?? 1,
                              correct: p.correct ?? (p.score >= 70 ? 1 : 0),
                              mastered: p.score >= MASTER_THRESHOLD,
                              updatedAt: Date.now(),
                            }))
                          );
                          refreshMastery();
                        }
                      })
                      .catch(() => undefined);
                  }
                }}
                className="flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-stone-200 bg-white px-2 py-3 text-center transition-all hover:border-amber-400 hover:bg-amber-50 active:scale-[0.97]"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-green-100 text-green-700">
                  <User className="h-5 w-5" />
                </span>
                <span className="text-sm font-semibold text-stone-700">{s.name}</span>
              </button>
            ))}
            {roster.length === 0
              ? Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-[76px] animate-pulse rounded-2xl bg-stone-100" />
                ))
              : null}
          </div>
        )}
      </div>
    );
  }

  // ── active session ──
  if (step === "session" && chapter) {
    return (
      <SessionView
        chapter={chapter}
        lang={lang}
        studentId={studentId}
        studentName={studentName}
        online={online}
        initialMastery={mastery}
        onExit={() => {
          setStep("chapters");
          setActiveChapter(null);
          setChapter(null);
          refreshMastery();
        }}
        onSyncTick={() => {
          // fire-and-forget flush while online
          import("@/lib/vidya/offline").then(({ syncNow }) => {
            syncNow()
              .then((r) => {
                if (r.synced > 0) {
                  const st = useVidya.getState();
                  st.setSyncState(0, r.lastSync);
                }
              })
              .catch(() => undefined);
          });
        }}
        onProgressUpdated={refreshMastery}
      />
    );
  }

  // ── chapter list ──
  async function handleStart(chapterId: string) {
    const ch = await loadChapter(chapterId, online);
    if (!ch) {
      toast({ description: t(lang, "downloadNeeded") });
      return;
    }
    if (!downloadedChapters.includes(chapterId)) addDownloadedChapter(chapterId);
    setChapter(ch);
    setActiveChapter(chapterId);
    setStep("session");
  }

  async function handleDownload(meta: ChapterMeta) {
    if (!online) {
      toast({ description: t(lang, "downloadNeeded") });
      return;
    }
    setDownloading(meta.id);
    try {
      await downloadChapter(meta.id);
      addDownloadedChapter(meta.id);
      toast({ description: `${pick(meta.title, lang)} — ${t(lang, "downloaded")}` });
    } catch {
      toast({ description: t(lang, "loadFailed") });
    } finally {
      setDownloading(null);
    }
  }

  const isDownloaded = (id: string) => downloadedChapters.includes(id);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      {/* greeting */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-stone-800 sm:text-xl">
            {t(lang, "chaptersTitle")}
          </h2>
          <p className="text-sm text-stone-500">
            {studentName ? `${studentName} · ` : ""}
            {t(lang, "chaptersHint")}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() => useVidya.getState().setStep("progress")}
          >
            {t(lang, "myProgress")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="rounded-full text-stone-500"
            onClick={() => useVidya.getState().clearStudent()}
          >
            {t(lang, "back")}
          </Button>
        </div>
      </div>

      {/* chapter cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {(index?.chapters ?? []).map((meta) => {
          const has = isDownloaded(meta.id);
          // chapter-level mastery from local progress
          const chapterConcepts = Object.entries(mastery).filter(
            ([cid]) => conceptChapter(cid) === meta.id
          );
          const avg =
            chapterConcepts.length > 0
              ? Math.round(chapterConcepts.reduce((s, [, v]) => s + v, 0) / chapterConcepts.length)
              : 0;
          return (
            <Card
              key={meta.id}
              className={cn(
                "flex flex-col border-2 transition-shadow hover:shadow-md",
                has ? "border-green-300" : "border-stone-200"
              )}
            >
              <CardContent className="flex flex-1 flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={cn(
                      "flex h-11 w-11 items-center justify-center rounded-xl",
                      meta.subject === "math" ? "bg-amber-100 text-amber-700" : "bg-sky-100 text-sky-700"
                    )}
                  >
                    {meta.subject === "math" ? (
                      <BookOpen className="h-5 w-5" />
                    ) : (
                      <FlaskConical className="h-5 w-5" />
                    )}
                  </span>
                  {has ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-800">
                      <CheckCircle2 className="h-3.5 w-3.5" /> {t(lang, "downloaded")}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-500">
                      <CloudOff className="h-3.5 w-3.5" /> —
                    </span>
                  )}
                </div>

                <div>
                  <h3 className="text-base font-bold text-stone-800">{pick(meta.title, lang)}</h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-stone-500">
                    {pick(meta.description, lang)}
                  </p>
                </div>

                {avg > 0 ? (
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100">
                      <div className="h-full rounded-full bg-green-600" style={{ width: `${avg}%` }} />
                    </div>
                    <span className="text-xs font-semibold tabular-nums text-stone-500">{avg}%</span>
                  </div>
                ) : null}

                <div className="mt-auto flex gap-2">
                  <Button
                    className="flex-1 rounded-xl bg-green-700 font-semibold hover:bg-green-800"
                    onClick={() => handleStart(meta.id)}
                  >
                    {t(lang, "startPractice")}
                  </Button>
                  {!has ? (
                    <Button
                      variant="outline"
                      size="icon"
                      className="rounded-xl"
                      disabled={downloading === meta.id || !online}
                      onClick={() => handleDownload(meta)}
                      aria-label={t(lang, "download")}
                    >
                      {downloading === meta.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Download className="h-4 w-4" />
                      )}
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          );
        })}
        {index === null
          ? Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="h-64 animate-pulse rounded-2xl bg-stone-100" />
            ))
          : null}
      </div>
    </div>
  );
}

// conceptId → chapterId mapping (concept ids are globally unique in this content set)
function conceptChapter(conceptId: string): string {
  if (
    ["div-share", "part-whole", "frac-read", "like-add", "lcm", "equiv", "frac-compare", "unlike-add"].includes(conceptId)
  )
    return "fractions";
  if (["place-value", "frac-dec", "dec-compare", "dec-add"].includes(conceptId)) return "decimals";
  if (["states-water", "evaporation", "water-cycle"].includes(conceptId)) return "water";
  return "unknown";
}

/** Progress tab: all local mastery rows for the active student. */
export function ProgressPanel({ lang }: { lang: Lang }) {
  const { studentId, studentName, setStep } = useVidya();
  const [rows, setRows] = useState<ProgressRecord[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);

  useEffect(() => {
    if (!studentId) return;
    loadLocalProgressRows(studentId).then(setRows);
    (async () => {
      const { downloadedChapterIds, loadChapter } = await import("@/lib/vidya/offline");
      const ids = await downloadedChapterIds();
      const loaded: Chapter[] = [];
      for (const id of ids) {
        const ch = await loadChapter(id, false);
        if (ch) loaded.push(ch);
      }
      setChapters(loaded);
    })();
  }, [studentId]);

  const conceptName = (conceptId: string) => {
    for (const ch of chapters) {
      const c = ch.concepts.find((x) => x.id === conceptId);
      if (c) return pick(c.name, lang);
    }
    // chapter not downloaded on this device → prettify the raw id
    return conceptId
      .split("-")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-stone-800">
          {t(lang, "progressTitle")}
          {studentName ? <span className="ml-2 text-sm font-medium text-stone-400">{studentName}</span> : null}
        </h2>
        <Button variant="outline" size="sm" className="rounded-full" onClick={() => setStep("chapters")}>
          <ChevronLeft className="mr-1 h-4 w-4" /> {t(lang, "backToChapters")}
        </Button>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-400">
          {t(lang, "noProgressYet")}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {rows
            .slice()
            .sort((a, b) => b.score - a.score)
            .map((r) => {
              const band = masteryBand(r.score);
              return (
                <div
                  key={`${r.studentId}-${r.conceptId}`}
                  className="flex items-center gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-stone-700">
                      {conceptName(r.conceptId)}
                    </p>
                    <p className="text-xs text-stone-400">
                      {r.chapterId} · {t(lang, "attempts")}: {r.attempts}
                    </p>
                  </div>
                  <div className="h-2 w-24 overflow-hidden rounded-full bg-stone-100 sm:w-36">
                    <div
                      className={cn(
                        "h-full rounded-full",
                        band === "mastered" ? "bg-green-600" : band === "close" ? "bg-amber-500" : "bg-orange-400"
                      )}
                      style={{ width: `${Math.max(4, r.score)}%` }}
                    />
                  </div>
                  <span className="w-12 text-right text-sm font-bold tabular-nums text-stone-600">
                    {Math.round(r.score)}%
                  </span>
                  {r.mastered ? (
                    <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-bold text-green-700">
                      {t(lang, "masteredBadge")}
                    </span>
                  ) : null}
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}
