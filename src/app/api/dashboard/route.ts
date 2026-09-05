import { NextResponse } from "next/server";
import { getDashboard } from "@/lib/vidya/hardstore";

export const dynamic = "force-dynamic";

// GET /api/dashboard — class-level learning-gap analytics for the teacher view
// (hardcoded roster + seeded class story + any live demo activity in this
// server instance's memory)
export async function GET() {
  try {
    return NextResponse.json(getDashboard());
  } catch (e) {
    console.error("dashboard error", e);
    return NextResponse.json({ error: "dashboard failed" }, { status: 500 });
  }
}
