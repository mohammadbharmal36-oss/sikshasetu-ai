// ─── Sikshasetu AI core types ────────────────────────────────────────────────────

export type Lang = "en" | "hi" | "gu" | "ta";

export interface LocalizedText {
  en: string;
  hi: string;
  gu: string;
  ta: string;
}

export interface FractionVisual {
  type: "bar" | "circle";
  parts: number;
  shaded: number;
}

export interface QuestionOption {
  /** Localized option text; null when the option is a universal value (number / fraction) */
  text: LocalizedText | null;
  value: string;
  correct: boolean;
}

export interface Question {
  id: string;
  difficulty: number;
  stem: LocalizedText;
  visual: FractionVisual | null;
  options: QuestionOption[];
  hint: LocalizedText;
  /** present when this question was generated live by an AI model */
  aiGenerated?: boolean;
  /** short model-written explanation of the correct answer (AI questions) */
  explain?: string;
  /** which free model produced this question */
  model?: string;
}

export interface Concept {
  id: string;
  name: LocalizedText;
  prereq: string[];
  goal: boolean;
  remedial: { title: LocalizedText; steps: LocalizedText[] };
  teachTip: LocalizedText;
  questions: Question[];
}

export interface Chapter {
  id: string;
  subject: "math" | "science";
  grade: number;
  title: LocalizedText;
  description: LocalizedText;
  concepts: Concept[];
}

export interface ChapterMeta {
  id: string;
  subject: "math" | "science";
  grade: number;
  conceptCount: number;
  questionCount: number;
  estMinutes: number;
  title: LocalizedText;
  description: LocalizedText;
}

export interface ContentIndex {
  version: string;
  chapters: ChapterMeta[];
}

// ─── Student progress / sync ──────────────────────────────────────────────────

export interface AttemptRecord {
  id?: number; // IndexedDB key
  studentId: string;
  studentName?: string;
  chapterId: string;
  conceptId: string;
  questionId: string;
  correct: boolean;
  timeMs: number;
  offline: boolean;
  createdAt: number;
  synced: boolean;
}

export interface ProgressRecord {
  studentId: string;
  chapterId: string;
  conceptId: string;
  score: number;
  attempts: number;
  correct: number;
  mastered: boolean;
  updatedAt: number;
}

export interface RosterStudent {
  id: string;
  name: string;
  grade: number;
  section: string;
}

// ─── Adaptive session engine state ────────────────────────────────────────────

export interface SessionAttempt {
  questionId: string;
  conceptId: string;
  correct: boolean;
  timeMs: number;
  drillDown: string | null;
}

export interface DiagnosticSession {
  chapter: Chapter;
  targetId: string;
  cursorId: string;
  /** drill-down path from target to cursor */
  path: string[];
  askedQuestionIds: string[];
  attempts: SessionAttempt[];
  conceptVisits: Record<string, number>;
  masterySnapshot: Record<string, number>;
  masteryStart: Record<string, number>;
  totalPlanned: number;
  startedAt: number;
  finished: boolean;
  goalReached: boolean;
}

export const MASTER_THRESHOLD = 70;
export const GAIN_PER_CORRECT = 18;
export const LOSS_PER_WRONG = 12;

export function pick<T extends Record<Lang, string>>(loc: T | null | undefined, lang: Lang): string {
  if (!loc) return "";
  return loc[lang] ?? loc.en;
}
