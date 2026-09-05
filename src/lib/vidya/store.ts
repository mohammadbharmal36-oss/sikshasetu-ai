"use client";

import { create } from "zustand";
import type { Lang } from "./types";

// ─── Global app state (Zustand) ────────────────────────────────────────────────

export type Role = "student" | "teacher";
export type StudentStep = "picker" | "chapters" | "session" | "summary" | "progress";

interface VidyaState {
  lang: Lang;
  role: Role;
  studentId: string | null;
  studentName: string | null;
  teacherId: string | null;
  teacherName: string | null;
  step: StudentStep;
  activeChapterId: string | null;

  realOnline: boolean;
  simulatedOffline: boolean;
  /** effective connectivity: realOnline && !simulatedOffline */
  syncing: boolean;
  lastSync: number;
  pendingCount: number;
  downloadedChapters: string[];
  swReady: boolean;

  setLang: (l: Lang) => void;
  setRole: (r: Role) => void;
  setStudent: (id: string, name: string) => void;
  clearStudent: () => void;
  setTeacher: (id: string, name: string) => void;
  clearTeacher: () => void;
  setStep: (s: StudentStep) => void;
  setActiveChapter: (id: string | null) => void;

  setRealOnline: (v: boolean) => void;
  toggleSimulatedOffline: () => void;
  setSyncing: (v: boolean) => void;
  setSyncState: (pending: number, lastSync: number) => void;
  setDownloadedChapters: (ids: string[]) => void;
  addDownloadedChapter: (id: string) => void;
  setSwReady: (v: boolean) => void;
}

export const useVidya = create<VidyaState>((set, get) => ({
  lang: "en",
  role: "student",
  studentId: null,
  studentName: null,
  teacherId: null,
  teacherName: null,
  step: "picker",
  activeChapterId: null,

  realOnline: true,
  simulatedOffline: false,
  syncing: false,
  lastSync: 0,
  pendingCount: 0,
  downloadedChapters: [],
  swReady: false,

  setLang: (lang) => set({ lang }),
  setRole: (role) => set({ role }),
  setStudent: (studentId, studentName) => set({ studentId, studentName }),
  clearStudent: () => set({ studentId: null, studentName: null, step: "picker", activeChapterId: null }),
  setTeacher: (teacherId, teacherName) => set({ teacherId, teacherName }),
  clearTeacher: () => set({ teacherId: null, teacherName: null }),
  setStep: (step) => set({ step }),
  setActiveChapter: (activeChapterId) => set({ activeChapterId }),

  setRealOnline: (realOnline) => set({ realOnline }),
  toggleSimulatedOffline: () => set({ simulatedOffline: !get().simulatedOffline }),
  setSyncing: (syncing) => set({ syncing }),
  setSyncState: (pendingCount, lastSync) => set({ pendingCount, lastSync }),
  setDownloadedChapters: (downloadedChapters) => set({ downloadedChapters }),
  addDownloadedChapter: (id) =>
    set({ downloadedChapters: Array.from(new Set([...get().downloadedChapters, id])) }),
  setSwReady: (swReady) => set({ swReady }),
}));

/** Effective online status: real network AND not simulating offline. */
export function useEffectiveOnline(): boolean {
  const realOnline = useVidya((s) => s.realOnline);
  const sim = useVidya((s) => s.simulatedOffline);
  return realOnline && !sim;
}
