import { NextRequest, NextResponse } from "next/server";
import { callOpenRouter, extractJson } from "@/lib/vidya/openrouter";
import { findChapter } from "@/lib/vidya/content";
import type { LocalizedText } from "@/lib/vidya/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const LANG_NAMES: Record<string, string> = {
  en: "simple English (Indian)",
  hi: "Hindi (Devanagari script)",
  gu: "Gujarati script",
  ta: "Tamil script",
};

function loc(t: LocalizedText | undefined, lang: string): string {
  if (!t) return "";
  return (t as any)[lang] ?? t.en;
}

// ─── difficulty tiers (progressive difficulty from live mastery) ──────────────
function difficultyTier(mastery: number, recent: string[]): { level: number; guidance: string } {
  // recent results nudge the tier: repeated wrongs → one tier easier,
  // a streak of corrects → one tier harder (progressive adaptation)
  let level = 3;
  if (mastery < 25) level = 1;
  else if (mastery < 45) level = 2;
  else if (mastery < 65) level = 3;
  else if (mastery < 85) level = 4;
  else level = 5;

  const lastThree = recent.slice(-3);
  if (lastThree.length >= 2) {
    const wrongs = lastThree.filter((r) => r === "wrong").length;
    const rights = lastThree.filter((r) => r === "correct").length;
    if (wrongs >= 2 && level > 1) level -= 1;
    else if (rights >= 3 && level < 5) level += 1;
  }

  const guidance: Record<number, string> = {
    1: "VERY EASY: one single step, numbers under 10, use physical everyday objects (rotis, mangoes, sweets). The student is struggling — build confidence.",
    2: "EASY: one step, numbers under 20, concrete everyday context.",
    3: "MEDIUM: one or two steps, numbers under 50, familiar contexts (market, kitchen, field).",
    4: "MODERATELY HARD: requires two steps or a small insight, numbers under 100.",
    5: "CHALLENGING: multi-step reasoning that combines ideas, still age-appropriate for a 10-11 year old.",
  };
  return { level, guidance: guidance[level] };
}

interface GenerateBody {
  action?: "question";
  chapterId?: string;
  conceptId?: string;
  lang?: string;
  mastery?: number;
  recentResults?: string[];
  avoid?: string[];
  studentName?: string;
}

interface RawQuestion {
  q?: string;
  question?: string;
  options?: unknown[];
  answer?: unknown;
  hint?: string;
  explain?: string;
}

// POST /api/generate — AI-generated progressive questions (OpenRouter free models).
// The adaptive engine calls this whenever the static question bank for the
// current concept is exhausted. Difficulty adapts live to the student's mastery
// and recent results; output is a validated MCQ in the student's language.
export async function POST(req: NextRequest) {
  if (!process.env.OPENROUTER_API_KEY?.trim()) {
    return NextResponse.json({ error: "AI is not configured" }, { status: 503 });
  }
  let body: GenerateBody;
  try {
    body = (await req.json()) as GenerateBody;
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const chapter = body.chapterId ? findChapter(body.chapterId) : undefined;
  const concept = chapter?.concepts.find((c) => c.id === body.conceptId);
  if (!chapter || !concept) {
    return NextResponse.json({ error: "unknown concept" }, { status: 400 });
  }

  const lang = ["en", "hi", "gu", "ta"].includes(body.lang ?? "") ? body.lang! : "en";
  const langName = LANG_NAMES[lang];
  const mastery = Math.max(0, Math.min(100, body.mastery ?? 0));
  const recent = Array.isArray(body.recentResults) ? body.recentResults.slice(-5) : [];
  const avoid = Array.isArray(body.avoid) ? body.avoid.slice(-6) : [];

  const { level, guidance } = difficultyTier(mastery, recent);

  const prereqNames = concept.prereq
    .map((p) => chapter.concepts.find((c) => c.id === p))
    .filter(Boolean)
    .map((c) => loc(c!.name, lang))
    .join(", ");

  const recentStr =
    recent.length > 0 ? recent.map((r) => (r === "correct" ? "correct" : "wrong")).join(", ") : "no answers yet";
  const avoidStr = avoid.length > 0 ? avoid.map((a) => `- ${a}`).join("\n") : "";

  const system = [
    "You write school practice questions for a rural Indian government-school app.",
    "Output ONLY one valid JSON object with NO markdown fences, NO explanation before or after.",
    "Exactly 4 answer options. Exactly ONE option is correct (give its index, 0-3).",
    "Distractors must be plausible mistakes a real 10-11 year old would make (common misconceptions), never silly.",
    "Never write 'all of the above'. Options should be short.",
  ].join(" ");

  const user = [
    `Create ONE multiple-choice question about: "${loc(concept.name, lang)}" (grade ${chapter.grade}).`,
    `Write the question, all options, hint and explanation ENTIRELY in ${langName}. Numbers stay as digits.`,
    `Difficulty: ${guidance}`,
    `The student (${body.studentName ?? "the student"}) has mastery ${mastery}/100 on this concept; their recent answers were: ${recentStr}. This is the NEXT question in a progressively adapting sequence.`,
    prereqNames ? `Simpler foundation concepts below this one: ${prereqNames}.` : "",
    concept.remedial.steps.length > 0
      ? `Teaching steps for this concept (follow this approach):\n${concept.remedial.steps
          .map((s, i) => `${i + 1}. ${loc(s, lang)}`)
          .join("\n")}`
      : "",
    avoidStr ? `Do NOT repeat or resemble these already-asked questions:\n${avoidStr}` : "",
    "JSON format (exactly these keys):",
    '{"q": "question text", "options": ["opt1", "opt2", "opt3", "opt4"], "answer": <index 0-3 of the correct option>, "hint": "one short hint sentence", "explain": "1-2 sentence explanation of the correct answer"}',
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    const { text, model } = await callOpenRouter(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      { maxTokens: 450, temperature: 0.85, overallTimeoutMs: 22000 }
    );

    const raw = extractJson<RawQuestion>(text);
    const stem = (raw?.q ?? raw?.question ?? "").trim();
    const options = Array.isArray(raw?.options)
      ? (raw!.options as unknown[]).map((o) => String(o ?? "").trim()).filter((o) => o.length > 0)
      : [];
    const answerIdx = Number(raw?.answer);

    // ── validate the generated question ──
    if (!stem || options.length < 3 || !Number.isInteger(answerIdx) || answerIdx < 0 || answerIdx >= options.length) {
      return NextResponse.json({ error: "invalid question from model", raw: text.slice(0, 400) }, { status: 502 });
    }
    // dedupe identical options
    const unique = Array.from(new Set(options));
    if (unique.length < 3) {
      return NextResponse.json({ error: "invalid options from model" }, { status: 502 });
    }

    // after dedupe, remap the correct index to the same VALUE in the unique list
    const correctValue = options[answerIdx];
    const finalIdx = unique.indexOf(correctValue);
    if (finalIdx === -1) {
      return NextResponse.json({ error: "invalid correct option" }, { status: 502 });
    }

    const mono: LocalizedText = { en: stem, hi: stem, gu: stem, ta: stem };

    const question = {
      id: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      difficulty: level * 20,
      aiGenerated: true,
      stem: mono,
      visual: null,
      options: unique.map((value, i) => ({
        text: { en: value, hi: value, gu: value, ta: value } as LocalizedText,
        value,
        correct: i === finalIdx,
      })),
      hint: { en: raw?.hint ?? "", hi: raw?.hint ?? "", gu: raw?.hint ?? "", ta: raw?.hint ?? "" } as LocalizedText,
      explain: (raw?.explain ?? "").trim(),
      model,
    };

    return NextResponse.json({ ok: true, question });
  } catch (e) {
    console.error("generate failed", e);
    return NextResponse.json({ error: "ai generation failed" }, { status: 502 });
  }
}
