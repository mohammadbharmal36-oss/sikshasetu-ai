import { NextRequest, NextResponse } from "next/server";
import { callOpenRouter } from "@/lib/vidya/openrouter";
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

interface TutorBody {
  lang?: string;
  chapterId?: string;
  conceptId?: string;
  questionText?: string;
  studentAnswer?: string;
  correctAnswer?: string;
  history?: { role: "user" | "assistant"; content: string }[];
  message?: string;
}

// POST /api/tutor — the online AI remedial teacher (OpenRouter free models).
// Speaks the student's language, grade 4-5 level, max ~110 words.
export async function POST(req: NextRequest) {
  if (!process.env.OPENROUTER_API_KEY?.trim()) {
    return NextResponse.json({ error: "AI is not configured" }, { status: 503 });
  }
  let body: TutorBody;
  try {
    body = (await req.json()) as TutorBody;
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const lang = ["en", "hi", "gu", "ta"].includes(body.lang ?? "") ? body.lang! : "en";
  const langName = LANG_NAMES[lang];

  // ── gather pedagogical context from the chapter package ──
  const chapter = body.chapterId ? findChapter(body.chapterId) : undefined;
  const concept = chapter?.concepts.find((c) => c.id === body.conceptId);
  const prereqNames =
    concept?.prereq
      .map((p) => chapter?.concepts.find((c) => c.id === p))
      .filter(Boolean)
      .map((c) => loc(c!.name, lang))
      .join(", ") ?? "";

  const contextLines: string[] = [];
  if (concept) {
    contextLines.push(`Current concept: ${loc(concept.name, lang)}`);
    if (prereqNames) contextLines.push(`Prerequisite concepts: ${prereqNames}`);
    contextLines.push(`Remedial steps for the current concept:\n${concept.remedial.steps
      .map((s, i) => `${i + 1}. ${loc(s, lang)}`)
      .join("\n")}`);
  }
  if (body.questionText) contextLines.push(`The question asked: ${body.questionText}`);
  if (body.studentAnswer) contextLines.push(`Student answered: ${body.studentAnswer}`);
  if (body.correctAnswer) contextLines.push(`Correct answer: ${body.correctAnswer}`);

  const systemPrompt = [
    `You are "AI Teacher" inside Sikshasetu AI, a remedial learning app for government school students in rural India (grade ${chapter?.grade ?? 5}).`,
    `ALWAYS reply ONLY in ${langName}. Never mix scripts except numbers.`,
    `Rules: speak warmly like a patient village teacher; use very simple words a 10-year-old knows; use small numbers and everyday examples (mangoes, rotis, rupees, water pots);`,
    `keep answers under 110 words; structure as short numbered steps when explaining; always end with one short encouraging sentence.`,
    `Write PLAIN TEXT only — no markdown (no **, no #), no emojis; use simple line breaks and numbered steps.`,
    `If the student seems confused, simplify further and connect to the most basic prerequisite.`,
  ].join(" ");

  const messages = [
    { role: "system" as const, content: systemPrompt },
    { role: "system" as const, content: contextLines.join("\n") },
    ...(body.history ?? []).slice(-6),
    { role: "user" as const, content: body.message ?? "Please explain again simply." },
  ];

  // ── call OpenRouter free models (with fallback chain) ──
  try {
    const { text, model } = await callOpenRouter(messages, {
      maxTokens: 400,
      temperature: 0.6,
      overallTimeoutMs: 22000,
    });
    return NextResponse.json({ ok: true, reply: text, source: "ai", model });
  } catch (e) {
    console.error("tutor ai failed, using fallback", e);
    // ── deterministic fallback: scripted remedial text from the chapter package ──
    let fallback = "";
    if (concept) {
      fallback = `${loc(concept.remedial.title, lang)}\n\n${concept.remedial.steps
        .map((s, i) => `${i + 1}. ${loc(s, lang)}`)
        .join("\n")}`;
    }
    return NextResponse.json({ ok: true, reply: fallback, source: "fallback" });
  }
}
