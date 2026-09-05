// ─── Chapter content (build-time import — deploy-safe) ────────────────────────
// The chapter packages are physically stored in /public/content so the client
// can fetch + cache them as "offline packages". The server imports the exact
// same files at build time, which keeps a single source of truth AND makes the
// API routes portable to serverless targets (no runtime fs reads of /public).

import type { Chapter, ContentIndex } from "./types";

import fractionsJson from "../../../public/content/chapters/fractions.json";
import decimalsJson from "../../../public/content/chapters/decimals.json";
import waterJson from "../../../public/content/chapters/water.json";
import indexJson from "../../../public/content/index.json";

export const CHAPTERS: Chapter[] = [
  fractionsJson as unknown as Chapter,
  decimalsJson as unknown as Chapter,
  waterJson as unknown as Chapter,
];

export const CONTENT_INDEX: ContentIndex = indexJson as unknown as ContentIndex;

export function findChapter(chapterId: string): Chapter | undefined {
  return CHAPTERS.find((c) => c.id === chapterId);
}
