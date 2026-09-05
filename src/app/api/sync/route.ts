import { NextRequest, NextResponse } from "next/server";
import { applyAttemptFlush, mergeProgress, IncomingAttempt, IncomingProgress } from "@/lib/vidya/hardstore";

export const dynamic = "force-dynamic";

// POST /api/sync — flush an offline queue:
//   { deviceId, attempts: [...] }  → persist attempts + update mastery + log sync
//   { progress: [...] }            → upsert mastery snapshots (merge, keep best)
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    // ── progress merge path (last-write-wins by updatedAt) ──
    if (Array.isArray(body.progress) && body.progress.length > 0) {
      const saved = mergeProgress(body.progress as IncomingProgress[]);
      return NextResponse.json({ ok: true, progressSaved: saved });
    }

    // ── attempts flush path ──
    const attempts: IncomingAttempt[] = Array.isArray(body.attempts) ? body.attempts : [];
    if (attempts.length === 0) {
      return NextResponse.json({ ok: true, saved: 0 });
    }

    const saved = applyAttemptFlush(body.deviceId ?? "shared-device", attempts);
    return NextResponse.json({ ok: true, saved, lastSync: Date.now() });
  } catch (e) {
    console.error("sync error", e);
    return NextResponse.json({ error: "sync failed" }, { status: 500 });
  }
}
