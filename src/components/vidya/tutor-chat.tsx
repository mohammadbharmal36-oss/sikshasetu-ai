"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Mic, Send, Sparkles, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/lib/vidya/i18n";
import type { Lang } from "@/lib/vidya/types";
import { speak, startRecognition, stopSpeaking } from "@/lib/vidya/speech";
import { useToast } from "@/hooks/use-toast";

interface ChatMsg {
  role: "user" | "assistant";
  content: string;
}

export function TutorChat({
  lang,
  online,
  contextPayload,
  fallbackText,
}: {
  lang: Lang;
  online: boolean;
  /** extra fields sent to /api/tutor */
  contextPayload: {
    chapterId?: string;
    conceptId?: string;
    questionText?: string;
    studentAnswer?: string;
    correctAnswer?: string;
  };
  /** scripted remedial text used when offline */
  fallbackText: string;
}) {
  const { toast } = useToast();
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef<ReturnType<typeof startRecognition>>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  async function send(text: string) {
    const msg = text.trim();
    if (!msg || busy) return;
    setInput("");
    const history = messages.slice(-6);
    setMessages((m) => [...m, { role: "user", content: msg }]);
    setBusy(true);

    let reply: string | null = null;
    if (online) {
      try {
        const res = await fetch("/api/tutor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...contextPayload, lang, message: msg, history }),
        });
        const data = await res.json();
        if (data?.reply) reply = data.reply as string;
      } catch {
        reply = null;
      }
    }
    if (!reply) {
      reply = `${t(lang, "aiOfflineNotice")}\n\n${fallbackText}`;
    }

    setMessages((m) => [...m, { role: "assistant", content: reply! }]);
    setBusy(false);
    setTimeout(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
      speak(reply!, lang);
    }, 80);
  }

  function handleMic() {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    stopSpeaking();
    const rec = startRecognition(
      lang,
      (text, final) => {
        setInput(text);
        if (final) {
          setListening(false);
          if (text.trim()) send(text);
        }
      },
      (err) => {
        setListening(false);
        if (err) toast({ description: t(lang, "voiceUnavailable") });
      }
    );
    if (!rec) {
      toast({ description: t(lang, "voiceUnavailable") });
      return;
    }
    recRef.current = rec;
    setListening(true);
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-green-200 bg-green-50/50 p-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-green-900">
        <Sparkles className="h-4 w-4 text-green-700" />
        {t(lang, "aiTeacher")}
        {!online ? (
          <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-medium text-stone-600">
            offline
          </span>
        ) : null}
      </div>

      {messages.length > 0 ? (
        <div
          ref={scrollRef}
          className="vm-scrollbar flex max-h-64 flex-col gap-2 overflow-y-auto pr-1"
        >
          {messages.map((m, i) => (
            <div
              key={i}
              className={cn(
                "max-w-[92%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm leading-relaxed",
                m.role === "user"
                  ? "self-end bg-amber-100 text-amber-950"
                  : "self-start bg-white text-stone-800 border border-green-100"
              )}
            >
              {m.role === "assistant" ? (
                <div className="flex items-start gap-2">
                  <span className="flex-1">{m.content}</span>
                  <button
                    type="button"
                    aria-label="Read aloud"
                    onClick={() => speak(m.content, lang)}
                    className="mt-0.5 text-stone-400 hover:text-green-700"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                m.content
              )}
            </div>
          ))}
          {busy ? (
            <div className="self-start rounded-xl bg-white px-3 py-2 text-sm text-stone-400 border border-green-100">
              {t(lang, "aiThinking")}
            </div>
          ) : null}
        </div>
      ) : null}

      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t(lang, "askPlaceholder")}
          className="h-11 rounded-full bg-white"
          disabled={busy}
        />
        <Button
          type="button"
          size="icon"
          variant="outline"
          className={cn(
            "h-11 w-11 shrink-0 rounded-full",
            listening && "vm-mic-live bg-amber-500 text-white border-amber-500"
          )}
          onClick={handleMic}
          aria-label={t(lang, "speakAnswer")}
        >
          <Mic className="h-4 w-4" />
        </Button>
        <Button
          type="submit"
          size="icon"
          className="h-11 w-11 shrink-0 rounded-full bg-green-700 hover:bg-green-800"
          disabled={busy || !input.trim()}
          aria-label={t(lang, "send")}
        >
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}
