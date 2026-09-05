import { NextRequest, NextResponse } from "next/server";
import { getStudents, getStudentProgress, getTeachers, verifyTeacherPin } from "@/lib/vidya/hardstore";

export const dynamic = "force-dynamic";

// GET /api/roster            → hardcoded class roster + teachers
// GET /api/roster?studentId= → roster + that student's mastery (merged with live demo activity)
export async function GET(req: NextRequest) {
  try {
    const studentId = req.nextUrl.searchParams.get("studentId");
    const students = getStudents();
    const progress = studentId ? getStudentProgress(studentId) : [];
    return NextResponse.json({ students, teachers: getTeachers(), progress });
  } catch (e) {
    console.error("roster error", e);
    return NextResponse.json({ error: "roster failed" }, { status: 500 });
  }
}

// POST /api/roster — teacher sign-in: { teacherId, pin } → { ok, teacher }
export async function POST(req: NextRequest) {
  try {
    const { teacherId, pin } = await req.json();
    if (!teacherId || typeof pin !== "string") {
      return NextResponse.json({ error: "bad request" }, { status: 400 });
    }
    if (!verifyTeacherPin(String(teacherId), pin)) {
      return NextResponse.json({ ok: false, error: "wrong pin" }, { status: 401 });
    }
    const teacher = getTeachers().find((t) => t.id === teacherId);
    return NextResponse.json({ ok: true, teacher });
  } catch (e) {
    console.error("teacher login error", e);
    return NextResponse.json({ error: "login failed" }, { status: 500 });
  }
}
