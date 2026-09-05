"use client";

import type { FractionVisual } from "@/lib/vidya/types";

/** Language-neutral SVG fraction bar — shaded parts help visual learners. */
export function FractionBar({
  visual,
  label,
}: {
  visual: FractionVisual;
  label?: string;
}) {
  const { parts, shaded } = visual;
  const W = 320;
  const H = 64;
  const gap = 4;
  const segW = (W - gap * (parts - 1)) / parts;

  return (
    <figure className="flex flex-col items-center gap-2" aria-label={label}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full max-w-[340px] h-auto"
        role="img"
      >
        {Array.from({ length: parts }).map((_, i) => (
          <rect
            key={i}
            x={i * (segW + gap)}
            y={0}
            width={segW}
            height={H}
            rx={8}
            className={
              i < shaded
                ? "fill-amber-400 stroke-amber-600"
                : "fill-white stroke-stone-300"
            }
            strokeWidth={2}
          />
        ))}
      </svg>
      {label ? (
        <figcaption className="text-xs text-muted-foreground sr-only">{label}</figcaption>
      ) : null}
    </figure>
  );
}
