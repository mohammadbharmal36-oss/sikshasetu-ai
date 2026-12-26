"use client";

import { useCallback, useEffect, useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CloudOff,
  Cloud,
  CloudUpload,
  Globe,
  GraduationCap,
  RefreshCw,
  UserRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { LANG_NAMES, t } from "@/lib/vidya/i18n";
import { useVidya } from "@/lib/vidya/store";
import { StudentView, ProgressPanel } from "./student-view";
import { TeacherView } from "./teacher-view";
import { pendingAttemptCount, syncNow, downloadedChapterIds, getLastSync } from "@/lib/vidya/offline";
import { useToast } from "@/hooks/use-toast";

export function VidyaApp() {
  const {
    lang,
    setLang,
    role,
    setRole,
    step,
    simulatedOffline,
    toggleSimulatedOffline,
    realOnline,
    setRealOnline,
    syncing,
    pendingCount,
    setSyncState,
    downloadedChapters,
    setDownloadedChapters,
    setSwReady,
  } = useVidya();
  const { toast } = useToast();
  const [mounted, setMounted] = useState(false);

  const online = realOnline && !simulatedOffline;

  // ── mount: service worker, initial sync state ──
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration flag
    setMounted(true);
    setRealOnline(navigator.onLine);

    // register the service worker (PWA offline shell)
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => setSwReady(true))
        .catch(() => undefined);
    }

    // hydrate downloaded chapters + sync state from IndexedDB
    (async () => {
      try {
        const ids = await downloadedChapterIds();
        setDownloadedChapters(ids);
      } catch {
        /* ignore */
      }
      try {
        const last = await getLastSync();
        const pending = await pendingAttemptCount();
        setSyncState(pending, last);
      } catch {
        /* ignore */
      }
    })();
  }, []);

  const refreshPending = useCallback(async () => {
    try {
      const pending = await pendingAttemptCount();
      setSyncState(pending, useVidya.getState().lastSync);
    } catch {
      /* ignore */
    }
  }, [setSyncState]);

  const trySync = useCallback(async () => {
    // read live state from the store so this callback never goes stale
    const st = useVidya.getState();
    if (st.syncing) return;
    if (typeof navigator !== "undefined" && (!navigator.onLine || st.simulatedOffline)) return;
    st.setSyncing(true);
    try {
      const r = await syncNow();
      if (r.synced > 0) {
        useVidya.getState().setSyncState(0, r.lastSync);
        toast({
          description: t(useVidya.getState().lang, "lastSyncAt", {
            time: new Date(r.lastSync).toLocaleTimeString(),
          }),
        });
      }
    } catch {
      /* offline or server busy — keep queue */
    } finally {
      useVidya.getState().setSyncing(false);
      refreshPending();
    }
  }, [refreshPending, toast]);

  // online/offline listeners (registered after trySync is declared to avoid TDZ)
  useEffect(() => {
    const goOnline = () => {
      setRealOnline(true);
      trySync();
    };
    const goOffline = () => setRealOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, [trySync]);

  // auto-sync every 20s while effectively online
  useEffect(() => {
    if (!mounted || !online) return;
    const id = setInterval(() => trySync(), 20000);
    return () => clearInterval(id);
  }, [mounted, online, trySync]);

  // sync immediately when returning online
  useEffect(() => {
    if (mounted && online && pendingCount > 0) trySync();
     
  }, [online]);

  const syncLabel = !mounted
    ? ""
    : syncing
      ? t(lang, "syncing")
      : pendingCount > 0
        ? t(lang, "pendingSync", { n: pendingCount })
        : t(lang, "synced");

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* tricolor strip */}
      <div className="vm-tricolor h-1.5 w-full" aria-hidden />

      {/* header */}
      <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-[#FBF8F1]/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-3 py-2.5 sm:px-5">
          {/* logo */}
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-700 text-white shadow-sm">
              <GraduationCap className="h-6 w-6" />
            </span>
            <div className="leading-tight">
              <p className="text-lg font-extrabold tracking-tight text-green-800">{t(lang, "appName")}</p>
              <p className="hidden text-[11px] text-stone-500 sm:block">{t(lang, "tagline")}</p>
            </div>
          </div>

          <div className="ml-auto flex items-center gap-2">
            {/* sync status */}
            <span
              className={cn(
                "hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold sm:inline-flex",
                pendingCount > 0 || syncing
                  ? "bg-amber-100 text-amber-800"
                  : "bg-green-100 text-green-800"
              )}
              data-testid="sync-badge"
            >
              {syncing ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : pendingCount > 0 ? (
                <CloudUpload className="h-3.5 w-3.5" />
              ) : (
                <Cloud className="h-3.5 w-3.5" />
              )}
              {syncLabel}
            </span>

            {/* offline simulation toggle */}
            <button
              type="button"
              onClick={() => {
                const turningOffline = !simulatedOffline;
                toggleSimulatedOffline();
                toast({
                  description: turningOffline
                    ? `${t(lang, "offlineModeOn")} — ${t(lang, "chaptersHint")}`
                    : t(lang, "online"),
                });
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                online
                  ? "border-stone-300 bg-white text-stone-500 hover:border-amber-400"
                  : "border-stone-400 bg-stone-700 text-white"
              )}
              aria-pressed={!online}
              data-testid="offline-toggle"
              title={t(lang, "simulateOffline")}
            >
              {online ? <Cloud className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
              {online ? t(lang, "online") : t(lang, "offline")}
            </button>

            {/* language selector */}
            <DropdownMenu>
              <DropdownMenuTrigger
                className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-600 hover:border-green-600"
                aria-label={t(lang, "language")}
                data-testid="lang-selector"
              >
                <Globe className="h-3.5 w-3.5" />
                {LANG_NAMES[lang]}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {(Object.keys(LANG_NAMES) as Array<keyof typeof LANG_NAMES>).map((l) => (
                  <DropdownMenuItem
                    key={l}
                    onClick={() => setLang(l)}
                    className={cn("cursor-pointer font-medium", lang === l && "bg-green-50 text-green-800")}
                  >
                    {LANG_NAMES[l]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* role tabs */}
        <div className="mx-auto max-w-5xl px-3 pb-2.5 sm:px-5">
          <Tabs value={role} onValueChange={(v) => setRole(v as "student" | "teacher")}>
            <TabsList className="grid h-11 w-full max-w-xs grid-cols-2">
              <TabsTrigger value="student" className="gap-1.5 text-sm font-semibold">
                <UserRound className="h-4 w-4" /> {t(lang, "student")}
              </TabsTrigger>
              <TabsTrigger value="teacher" className="gap-1.5 text-sm font-semibold">
                <GraduationCap className="h-4 w-4" /> {t(lang, "teacher")}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </header>

      {/* main */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-3 py-5 sm:px-5 sm:py-7">
        {role === "student" ? (
          step === "progress" ? (
            <ProgressPanel lang={lang} />
          ) : (
            <StudentView lang={lang} online={online} />
          )
        ) : (
          <TeacherView lang={lang} online={online} />
        )}
      </main>

      {/* footer */}
      <footer className="mt-auto border-t border-stone-200/80 bg-white/60">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-1.5 px-3 py-3 text-[11px] text-stone-400 sm:px-5">
          <span>
            {t(lang, "appName")} · {t(lang, "chaptersHint")} ({downloadedChapters.length}/3)
          </span>
          <span>PWA · IndexedDB · {t(lang, "simulateOffline")}: {simulatedOffline ? "ON" : "OFF"}</span>
        </div>
      </footer>
    </div>
  );
}
