"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Volume2, Square, Mic, Lightbulb, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { pick, Question, QuestionOption } from "@/lib/vidya/types";
import type { Lang } from "@/lib/vidya/types";
import { speak, startRecognition, stopSpeaking, matchSpokenAnswer, speakableText } from "@/lib/vidya/speech";
import { t } from "@/lib/vidya/i18n";
import { FractionBar } from "./fraction-visual";
import { useToast } from "@/hooks/use-toast";

const LETTERS = ["A", "B", "C", "D"];

export interface QuestionCardProps {
  question: Question;
  lang: Lang;
  index: number;
  total: number;
  disabled: boolean;
  selected: number | null;
  revealed: boolean;
  onSelect: (index: number, viaVoice: boolean) => void;
}

export function QuestionCard({
  question,
  lang,
  index,
  total,
  disabled,
  selected,
  revealed,
  onSelect,
}: QuestionCardProps) {
  const { toast } = useToast();
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [showHint, setShowHint] = useState(false);
  const recRef = useRef<ReturnType<typeof startRecognition>>(null);

  const stem = pick(question.stem, lang);
  const optionTexts = useMemo(
    () => question.options.map((o) => (o.text ? pick(o.text, lang) : o.value)),
    [question, lang]
  );
  const spoken = useMemo(() => {
    const opts = optionTexts
      .map((t, i) => `${LETTERS[i]}. ${speakableText(t, lang)}`)
      .join(". ");
    return `${stem}. ${opts}`;
  }, [stem, optionTexts, lang]);

  useEffect(() => {
    // auto-read the question aloud when it appears (kids often can't read fluently)
    // hint/transcript state resets naturally: the card is remounted per question
    // by the parent via key={question.id}
    const id = setTimeout(() => {
      setSpeaking(true);
      speak(spoken, lang, () => setSpeaking(false));
    }, 350);
    return () => {
      clearTimeout(id);
      stopSpeaking();
    };
  }, [spoken, lang]);

  function handleListen() {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    stopSpeaking();
    setSpeaking(false);
    setTranscript("");
    const rec = startRecognition(
      lang,
      (text, final) => {
        setTranscript(text);
        // when speech finalizes, match it against the options
        if (final && !disabled) {
          const hit = matchSpokenAnswer(text, question.options, optionTexts, lang);
          if (hit !== null) {
            recRef.current?.stop();
            setListening(false);
            onSelect(hit, true);
          }
        }
      },
      (err) => {
        setListening(false);
        if (err === "not-allowed" || err === "service-not-allowed") {
          toast({ description: "Microphone permission needed for voice answers" });
        }
      }
    );
    if (!rec) {
      toast({ description: "Voice input not supported on this device" });
      return;
    }
    recRef.current = rec;
    setListening(true);

    // safety stop after 12s
    setTimeout(() => {
      try {
        rec.stop();
      } catch {
        /* noop */
      }
    }, 12000);
  }

  return (
    <div className="flex flex-col gap-4">
      {/* header row: counter + listen button */}
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-600">
          {index + 1} / {total}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            if (speaking) {
              stopSpeaking();
              setSpeaking(false);
            } else {
              setSpeaking(true);
              speak(spoken, lang, () => setSpeaking(false));
            }
          }}
          className="gap-2 rounded-full"
          aria-label="Listen to the question"
        >
          {speaking ? (
            <>
              <Square className="h-4 w-4" /> <span className="hidden sm:inline">Stop</span>
            </>
          ) : (
            <>
              <Volume2 className="h-4 w-4" /> <span className="hidden sm:inline">Listen</span>
            </>
          )}
        </Button>
      </div>

      {/* stem */}
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-lg font-semibold leading-relaxed sm:text-xl" data-testid="question-stem">
          {stem}
        </p>
        {question.aiGenerated ? (
          <span
            className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700"
            data-testid="ai-question-badge"
            title={question.model}
          >
            <Sparkles className="h-3 w-3" />
            {t(lang, "aiQuestionBadge")}
          </span>
        ) : null}
      </div>

      {/* visual */}
      {question.visual ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
          <FractionBar visual={question.visual} />
        </div>
      ) : null}

      {/* options */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" role="group">
        {question.options.map((o: QuestionOption, i) => {
          const isSel = selected === i;
          const isCorrect = o.correct;
          return (
            <button
              key={i}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(i, false)}
              aria-label={`Option ${LETTERS[i]}: ${optionTexts[i]}`}
              className={cn(
                "flex min-h-[56px] items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-base font-medium transition-all",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600",
                !revealed && !isSel && "border-stone-200 bg-white hover:border-amber-400 hover:bg-amber-50 active:scale-[0.98]",
                !revealed && isSel && "border-amber-500 bg-amber-100",
                revealed && isCorrect && "border-green-500 bg-green-100 text-green-900",
                revealed && !isCorrect && isSel && "border-red-400 bg-red-50 text-red-800",
                revealed && !isCorrect && !isSel && "border-stone-200 bg-white opacity-60",
                disabled && !revealed && "opacity-70"
              )}
            >
              <span
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                  revealed && isCorrect
                    ? "bg-green-600 text-white"
                    : revealed && isSel && !isCorrect
                      ? "bg-red-500 text-white"
                      : isSel
                        ? "bg-amber-500 text-white"
                        : "bg-stone-100 text-stone-600"
                )}
              >
                {LETTERS[i]}
              </span>
              <span className="tabular-nums">{optionTexts[i]}</span>
            </button>
          );
        })}
      </div>

      {/* voice answer */}
      <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-stone-300 bg-white/60 p-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleListen}
            disabled={disabled}
            aria-label="Speak your answer"
            className={cn(
              "flex h-12 w-12 items-center justify-center rounded-full transition-all",
              listening
                ? "vm-mic-live bg-amber-500 text-white"
                : "bg-stone-100 text-stone-600 hover:bg-amber-100 hover:text-amber-700 disabled:opacity-50"
            )}
          >
            <Mic className="h-5 w-5" />
          </button>
          <div className="text-sm">
            {listening ? (
              <span className="font-semibold text-amber-700">Listening…</span>
            ) : (
              <span className="text-muted-foreground">Speak answer: “B” / “12” / “आधा”</span>
            )}
            {transcript ? (
              <p className="mt-0.5 text-xs italic text-stone-500">“{transcript}”</p>
            ) : null}
          </div>
        </div>
      </div>

      {/* hint */}
      {!revealed ? (
        <div>
          {showHint ? (
            <div className="flex gap-2 rounded-xl bg-yellow-50 p-3 text-sm text-yellow-900 border border-yellow-200">
              <Lightbulb className="h-4 w-4 shrink-0 mt-0.5" />
              <p>{pick(question.hint, lang)}</p>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-stone-500"
              onClick={() => setShowHint(true)}
            >
              <Lightbulb className="h-4 w-4" /> Hint
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}
