import { BCP47, LETTER_SPOKEN } from "./i18n";
import type { Lang, QuestionOption } from "./types";

// ─── Text-to-Speech (browser-native speech synthesis) ────────────────────────

export function ttsSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** Make question text speakable: "3/4" → "3 out of 4" in the chosen language. */
export function speakableText(text: string, lang: Lang): string {
  const fracTemplates: Record<Lang, string> = {
    en: "$n out of $d",
    hi: "$d में से $n",
    gu: "$d માંથી $n",
    ta: "$d-இல் $n",
  };
  return text.replace(/(\d+)\s*\/\s*(\d+)/g, (_m, n, d) => {
    return fracTemplates[lang].replace("$n", n).replace("$d", d);
  });
}

export function stopSpeaking(): void {
  if (ttsSupported()) window.speechSynthesis.cancel();
}

export function speak(text: string, lang: Lang, onEnd?: () => void): void {
  if (!ttsSupported()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(speakableText(text, lang));
  const target = BCP47[lang];
  u.lang = target;
  u.rate = 0.95;
  // prefer a voice that matches the language prefix (e.g. any hi-* voice)
  const voices = synth.getVoices();
  const voice =
    voices.find((v) => v.lang.toLowerCase() === target.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(target.split("-")[0]));
  if (voice) u.voice = voice;
  if (onEnd) {
    u.onend = () => onEnd();
    u.onerror = () => onEnd();
  }
  synth.speak(u);
}

// ─── Speech-to-Text (Web Speech API where available) ──────────────────────────

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
};

export function sttSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as any;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export interface Recognizer {
  stop: () => void;
}

export function startRecognition(
  lang: Lang,
  onTranscript: (text: string, final: boolean) => void,
  onDone: (err?: string) => void
): Recognizer | null {
  if (!sttSupported()) return null;
  const w = window as any;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  const rec: SpeechRecognitionLike = new Ctor();
  rec.lang = BCP47[lang];
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 3;

  let finalText = "";

  rec.onresult = (e: any) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) {
        for (let j = 0; j < Math.min(r.length, 3); j++) finalText += " " + r[j].transcript;
      } else {
        interim += r[0].transcript;
      }
    }
    onTranscript((finalText + " " + interim).trim(), false);
  };
  rec.onerror = (e: any) => {
    onDone(e?.error ?? "error");
  };
  rec.onend = () => {
    onTranscript(finalText.trim(), true);
    onDone();
  };

  try {
    rec.start();
  } catch {
    onDone("start-failed");
    return null;
  }

  return {
    stop: () => {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    },
  };
}

// ─── Voice answer matching ─────────────────────────────────────────────────────

function normalize(s: string): string {
  return s.toLowerCase().trim().replace(/\s+/g, " ");
}

/**
 * Match a spoken phrase to one of the 4 options.
 * Strategies: option letters (A/B/C/D incl. vernacular letter names),
 * numeric/fraction value, then fuzzy text containment.
 */
export function matchSpokenAnswer(
  transcript: string,
  options: QuestionOption[],
  optionTexts: string[], // display text of options, already localized
  lang: Lang
): number | null {
  const norm = normalize(transcript);
  if (!norm) return null;

  // 1) option letters
  const letters = LETTER_SPOKEN[lang] ?? LETTER_SPOKEN.en;
  const letterHits = letters.map((token) => {
    const i = letters.indexOf(token) % 4;
    return { token, i };
  });
  for (const { token, i } of letterHits) {
    if (norm === token || norm === `option ${token}` || norm.endsWith(` ${token}`) && token.length <= 2 && norm.split(" ").length <= 3) {
      return i;
    }
  }
  // spoken "b" style single tokens in latin
  const single = norm.split(" ").filter(Boolean);
  if (single.length === 1 && /^[abcd]$/.test(single[0])) {
    return single[0].charCodeAt(0) - 97;
  }

  // 2) value / number / fraction match
  for (let i = 0; i < options.length; i++) {
    const v = options[i].value.toLowerCase().trim();
    if (!v) continue;
    if (norm.includes(v)) return i;
    // fraction spoken as "3 by 4" / "3 out of 4"
    const frac = v.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (frac) {
      const patterns = [
        `${frac[1]} by ${frac[2]}`,
        `${frac[1]} out of ${frac[2]}`,
        `${frac[2]} में से ${frac[1]}`,
        `${frac[2]} માંથી ${frac[1]}`,
        `${frac[2]} இல் ${frac[1]}`,
        `${frac[1]} ${frac[2]}`,
      ];
      for (const p of patterns) {
        if (norm.includes(p)) return i;
      }
    }
    // rupee values: "3.75" spoken with "rupees"
    const money = v.match(/^₹?([\d.]+)$/);
    if (money) {
      const num = money[1];
      if (
        norm.includes(num) &&
        !options.some((o, j) => j !== i && o.value.includes(num))
      ) {
        return i;
      }
    }
  }

  // 3) localized text containment (e.g. "half", "आधा", "அரை")
  for (let i = 0; i < optionTexts.length; i++) {
    const txt = normalize(optionTexts[i]);
    if (txt && txt.length > 1 && norm.includes(txt)) return i;
  }

  // 4) digits anywhere matching a unique numeric option
  const digits = norm.match(/\d+(\.\d+)?/g) ?? [];
  for (const d of digits) {
    const hits = options.map((o, i) => ({ o, i })).filter(({ o }) => o.value === d || o.value === `₹${d}`);
    if (hits.length === 1) return hits[0].i;
  }

  return null;
}
