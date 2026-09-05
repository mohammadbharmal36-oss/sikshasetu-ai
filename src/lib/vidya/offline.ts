import { AttemptRecord, Chapter, ContentIndex, ProgressRecord } from "./types";
import { idbGet, idbGetAll, idbPut, getMeta, setMeta } from "./idb";

// ─── Content loader: fetch chapter packages once, then serve from IndexedDB ──

export async function fetchContentIndex(): Promise<ContentIndex> {
  const res = await fetch("/content/index.json", { cache: "no-store" });
  if (!res.ok) throw new Error("content index fetch failed");
  return (await res.json()) as ContentIndex;
}

/** Download a chapter package over the network and cache it in IndexedDB. */
export async function downloadChapter(chapterId: string): Promise<Chapter> {
  const res = await fetch(`/content/chapters/${chapterId}.json`, { cache: "no-store" });
  if (!res.ok) throw new Error("chapter download failed");
  const chapter = (await res.json()) as Chapter;
  await idbPut("chapters", chapter);
  return chapter;
}

/**
 * Get a chapter: from IndexedDB when offline (or already downloaded),
 * otherwise from the network (and cache it as a side effect).
 */
export async function loadChapter(chapterId: string, allowNetwork: boolean): Promise<Chapter | null> {
  const cached = await idbGet<Chapter>("chapters", chapterId);
  if (cached) return cached;
  if (!allowNetwork) return null;
  try {
    return await downloadChapter(chapterId);
  } catch {
    return null;
  }
}

export async function downloadedChapterIds(): Promise<string[]> {
  const all = await idbGetAll<Chapter>("chapters");
  return all.map((c) => c.id);
}

// ─── Local progress (per student) ─────────────────────────────────────────────

export async function loadLocalProgress(studentId: string): Promise<Record<string, number>> {
  const rows = await idbGetAll<ProgressRecord>("progress");
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (r.studentId === studentId) out[r.conceptId] = r.score;
  }
  return out;
}

export async function loadLocalProgressRows(studentId: string): Promise<ProgressRecord[]> {
  const rows = await idbGetAll<ProgressRecord>("progress");
  return rows.filter((r) => r.studentId === studentId);
}

export async function saveProgressRow(row: ProgressRecord): Promise<void> {
  await idbPut("progress", row);
}

export async function mergeServerProgress(
  studentId: string,
  serverRows: ProgressRecord[]
): Promise<Record<string, number>> {
  const local = await loadLocalProgressRows(studentId);
  const byConcept = new Map(local.map((r) => [r.conceptId, r]));
  for (const sr of serverRows) {
    const lr = byConcept.get(sr.conceptId);
    if (!lr || sr.score > lr.score) {
      byConcept.set(sr.conceptId, sr);
    }
  }
  const out: Record<string, number> = {};
  for (const [conceptId, r] of byConcept) {
    out[conceptId] = r.score;
    await saveProgressRow(r);
  }
  return out;
}

// ─── Offline sync queue ───────────────────────────────────────────────────────

export interface SyncResult {
  synced: number;
  lastSync: number;
}

/** Queue one attempt locally. It will sync to the server when online. */
export async function queueAttempt(attempt: Omit<AttemptRecord, "id" | "synced">): Promise<void> {
  await idbPut("attempts", { ...attempt, synced: false });
}

export async function pendingAttemptCount(): Promise<number> {
  const rows = await idbGetAll<AttemptRecord>("attempts");
  return rows.filter((r) => !r.synced).length;
}

/**
 * Flush the offline queue to the server.
 * Returns number of attempts synced; 0 when offline or nothing pending.
 */
export async function syncNow(): Promise<SyncResult> {
  const last = (await getMeta<number>("lastSync")) ?? 0;
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { synced: 0, lastSync: last };
  }
  const rows = await idbGetAll<AttemptRecord>("attempts");
  const pending = rows.filter((r) => !r.synced);
  if (pending.length === 0) return { synced: 0, lastSync: last };

  let deviceId = await getMeta<string>("deviceId");
  if (!deviceId) {
    deviceId = `shared-device-${Math.random().toString(36).slice(2, 6)}`;
    await setMeta("deviceId", deviceId);
  }

  const payload = {
    deviceId,
    attempts: pending.map((r) => ({
      studentId: r.studentId,
      chapterId: r.chapterId,
      conceptId: r.conceptId,
      questionId: r.questionId,
      correct: r.correct,
      timeMs: r.timeMs,
      offline: r.offline,
      createdAt: new Date(r.createdAt).toISOString(),
    })),
  };

  const res = await fetch("/api/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return { synced: 0, lastSync: last };

  const now = Date.now();
  for (const r of pending) {
    await idbPut("attempts", { ...r, synced: true });
  }
  await setMeta("lastSync", now);
  // also push latest progress rows for these students
  await pushProgressFor(pending.map((r) => r.studentId));
  return { synced: pending.length, lastSync: now };
}

/** Push local mastery snapshots to the server (best-effort). */
async function pushProgressFor(studentIds: string[]): Promise<void> {
  try {
    const unique = Array.from(new Set(studentIds));
    const all = await idbGetAll<ProgressRecord>("progress");
    const rows = all.filter((r) => unique.includes(r.studentId));
    if (rows.length === 0) return;
    await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ progress: rows }),
    });
  } catch {
    // best-effort; progress also travels with attempts on next flush
  }
}

export async function getLastSync(): Promise<number> {
  return (await getMeta<number>("lastSync")) ?? 0;
}
