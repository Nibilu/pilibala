import type { CSSProperties } from "react";
import {
  Ban,
  Clock,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleMinus,
  type LucideIcon,
} from "lucide-react";
import { cn } from "../lib/utils";
import { taskStatusIconVar, taskStatusIconVarDefault } from "../lib/status-colors";

/**
 * Unified task status glyph — the single source-of-truth icon for every
 * task/issue status. Each status maps to one Lucide icon (all drawn on the same
 * `viewBox="0 0 24 24"` so they scale proportionally at any size), so the whole
 * set reads as one consistent icon family:
 *
 *   backlog → circle-dashed · todo → circle · in_progress → animated open circle ·
 *   in_review → circle-dot · done → circle-check · blocked → circle-minus ·
 *   cancelled → ban · monitoring → clock · in_queue → circle-minus (blocked recoloured blue).
 *
 * The in-progress animation represents task workflow status, independently of
 * run execution. It remains between runs until the task status changes; live
 * indicators and run details report whether an agent is currently executing.
 *
 * Colour comes from the `--status-task-icon-*` CSS vars (AA-tuned, mode-aware;
 * see `index.css`). The glyph paints in `currentColor`, and the component
 * defaults `color` to the status' icon var — so it renders correctly
 * standalone, but a call site can recolour it by setting `color` on the SVG or
 * any ancestor (e.g. a chip pointing it at its foreground hue).
 */

export type StatusGlyphSize = "sm" | "md" | "lg";

/** sm 14 / md 16 / lg 20 — the only sizes the unified glyph ships at. */
const SIZE_PX: Record<StatusGlyphSize, number> = { sm: 14, md: 16, lg: 20 };

export type StatusGlyphStatus =
  | "backlog"
  | "todo"
  | "monitoring"
  | "in_progress"
  | "in_review"
  | "done"
  | "blocked"
  | "cancelled"
  | "in_queue";

/** Status → Lucide icon. `in_queue` borrows the blocked icon; its colour var resolves to blue.
 * `in_progress` is NOT here: it renders the custom {@link InProgressRing} below. */
const STATUS_ICON: Record<string, LucideIcon> = {
  idle: Circle,
  backlog: CircleDashed,
  todo: Circle,
  monitoring: Clock,
  in_review: CircleDot,
  done: CircleCheck,
  blocked: CircleMinus,
  cancelled: Ban,
  in_queue: CircleMinus,
};

/** Unknown statuses fall back to the backlog icon (matches the colour-var fallback). */
const STATUS_ICON_DEFAULT = CircleDashed;

interface StatusGlyphProps {
  status: string;
  /** sm 14 / md 16 / lg 20. Default `md`. */
  size?: StatusGlyphSize;
  className?: string;
  /** Accessible label; when set the SVG gets `role="img"`, else it's decorative. */
  title?: string;
}

/**
 * The in-progress glyph as an HTML ring, not a spinning SVG.
 *
 * FORK-PERF (do not regress to an SVG spin on the next upstream sync): a CSS
 * `transform` animation on an inline SVG element never leaves the renderer
 * main thread in Chromium — every frame re-runs the full paint lifecycle over
 * the whole document (traced: style recalc invalidated 60x/s with reason
 * "Animation", plus IntersectionObserver/PrePaint/Layerize per frame).
 * Measured on the tasks board (:3104, 2 spinning rows): ~10-11% of a core
 * continuously, ~0.1% with the animations paused.
 *
 * The rotation is additionally frame-capped with `steps(12, end)` (inline
 * `animation-timing-function` — wins over the Tailwind shorthand's `linear`
 * while the class keeps supplying name/duration and the motion-safe/
 * animate-none gating). Composited browsers pay ~nothing for either timing;
 * browsers that tick the animation on the main thread are bounded at 12
 * frames/s (~1/5 of the uncapped burn) with the classic 12-step activity
 * indicator look. Upstream (paperclip) still ships the 60fps SVG spin.
 */
function InProgressRing({ px, cssVar, className, a11y }: {
  px: number;
  cssVar: string;
  className?: string;
  a11y: { role: "img"; "aria-label": string; title: string } | { "aria-hidden": true };
}) {
  return (
    <span
      {...a11y}
      className={cn("inline-block shrink-0 rounded-full align-middle motion-safe:animate-spin", className)}
      style={{
        width: px,
        height: px,
        boxSizing: "border-box",
        borderWidth: px >= 20 ? 2 : 1.5,
        borderStyle: "solid",
        borderColor: "currentColor",
        borderTopColor: "transparent",
        color: `var(${cssVar})`,
        // Cap frame production; `spin` reuses Tailwind's existing keyframes.
        // The class above still owns name/duration and motion-safe/animate-none
        // gating — this only overrides the timing function.
        animationTimingFunction: "steps(12, end)",
        // Keep the rotation eligible for compositor promotion in browsers that
        // composite HTML transform animations.
        willChange: "transform",
      } as CSSProperties}
    />
  );
}

export function StatusGlyph({ status, size = "md", className, title }: StatusGlyphProps) {
  const px = SIZE_PX[size];
  const cssVar = taskStatusIconVar[status] ?? taskStatusIconVarDefault;
  const a11y = title
    ? ({ role: "img", "aria-label": title, title } as const)
    : ({ "aria-hidden": true } as const);

  if (status === "in_progress") {
    return <InProgressRing px={px} cssVar={cssVar} className={className} a11y={a11y} />;
  }

  const Icon = STATUS_ICON[status] ?? STATUS_ICON_DEFAULT;
  return (
    <Icon
      size={px}
      className={cn("inline-block shrink-0 align-middle", className)}
      style={{ color: `var(${cssVar})` } as CSSProperties}
      {...a11y}
    >
      {title ? <title>{title}</title> : null}
    </Icon>
  );
}
