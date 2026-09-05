import {
  Chapter,
  Concept,
  DiagnosticSession,
  Question,
  MASTER_THRESHOLD,
  GAIN_PER_CORRECT,
  LOSS_PER_WRONG,
} from "./types";

// ─── Adaptive Diagnostic Engine ───────────────────────────────────────────────
// Instead of a fixed quiz, the engine walks a prerequisite knowledge graph:
//  - Ask a question at the current goal concept.
//  - Wrong answer → drill DOWN to the first unmastered prerequisite
//    (e.g. "Adding Unlike Fractions" → "Equivalent Fractions" → "LCM").
//  - Correct answer → mastery rises; when the sub-concept is mastered,
//    climb back UP toward the chapter goal.
// ───────────────────────────────────────────────────────────────────────────────

export function getConcept(chapter: Chapter, conceptId: string): Concept | undefined {
  return chapter.concepts.find((c) => c.id === conceptId);
}

/** Concepts sorted so prerequisites always come before dependents. */
export function topoSort(chapter: Chapter): Concept[] {
  const byId = new Map(chapter.concepts.map((c) => [c.id, c]));
  const out: Concept[] = [];
  const state = new Map<string, "visiting" | "done">();

  function visit(c: Concept) {
    if (state.get(c.id) === "done" || state.get(c.id) === "visiting") return;
    state.set(c.id, "visiting");
    for (const p of c.prereq) {
      const pc = byId.get(p);
      if (pc) visit(pc);
    }
    state.set(c.id, "done");
    out.push(c);
  }
  chapter.concepts.forEach(visit);
  return out;
}

/** Depth of a concept = longest chain of prerequisites below it. */
export function conceptDepth(chapter: Chapter, conceptId: string, memo = new Map<string, number>()): number {
  if (memo.has(conceptId)) return memo.get(conceptId)!;
  const c = getConcept(chapter, conceptId);
  if (!c || c.prereq.length === 0) {
    memo.set(conceptId, 0);
    return 0;
  }
  const d = 1 + Math.max(...c.prereq.map((p) => conceptDepth(chapter, p, memo)));
  memo.set(conceptId, d);
  return d;
}

/**
 * Pick the next goal concept: the first goal (in topological order) that is
 * not yet mastered, falling back to the last concept.
 */
export function pickTarget(chapter: Chapter, mastery: Record<string, number>): string {
  const ordered = topoSort(chapter);
  const goals = ordered.filter((c) => c.goal);
  const candidates = goals.length > 0 ? goals : ordered;
  for (const c of candidates) {
    if ((mastery[c.id] ?? 0) < MASTER_THRESHOLD) return c.id;
  }
  // all goals mastered → revisit the final goal to keep score climbing
  return candidates[candidates.length - 1].id;
}

/** First unmastered prerequisite (deepest gap first: check prereqs of prereqs). */
function findPrereqGap(
  chapter: Chapter,
  conceptId: string,
  mastery: Record<string, number>,
  seen = new Set<string>()
): string | null {
  const c = getConcept(chapter, conceptId);
  if (!c) return null;
  for (const p of c.prereq) {
    if (seen.has(p)) continue;
    seen.add(p);
    if ((mastery[p] ?? 0) < MASTER_THRESHOLD) {
      // go deeper: is there an even earlier gap under this prereq?
      const deeper = findPrereqGap(chapter, p, mastery, seen);
      return deeper ?? p;
    }
  }
  return null;
}

export function startSession(
  chapter: Chapter,
  mastery: Record<string, number>,
  totalPlanned = 12
): DiagnosticSession {
  const targetId = pickTarget(chapter, mastery);
  const snapshot = { ...mastery };
  return {
    chapter,
    targetId,
    cursorId: targetId,
    path: [],
    askedQuestionIds: [],
    attempts: [],
    conceptVisits: {},
    masterySnapshot: { ...snapshot },
    masteryStart: { ...snapshot },
    totalPlanned,
    startedAt: Date.now(),
    finished: false,
    goalReached: false,
  };
}

/** Choose the least-recently-asked question at a concept. */
export function pickQuestion(chapter: Chapter, conceptId: string, asked: string[]): Question | null {
  const c = getConcept(chapter, conceptId);
  if (!c || c.questions.length === 0) return null;
  const unasked = c.questions.filter((q) => !asked.includes(q.id));
  const pool = unasked.length > 0 ? unasked : c.questions;
  // rotate through the pool deterministically
  const idx = asked.length % pool.length;
  return pool[idx];
}

export interface AnswerOutcome {
  updatedMastery: Record<string, number>;
  /** concept we drill down into (a prerequisite), if any */
  drillDownTo: string | null;
  /** concept the next question will come from */
  nextCursorId: string;
  finished: boolean;
  goalReached: boolean;
}

export function applyAnswer(
  session: DiagnosticSession,
  questionId: string,
  conceptId: string,
  correct: boolean,
  timeMs: number
): AnswerOutcome {
  const chapter = session.chapter;
  const mastery = session.masterySnapshot;

  let drillDownTo: string | null = null;
  let nextCursorId = conceptId;

  if (correct) {
    const score = mastery[conceptId] ?? 0;
    mastery[conceptId] = Math.min(100, score + GAIN_PER_CORRECT);
    if (mastery[conceptId] >= MASTER_THRESHOLD && conceptId !== session.targetId && session.path.length > 0) {
      // mastered a sub-concept → climb back one step toward the target
      nextCursorId = session.path.pop()!;
    } else if (mastery[conceptId] >= MASTER_THRESHOLD && conceptId === session.targetId) {
      return {
        updatedMastery: mastery,
        drillDownTo: null,
        nextCursorId: conceptId,
        finished: true,
        goalReached: true,
      };
    }
  } else {
    const score = mastery[conceptId] ?? 0;
    mastery[conceptId] = Math.max(0, score - LOSS_PER_WRONG);
    // drill down to the first unmastered prerequisite
    const gap = findPrereqGap(chapter, conceptId, mastery);
    if (gap && gap !== conceptId) {
      session.path.push(conceptId);
      drillDownTo = gap;
      nextCursorId = gap;
    }
  }

  const attemptsCount = session.attempts.length + 1;
  const finished = attemptsCount >= session.totalPlanned;
  const goalReached = (mastery[session.targetId] ?? 0) >= MASTER_THRESHOLD;

  return { updatedMastery: mastery, drillDownTo, nextCursorId, finished, goalReached };
}

/** Human-readable drill path from target → cursor, e.g. [unlike-add, equiv, lcm]. */
export function drillPath(session: DiagnosticSession): string[] {
  return [session.targetId, ...session.path.slice().reverse(), session.cursorId].filter(
    (v, i, arr) => arr.indexOf(v) === i
  );
}

export function masteryBand(score: number): "mastered" | "close" | "learning" | "new" {
  if (score >= MASTER_THRESHOLD) return "mastered";
  if (score >= 40) return "close";
  if (score > 0) return "learning";
  return "new";
}
