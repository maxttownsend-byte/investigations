import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatDay, formatDayShort, plural, type DayKey } from "@/lib/dates";

const LEVEL_TONE: Record<number, string> = {
  1: "bg-risk-low text-band",
  2: "bg-soon-bg text-soon",
  3: "bg-late-bg text-late",
};

export function LevelPill({ level, className }: { level?: number; className?: string }) {
  if (!level) {
    return (
      <span className={cn("inline-flex items-center rounded-md border border-line px-2 py-0.5 text-sm text-quiet", className)}>
        No level
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-sm font-semibold whitespace-nowrap",
        LEVEL_TONE[level] ?? "bg-soft text-ink",
        className,
      )}
    >
      Level {level}
    </span>
  );
}

/** "2 days", "Today" or "3 days late" beside a due date. */
export function DueChip({ days, className }: { days: number; className?: string }) {
  const tone = days < 0 ? "bg-late-bg text-late" : days === 0 ? "bg-soon-bg text-soon" : "bg-soft text-ink";
  const label = days < 0 ? `${plural(-days, "day")} late` : days === 0 ? "Today" : plural(days, "day");
  return (
    <span className={cn("inline-flex items-center rounded-md px-1.5 py-0.5 text-sm font-semibold whitespace-nowrap", tone, className)}>
      {label}
    </span>
  );
}

/** The left column of a deadline row: how late, today, or how soon. */
export function DeadlineWhen({ days, day }: { days: number; day: DayKey }) {
  if (days < 0) {
    return (
      <div>
        <span className="font-heading block text-[22px] leading-tight text-late">{plural(-days, "day")}</span>
        <span className="text-sm text-quiet">late</span>
      </div>
    );
  }
  if (days === 0) {
    return (
      <div>
        <span className="font-heading block text-[22px] leading-tight">Today</span>
        <span className="text-sm text-quiet">{formatDayShort(day)}</span>
      </div>
    );
  }
  return (
    <div>
      <span className="font-heading block text-[22px] leading-tight">{formatDayShort(day)}</span>
      <span className="text-sm text-quiet">in {plural(days, "day")}</span>
    </div>
  );
}

export function DayText({ day, fallback = "Not set" }: { day?: DayKey; fallback?: string }) {
  return <>{day ? formatDay(day) : fallback}</>;
}

export function Tone({
  tone,
  children,
  className,
}: {
  tone: "late" | "soon" | "done" | "info" | "quiet";
  children: ReactNode;
  className?: string;
}) {
  const classes = {
    late: "bg-late-bg text-late",
    soon: "bg-soon-bg text-soon",
    done: "bg-[#F6E3D6] text-[#6E3A1E]",
    info: "bg-risk-low text-band",
    quiet: "bg-soft text-ink",
  }[tone];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-sm font-semibold whitespace-nowrap", classes, className)}>
      {children}
    </span>
  );
}
