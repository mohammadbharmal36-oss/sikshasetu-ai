"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  AlertTriangle,
  BookDown,
  CloudUpload,
  Download,
  GraduationCap,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  Target,
  TrendingUp,
  UserRound,
  WifiOff,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/lib/vidya/i18n";
import { pick } from "@/lib/vidya/types";
import type { Lang, LocalizedText } from "@/lib/vidya/types";
import { useVidya } from "@/lib/vidya/store";
import { downloadChapter, fetchContentIndex } from "@/lib/vidya/offline";
import { useToast } from "@/hooks/use-toast";

interface ConceptStat {
  conceptId: string;
  chapterId: string;
  name: LocalizedText;
  teachTip: LocalizedText;
  avgMastery: number;
  distribution: { red: number; amber: number; green: number };
  attempts: number;
  accuracy: number;
}

interface StrugglingStudent {
  studentId: string;
  name: string;
  avgMastery: number;
  weakestConceptId: string;
  weakestName: LocalizedText | null;
  weakestScore: number;
}

interface ActivityItem {
  id: string;
  studentName: string;
  conceptId: string;
  conceptName: LocalizedText | null;
  chapterId: string;
  correct: boolean;
  offline: boolean;
  createdAt: string;
}

interface DashboardData {
  kpis: { students: number; avgMastery: number; conceptsAtRisk: number; offlineAttempts: number };
  concepts: ConceptStat[];
  struggling: StrugglingStudent[];
  activity: ActivityItem[];
  syncLog: { id: string; deviceId: string; attempts: number; createdAt: string }[];
  chapters: { id: string; title: LocalizedText; subject: string }[];
}

interface TeacherListItem {
  id: string;
  name: string;
  subject: string;
  classTeacher: boolean;
}

function timeAgo(iso: string, lang: Lang): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return t(lang, "justNow");
  if (m < 60) return t(lang, "minutesAgo", { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return t(lang, "hoursAgo", { n: h });
  return t(lang, "daysAgo", { n: Math.round(h / 24) });
}

export function TeacherView({ lang, online }: { lang: Lang; online: boolean }) {
  const { downloadedChapters, setDownloadedChapters, teacherId, teacherName, setTeacher, clearTeacher } = useVidya();
  const { toast } = useToast();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [chapterFilter, setChapterFilter] = useState<string>("all");
  const [downloadingAll, setDownloadingAll] = useState(false);

  // ── teacher sign-in state (hardcoded demo accounts) ──
  const [teachers, setTeachers] = useState<TeacherListItem[]>([]);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [pinError, setPinError] = useState(false);

  useEffect(() => {
    if (!online) return;
    let alive = true;
    fetch("/api/roster", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (alive && Array.isArray(d.teachers)) setTeachers(d.teachers);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [online]);

  async function handleSignIn() {
    if (!pickedId || pin.length < 3 || signingIn) return;
    setSigningIn(true);
    setPinError(false);
    try {
      const res = await fetch("/api/roster", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teacherId: pickedId, pin }),
      });
      if (res.ok) {
        const d = await res.json();
        if (d?.ok && d.teacher) {
          setTeacher(d.teacher.id, d.teacher.name);
          setPin("");
          return;
        }
      }
      setPinError(true);
    } catch {
      setPinError(true);
    } finally {
      setSigningIn(false);
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setData((await res.json()) as DashboardData);
    } catch {
      toast({ description: t(lang, "loadFailed") });
    } finally {
      setLoading(false);
    }

  }, [lang]);

  useEffect(() => {
    const run = async () => {
      if (online && teacherId) await load();
      else setLoading(false);
    };
    run();
  }, [online, teacherId]);

  async function downloadAll() {
    if (!online) return;
    setDownloadingAll(true);
    try {
      const idx = await fetchContentIndex();
      for (const c of idx.chapters) {
        await downloadChapter(c.id);
      }
      setDownloadedChapters(idx.chapters.map((c) => c.id));
      toast({ description: t(lang, "downloadedAll") });
    } catch {
      toast({ description: t(lang, "loadFailed") });
    } finally {
      setDownloadingAll(false);
    }
  }

  // ── not signed in → login gate ──
  if (!teacherId) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-5">
        <div className="text-center">
          <h2 className="text-xl font-bold text-stone-800 sm:text-2xl" data-testid="teacher-login-title">
            {t(lang, "teacherLoginTitle")}
          </h2>
          <p className="mt-1 text-sm text-stone-500">{t(lang, "teacherLoginHint")}</p>
        </div>

        <Card className="border-stone-200">
          <CardContent className="flex flex-col gap-4 pt-5">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-400">
                {t(lang, "chooseTeacher")}
              </p>
              <div className="flex flex-col gap-2">
                {(teachers.length > 0
                  ? teachers
                  : Array.from({ length: 3 }).map((_, i) => ({ id: `t${i + 1}`, name: "", subject: "", classTeacher: false }))
                ).map((tc, i) => (
                  <button
                    key={tc.id}
                    type="button"
                    disabled={!tc.name}
                    onClick={() => setPickedId(tc.id)}
                    className={cn(
                      "flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left transition-all disabled:opacity-60",
                      pickedId === tc.id
                        ? "border-green-600 bg-green-50"
                        : "border-stone-200 bg-white hover:border-green-400"
                    )}
                    data-testid="teacher-option"
                  >
                    <span
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                        pickedId === tc.id ? "bg-green-600 text-white" : "bg-stone-100 text-stone-600"
                      )}
                    >
                      {tc.name ? <UserRound className="h-5 w-5" /> : <Loader2 className="h-4 w-4 animate-spin" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-stone-800">{tc.name || "\u00a0"}</span>
                      <span className="block text-xs text-stone-500">{tc.subject || "\u00a0"}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                handleSignIn();
              }}
            >
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <Input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={pin}
                    onChange={(e) => {
                      setPin(e.target.value.replace(/\D/g, ""));
                      setPinError(false);
                    }}
                    placeholder={t(lang, "pinLabel")}
                    className="h-11 rounded-xl pl-9 tabular-nums"
                    aria-label={t(lang, "pinLabel")}
                    data-testid="teacher-pin"
                  />
                </div>
                <Button
                  type="submit"
                  className="h-11 rounded-xl bg-green-700 px-5 font-semibold hover:bg-green-800"
                  disabled={!pickedId || pin.length < 3 || signingIn}
                  data-testid="teacher-signin"
                >
                  {signingIn ? <Loader2 className="h-4 w-4 animate-spin" /> : t(lang, "signIn")}
                </Button>
              </div>
              {pinError ? (
                <p className="text-xs font-semibold text-red-600" data-testid="pin-error">
                  {t(lang, "wrongPin")}
                </p>
              ) : (
                <p className="text-xs text-stone-400">{t(lang, "demoPinHint")}</p>
              )}
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  const filteredConcepts =
    chapterFilter === "all"
      ? data?.concepts ?? []
      : (data?.concepts ?? []).filter((c) => c.chapterId === chapterFilter);

  const recommendations =
    (data?.concepts ?? [])
      .filter((c) => c.avgMastery < 55)
      .sort((a, b) => a.avgMastery - b.avgMastery)
      .slice(0, 4) ?? [];

  const totalStudents = data?.kpis.students ?? 1;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-stone-800 sm:text-xl" data-testid="teacher-title">
            {t(lang, "teacherDashboard")}
          </h2>
          <p className="text-sm text-stone-500">
            {teacherName ? `${teacherName} · ` : ""}
            {t(lang, "classOverview")}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="rounded-full gap-1.5 text-stone-500"
            onClick={clearTeacher}
            aria-label={t(lang, "signOut")}
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">{t(lang, "signOut")}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full gap-1.5"
            onClick={downloadAll}
            disabled={!online || downloadingAll}
          >
            {downloadingAll ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <BookDown className="h-4 w-4" />
            )}
            <span className="hidden sm:inline">
              {downloadedChapters.length >= 3 ? t(lang, "downloadedAll") : t(lang, "prepareDevice")}
            </span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={load}
            disabled={!online || loading}
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            <span className="sr-only">{t(lang, "refresh")}</span>
          </Button>
        </div>
      </div>

      {!online ? (
        <div className="flex items-center gap-2 rounded-xl border border-stone-300 bg-stone-50 p-3 text-sm text-stone-500">
          <WifiOff className="h-4 w-4" /> Offline — showing last loaded data. Reconnect to refresh.
        </div>
      ) : null}

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: t(lang, "students"),
            value: data?.kpis.students ?? "—",
            icon: <GraduationCap className="h-5 w-5 text-green-700" />,
            bg: "bg-green-50",
          },
          {
            label: t(lang, "avgMastery"),
            value: data ? `${data.kpis.avgMastery}%` : "—",
            icon: <TrendingUp className="h-5 w-5 text-amber-600" />,
            bg: "bg-amber-50",
          },
          {
            label: t(lang, "conceptsAtRisk"),
            value: data?.kpis.conceptsAtRisk ?? "—",
            icon: <AlertTriangle className="h-5 w-5 text-red-500" />,
            bg: "bg-red-50",
          },
          {
            label: t(lang, "offlineAttempts"),
            value: data?.kpis.offlineAttempts ?? "—",
            icon: <CloudUpload className="h-5 w-5 text-sky-600" />,
            bg: "bg-sky-50",
          },
        ].map((k) => (
          <Card key={k.label} className="border-stone-200">
            <CardContent className="flex items-center gap-3 p-4">
              <span className={cn("flex h-10 w-10 items-center justify-center rounded-xl", k.bg)}>
                {k.icon}
              </span>
              <div>
                <p className="text-xl font-bold tabular-nums text-stone-800">{k.value}</p>
                <p className="text-xs text-stone-500">{k.label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* chapter filter */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setChapterFilter("all")}
          className={cn(
            "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
            chapterFilter === "all"
              ? "border-green-700 bg-green-700 text-white"
              : "border-stone-300 bg-white text-stone-600 hover:border-green-600"
          )}
        >
          {t(lang, "chaptersTitle")}: All
        </button>
        {(data?.chapters ?? []).map((c) => (
          <button
            key={c.id}
            onClick={() => setChapterFilter(c.id)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
              chapterFilter === c.id
                ? "border-green-700 bg-green-700 text-white"
                : "border-stone-300 bg-white text-stone-600 hover:border-green-600"
            )}
          >
            {pick(c.title, lang)}
          </button>
        ))}
      </div>

      {/* concept gaps */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t(lang, "conceptGaps")}</CardTitle>
          <p className="text-xs text-stone-400">{t(lang, "conceptGapsHint")}</p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {filteredConcepts.map((c) => {
            const { red, amber, green } = c.distribution;
            const total = Math.max(1, red + amber + green);
            return (
              <div key={c.conceptId} className="flex flex-col gap-1.5" data-testid="concept-bar">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        "h-2.5 w-2.5 shrink-0 rounded-full",
                        c.avgMastery >= 70 ? "bg-green-500" : c.avgMastery >= 50 ? "bg-amber-500" : "bg-red-500"
                      )}
                    />
                    <span className="truncate text-sm font-medium text-stone-700">
                      {pick(c.name, lang)}
                    </span>
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-stone-600">
                    {c.avgMastery}%
                  </span>
                </div>
                <div className="flex h-3 w-full overflow-hidden rounded-full">
                  <div className="bg-red-400" style={{ width: `${(red / total) * 100}%` }} title={`${red} < 40%`} />
                  <div className="bg-amber-300" style={{ width: `${(amber / total) * 100}%` }} title={`${amber} 40-69%`} />
                  <div className="bg-green-500" style={{ width: `${(green / total) * 100}%` }} title={`${green} ≥ 70%`} />
                </div>
                <div className="flex justify-between text-[11px] text-stone-400">
                  <span>
                    {red + amber + green}/{totalStudents} · {t(lang, "attempts")}: {c.attempts} · {t(lang, "accuracy")}: {c.accuracy}%
                  </span>
                </div>
              </div>
            );
          })}
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-6 w-6 animate-spin text-stone-300" />
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* struggling students */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{t(lang, "strugglingStudents")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {(data?.struggling ?? []).map((s) => (
              <div
                key={s.studentId}
                className="flex items-center gap-3 rounded-xl border border-stone-200 bg-white px-3 py-2.5"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-50 text-xs font-bold text-red-600">
                  {s.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-stone-700">{s.name}</p>
                  <p className="truncate text-xs text-stone-400">
                    {t(lang, "weakestConcept")}:{" "}
                    {s.weakestName ? pick(s.weakestName, lang) : s.weakestConceptId} ({s.weakestScore}%)
                  </p>
                </div>
                <div className="flex flex-col items-end">
                  <span
                    className={cn(
                      "text-sm font-bold tabular-nums",
                      s.avgMastery < 40 ? "text-red-600" : "text-amber-600"
                    )}
                  >
                    {s.avgMastery}%
                  </span>
                  <span className="text-[10px] text-stone-400">{t(lang, "avgMastery")}</span>
                </div>
              </div>
            ))}
            {(data?.struggling ?? []).length === 0 && !loading ? (
              <p className="py-4 text-center text-sm text-stone-400">—</p>
            ) : null}
          </CardContent>
        </Card>

        {/* recommendations */}
        <Card className="border-amber-200 bg-amber-50/40">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Target className="h-4 w-4 text-amber-600" />
              {t(lang, "recommendations")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {recommendations.length === 0 ? (
              <p className="py-4 text-center text-sm text-stone-500">
                {t(lang, "noRecommendations")}
              </p>
            ) : (
              recommendations.map((c) => (
                <div key={c.conceptId} className="rounded-xl bg-white p-3 border border-amber-200">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-amber-900">{pick(c.name, lang)}</p>
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-600">
                      {c.avgMastery}%
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-stone-600">
                    {pick(c.teachTip, lang)}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* recent activity */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{t(lang, "recentActivity")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="vm-scrollbar flex max-h-80 flex-col gap-1.5 overflow-y-auto pr-1">
              {(data?.activity ?? []).map((a) => (
                <div key={a.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-stone-50">
                  <span
                    className={cn(
                      "h-2 w-2 shrink-0 rounded-full",
                      a.correct ? "bg-green-500" : "bg-red-400"
                    )}
                  />
                  <span className="font-medium text-stone-700">{a.studentName}</span>
                  <span className="text-stone-400">
                    {a.correct ? t(lang, "gotRight") : t(lang, "gotWrong")}
                  </span>
                  <span className="truncate text-stone-500">
                    {a.conceptName ? pick(a.conceptName, lang) : a.conceptId}
                  </span>
                  {a.offline ? (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                      <Download className="h-2.5 w-2.5" />
                      {t(lang, "fromOffline")}
                    </span>
                  ) : null}
                  <span className="ml-auto shrink-0 text-[11px] text-stone-400">
                    {timeAgo(a.createdAt, lang)}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* sync log */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <CloudUpload className="h-4 w-4 text-sky-600" />
              {t(lang, "syncLog")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {(data?.syncLog ?? []).map((l) => (
              <div
                key={l.id}
                className="flex items-center justify-between rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm"
              >
                <div>
                  <p className="font-semibold text-stone-700">{l.deviceId}</p>
                  <p className="text-xs text-stone-400">{timeAgo(l.createdAt, lang)}</p>
                </div>
                <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-700">
                  {l.attempts} attempts
                </span>
              </div>
            ))}
            {(data?.syncLog ?? []).length === 0 ? (
              <p className="py-4 text-center text-sm text-stone-400">—</p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
