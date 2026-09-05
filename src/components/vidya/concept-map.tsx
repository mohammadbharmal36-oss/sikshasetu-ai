"use client";

import { Chapter, MASTER_THRESHOLD, pick } from "@/lib/vidya/types";
import { topoSort, conceptDepth } from "@/lib/vidya/engine";
import type { Lang } from "@/lib/vidya/types";
import { CheckCircle2, Circle, Target, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Compact knowledge-graph map: concepts grouped by depth level,
 * showing goal, mastered state and the current diagnostic cursor.
 */
export function ConceptMap({
  chapter,
  mastery,
  cursorId,
  lang,
}: {
  chapter: Chapter;
  mastery: Record<string, number>;
  cursorId?: string | null;
  lang: Lang;
}) {
  const ordered = topoSort(chapter);
  const levels = new Map<number, typeof ordered>();
  for (const c of ordered) {
    const d = conceptDepth(chapter, c.id);
    if (!levels.has(d)) levels.set(d, []);
    levels.get(d)!.push(c);
  }
  const depthList = Array.from(levels.keys()).sort((a, b) => b - a); // deep (basic) first

  return (
    <div className="flex flex-col gap-2" data-testid="concept-map">
      {depthList.map((d) => (
        <div key={d} className="flex flex-wrap items-center gap-2">
          {levels.get(d)!.map((c) => {
            const score = mastery[c.id] ?? 0;
            const mastered = score >= MASTER_THRESHOLD;
            const isCursor = c.id === cursorId;
            return (
              <span
                key={c.id}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  mastered
                    ? "border-green-300 bg-green-50 text-green-800"
                    : isCursor
                      ? "border-amber-400 bg-amber-50 text-amber-900 shadow-sm"
                      : score > 0
                        ? "border-orange-200 bg-orange-50 text-orange-800"
                        : "border-stone-200 bg-white text-stone-500"
                )}
              >
                {mastered ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : c.goal ? (
                  <Target className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                ) : isCursor ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                ) : (
                  <Circle className="h-3 w-3 shrink-0" />
                )}
                {pick(c.name, lang)}
                {score > 0 ? (
                  <span className="tabular-nums opacity-70">{Math.round(score)}%</span>
                ) : null}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Horizontal breadcrumb of the current drill-down path. */
export function DrillBreadcrumb({
  path,
  chapter,
  lang,
}: {
  path: string[];
  chapter: Chapter;
  lang: Lang;
}) {
  const byId = new Map(chapter.concepts.map((c) => [c.id, c]));
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs font-medium">
      {path.map((id, i) => {
        const c = byId.get(id);
        const last = i === path.length - 1;
        return (
          <span key={id} className="flex items-center gap-1">
            {i > 0 && <span className="text-amber-600">→</span>}
            <span
              className={cn(
                "rounded-md px-2 py-0.5",
                last ? "bg-amber-100 text-amber-900" : "bg-stone-100 text-stone-600"
              )}
            >
              {c ? pick(c.name, lang) : id}
            </span>
          </span>
        );
      })}
    </div>
  );
}
