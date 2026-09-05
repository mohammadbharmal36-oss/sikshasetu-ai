// ─── Hardcoded demo data store (replaces the database) ────────────────────────
// Every student and teacher is hardcoded here. Class analytics are seeded with
// a deterministic story (whole class weak on LCM & Equivalent Fractions, which
// cascades into Adding Unlike Fractions). Live attempts from the demo overlay
// this seed in memory for the lifetime of the server instance.
// → Zero database, zero setup, deploy-anywhere.

import { CHAPTERS } from "./content";
import type { Chapter, LocalizedText } from "./types";

// ─── hardcoded teachers ────────────────────────────────────────────────────────
export interface Teacher {
  id: string;
  name: string;
  subject: string;
  classTeacher: boolean;
  pin: string;
}

export const TEACHERS: Teacher[] = [
  { id: "t1", name: "Sunita Sharma", subject: "Mathematics · Class 5-B", classTeacher: true, pin: "2416" },
  { id: "t2", name: "Ramesh Patel", subject: "Science · Class 5-B", classTeacher: false, pin: "2416" },
  { id: "t3", name: "Anita Desai", subject: "Block Resource Coordinator", classTeacher: false, pin: "2416" },
];

// ─── hardcoded students ────────────────────────────────────────────────────────
export interface HardStudent {
  id: string;
  name: string;
  grade: number;
  section: string;
}

const STUDENT_NAMES = [
  "Aarav", "Priya", "Rahul", "Ananya", "Vikram", "Sneha", "Karan", "Meera",
  "Arjun", "Divya", "Rohan", "Kavya", "Nikhil", "Pooja", "Sameer", "Riya",
  "Aditya", "Isha", "Manav", "Tanvi", "Harsh", "Nisha", "Varun", "Shreya",
];

export const STUDENTS: HardStudent[] = STUDENT_NAMES.map((name, i) => ({
  id: `s${String(i + 1).padStart(2, "0")}`,
  name,
  grade: 5,
  section: "B",
}));

// ─── deterministic class story (same seed → same numbers every boot) ──────────
// Class 5-B is strong on foundational sharing/parts concepts but the WHOLE
// CLASS is weak on LCM (38%) and Equivalent Fractions (42%) — which cascades
// into "Adding Unlike Fractions" (30%). This is the insight the teacher
// dashboard must surface.

const CONCEPT_PROFILE: Record<string, number> = {
  // fractions
  "div-share": 78,
  "part-whole": 72,
  "frac-read": 66,
  "like-add": 62,
  lcm: 38, // ← class-wide weakness (the demo story)
  equiv: 42, // ← class-wide weakness
  "frac-compare": 58,
  "unlike-add": 30, // ← cascades from lcm/equiv
  // decimals
  "place-value": 64,
  "frac-dec": 55,
  "dec-compare": 47,
  "dec-add": 44,
  // water
  "states-water": 74,
  evaporation: 60,
  "water-cycle": 52,
};

const CHAPTER_OF: Record<string, string> = {
  "div-share": "fractions", "part-whole": "fractions", "frac-read": "fractions",
  "like-add": "fractions", lcm: "fractions", equiv: "fractions",
  "frac-compare": "fractions", "unlike-add": "fractions",
  "place-value": "decimals", "frac-dec": "decimals", "dec-compare": "decimals", "dec-add": "decimals",
  "states-water": "water", evaporation: "water", "water-cycle": "water",
};

function mulberry32(seed: number) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── in-memory state ──────────────────────────────────────────────────────────
interface MasteryRow {
  studentId: string;
  chapterId: string;
  conceptId: string;
  score: number;
  attempts: number;
  correct: number;
  mastered: boolean;
  updatedAt: number;
}

interface AttemptRow {
  id: number;
  studentId: string;
  chapterId: string;
  conceptId: string;
  questionId: string;
  correct: boolean;
  timeMs: number;
  offline: boolean;
  createdAt: Date;
}

interface SyncLogRow {
  id: number;
  deviceId: string;
  attempts: number;
  createdAt: Date;
}

interface StoreState {
  masteries: Map<string, MasteryRow>; // key: studentId|conceptId
  attempts: AttemptRow[];
  syncLogs: SyncLogRow[];
  nextAttemptId: number;
  nextSyncId: number;
}

let state: StoreState | null = null;

/** Build the initial (hardcoded) class data — deterministic, fresh timestamps. */
function buildInitialState(): StoreState {
  const rand = mulberry32(20250826);
  const now = Date.now();
  const twoWeeksMs = 14 * 24 * 3600 * 1000;

  const masteries = new Map<string, MasteryRow>();
  const attempts: AttemptRow[] = [];
  let attemptId = 1;

  STUDENTS.forEach((student, si) => {
    // latent ability: 3 strong, 18 mid, 3 struggling
    const band = si % 8 === 0 ? 26 : si % 8 === 7 ? -20 : 0;
    const ability = band + (rand() * 22 - 11); // ±11 noise

    for (const [conceptId, typical] of Object.entries(CONCEPT_PROFILE)) {
      const score = Math.max(4, Math.min(100, Math.round(typical + ability + (rand() * 14 - 7))));
      const nAttempts = Math.max(2, Math.round(score / 18) + 1 + Math.round(rand() * 2));
      const correct = Math.round((score / 100) * nAttempts);

      masteries.set(`${student.id}|${conceptId}`, {
        studentId: student.id,
        chapterId: CHAPTER_OF[conceptId],
        conceptId,
        score,
        attempts: nAttempts,
        correct,
        mastered: score >= 70,
        updatedAt: now - Math.round(rand() * twoWeeksMs),
      });

      // a few visible attempts per concept for the activity feed
      const visible = 1 + Math.round(rand() * 2);
      for (let k = 0; k < visible; k++) {
        const ok = rand() < score / 100;
        attempts.push({
          id: attemptId++,
          studentId: student.id,
          chapterId: CHAPTER_OF[conceptId],
          conceptId,
          questionId: `${conceptId}-${1 + Math.floor(rand() * 2)}`,
          correct: ok,
          timeMs: 8000 + Math.round(rand() * 30000),
          offline: rand() < 0.35, // ~1/3 of activity comes from offline sync
          createdAt: new Date(now - Math.round(rand() * twoWeeksMs)),
        });
      }
    }
  });

  // offline sync log entries for the dashboard story
  const syncLogs: SyncLogRow[] = [];
  for (let i = 0; i < 3; i++) {
    syncLogs.push({
      id: i + 1,
      deviceId: "shared-tablet-1",
      attempts: 8 + Math.round(rand() * 20),
      createdAt: new Date(now - Math.round(rand() * 6 * 3600 * 1000)),
    });
  }

  // newest activity first
  attempts.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  return { masteries, attempts, syncLogs, nextAttemptId: attemptId, nextSyncId: 4 };
}

function store(): StoreState {
  if (!state) state = buildInitialState();
  return state;
}

// ─── public helpers (used by the API routes) ─────────────────────────────────

export function getStudents() {
  return STUDENTS.map((s) => ({ ...s }));
}

export function getTeachers() {
  return TEACHERS.map((t) => ({ id: t.id, name: t.name, subject: t.subject, classTeacher: t.classTeacher }));
}

export function verifyTeacherPin(teacherId: string, pin: string): boolean {
  const t = TEACHERS.find((x) => x.id === teacherId);
  return !!t && t.pin === pin;
}

export function getStudentProgress(studentId: string) {
  const rows: {
    conceptId: string;
    chapterId: string;
    score: number;
    attempts: number;
    correct: number;
  }[] = [];
  for (const m of store().masteries.values()) {
    if (m.studentId === studentId) {
      rows.push({
        conceptId: m.conceptId,
        chapterId: m.chapterId,
        score: m.score,
        attempts: m.attempts,
        correct: m.correct,
      });
    }
  }
  return rows;
}

// ─── write paths (live demo activity overlays the hardcoded seed) ─────────────

export interface IncomingAttempt {
  studentId: string;
  chapterId: string;
  conceptId: string;
  questionId: string;
  correct: boolean;
  timeMs?: number;
  offline?: boolean;
  createdAt?: string;
}

export interface IncomingProgress {
  studentId: string;
  chapterId: string;
  conceptId: string;
  score: number;
  attempts: number;
  correct: number;
  mastered: boolean;
  updatedAt?: number;
}

export function applyAttemptFlush(deviceId: string, attempts: IncomingAttempt[]): number {
  const st = store();
  for (const a of attempts) {
    st.attempts.unshift({
      id: st.nextAttemptId++,
      studentId: a.studentId,
      chapterId: a.chapterId,
      conceptId: a.conceptId,
      questionId: a.questionId,
      correct: a.correct,
      timeMs: a.timeMs ?? 0,
      offline: a.offline ?? false,
      createdAt: a.createdAt ? new Date(a.createdAt) : new Date(),
    });

    // update mastery incrementally, mirroring the local engine
    const key = `${a.studentId}|${a.conceptId}`;
    const existing = st.masteries.get(key);
    const score = Math.max(0, Math.min(100, (existing?.score ?? 0) + (a.correct ? 18 : -12)));
    st.masteries.set(key, {
      studentId: a.studentId,
      chapterId: a.chapterId,
      conceptId: a.conceptId,
      score,
      attempts: (existing?.attempts ?? 0) + 1,
      correct: (existing?.correct ?? 0) + (a.correct ? 1 : 0),
      mastered: score >= 70,
      updatedAt: Date.now(),
    });
  }

  st.syncLogs.unshift({
    id: st.nextSyncId++,
    deviceId: deviceId || "shared-device",
    attempts: attempts.length,
    createdAt: new Date(),
  });
  return attempts.length;
}

export function mergeProgress(progress: IncomingProgress[]): number {
  const st = store();
  let saved = 0;
  for (const p of progress) {
    const key = `${p.studentId}|${p.conceptId}`;
    const existing = st.masteries.get(key);
    // last-write-wins by updatedAt — a stale device cannot clobber fresher data
    if (existing && (p.updatedAt ?? 0) <= existing.updatedAt) continue;
    st.masteries.set(key, {
      studentId: p.studentId,
      chapterId: p.chapterId,
      conceptId: p.conceptId,
      score: Math.max(0, Math.min(100, p.score)),
      attempts: p.attempts,
      correct: p.correct,
      mastered: p.mastered,
      updatedAt: p.updatedAt ?? Date.now(),
    });
    saved++;
  }
  return saved;
}

// ─── dashboard analytics (class-level learning gaps) ─────────────────────────

function conceptMeta(): Map<string, { name: LocalizedText; teachTip: LocalizedText; chapterId: string }> {
  const map = new Map<string, { name: LocalizedText; teachTip: LocalizedText; chapterId: string }>();
  for (const ch of CHAPTERS) {
    for (const c of ch.concepts) {
      map.set(c.id, { name: c.name, teachTip: c.teachTip, chapterId: ch.id });
    }
  }
  return map;
}

export function getDashboard() {
  const st = store();
  const chapters: Chapter[] = CHAPTERS;
  const meta = conceptMeta();

  // ── per-concept aggregates ──
  const byConcept = new Map<
    string,
    { total: number; sum: number; red: number; amber: number; green: number; attempts: number; correct: number }
  >();
  for (const m of st.masteries.values()) {
    const agg =
      byConcept.get(m.conceptId) ??
      { total: 0, sum: 0, red: 0, amber: 0, green: 0, attempts: 0, correct: 0 };
    agg.total += 1;
    agg.sum += m.score;
    if (m.score < 40) agg.red += 1;
    else if (m.score < 70) agg.amber += 1;
    else agg.green += 1;
    agg.attempts += m.attempts;
    agg.correct += m.correct;
    byConcept.set(m.conceptId, agg);
  }

  const concepts = Array.from(byConcept.entries()).map(([conceptId, agg]) => {
    const m = meta.get(conceptId);
    return {
      conceptId,
      chapterId: m?.chapterId ?? "unknown",
      name: m?.name ?? ({ en: conceptId, hi: conceptId, gu: conceptId, ta: conceptId } as LocalizedText),
      teachTip: m?.teachTip ?? ({ en: "", hi: "", gu: "", ta: "" } as LocalizedText),
      avgMastery: agg.total > 0 ? Math.round(agg.sum / agg.total) : 0,
      distribution: { red: agg.red, amber: agg.amber, green: agg.green },
      attempts: agg.attempts,
      accuracy: agg.attempts > 0 ? Math.round((agg.correct / agg.attempts) * 100) : 0,
    };
  });

  const chapterOrder = new Map(chapters.map((c) => [c.id, chapters.indexOf(c)]));
  const conceptOrder = new Map<string, number>();
  chapters.forEach((c) => c.concepts.forEach((cc, i) => conceptOrder.set(cc.id, i)));
  concepts.sort((a, b) => {
    const ca = chapterOrder.get(a.chapterId) ?? 99;
    const cb = chapterOrder.get(b.chapterId) ?? 99;
    if (ca !== cb) return ca - cb;
    return (conceptOrder.get(a.conceptId) ?? 0) - (conceptOrder.get(b.conceptId) ?? 0);
  });

  // ── per-student aggregates ──
  const byStudent = new Map<string, { sum: number; n: number; weakest: { conceptId: string; score: number } | null }>();
  for (const m of st.masteries.values()) {
    const agg = byStudent.get(m.studentId) ?? { sum: 0, n: 0, weakest: null };
    agg.sum += m.score;
    agg.n += 1;
    if (!agg.weakest || m.score < agg.weakest.score) {
      agg.weakest = { conceptId: m.conceptId, score: m.score };
    }
    byStudent.set(m.studentId, agg);
  }

  const struggling = STUDENTS.map((s) => {
    const agg = byStudent.get(s.id);
    const avg = agg && agg.n > 0 ? Math.round(agg.sum / agg.n) : 0;
    const w = agg?.weakest;
    return {
      studentId: s.id,
      name: s.name,
      avgMastery: avg,
      weakestConceptId: w?.conceptId ?? "",
      weakestName: w ? meta.get(w.conceptId)?.name ?? null : null,
      weakestScore: w?.score ?? 0,
    };
  })
    .filter((s) => s.avgMastery < 55)
    .sort((a, b) => a.avgMastery - b.avgMastery)
    .slice(0, 8);

  // ── recent activity feed ──
  const nameById = new Map(STUDENTS.map((s) => [s.id, s.name]));
  const activity = st.attempts.slice(0, 24).map((a) => ({
    id: a.id,
    studentName: nameById.get(a.studentId) ?? "—",
    conceptId: a.conceptId,
    conceptName: meta.get(a.conceptId)?.name ?? null,
    chapterId: a.chapterId,
    correct: a.correct,
    offline: a.offline,
    createdAt: a.createdAt.toISOString(),
  }));

  // ── KPIs ──
  const allMastery = Array.from(st.masteries.values());
  const avgMastery =
    allMastery.length > 0
      ? Math.round(allMastery.reduce((s, m) => s + m.score, 0) / allMastery.length)
      : 0;
  const conceptsAtRisk = concepts.filter((c) => c.avgMastery < 50).length;
  const offlineAttempts = st.attempts.filter((a) => a.offline).length;

  return {
    kpis: {
      students: STUDENTS.length,
      avgMastery,
      conceptsAtRisk,
      offlineAttempts,
    },
    concepts,
    struggling,
    activity,
    syncLog: st.syncLogs.slice(0, 8).map((l) => ({
      id: l.id,
      deviceId: l.deviceId,
      attempts: l.attempts,
      createdAt: l.createdAt.toISOString(),
    })),
    chapters: chapters.map((c) => ({ id: c.id, title: c.title, subject: c.subject })),
  };
}
