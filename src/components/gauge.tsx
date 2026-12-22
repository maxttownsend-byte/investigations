import { useId } from "react";
import { cn } from "@/lib/utils";
import { formatDay, plural, type DayKey } from "@/lib/dates";
import type { ReportClock } from "@/lib/rules";

// A pressure gauge counting down to the report date: red for late, yellow for
// the last third of the time, blue for the rest. Signed off: a copper disc.

const CX = 60;
const CY = 56;
const R = 42;
const START = 215; // degrees, lower left
const TODAY = 180; // the late / on-time boundary
const END = -35; // lower right
const YELLOW_END = TODAY - (TODAY - END) / 3;

function point(angle: number, radius = R) {
  const rad = (angle * Math.PI) / 180;
  return { x: CX + radius * Math.cos(rad), y: CY - radius * Math.sin(rad) };
}

function arc(from: number, to: number) {
  const a = point(from);
  const b = point(to);
  const large = from - to > 180 ? 1 : 0;
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${R} ${R} 0 ${large} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

function needleAngle(daysLeft: number, total: number): number {
  if (daysLeft < 0) return Math.min(START - 4, TODAY + 8 + Math.min(1, -daysLeft / total) * 20);
  const fraction = Math.min(1, daysLeft / total);
  return TODAY - fraction * (TODAY - END);
}

export function Gauge({
  clock,
  due,
  tone,
  size = "sm",
  className,
}: {
  clock: ReportClock;
  due?: DayKey;
  tone: "band" | "card";
  size?: "sm" | "lg";
  className?: string;
}) {
  const id = useId();
  const onBand = tone === "band";
  const ink = onBand ? "#FFFFFF" : "#10242F";
  const quiet = onBand ? "#CFE4F0" : "#54646D";
  const width = size === "lg" ? "w-[150px]" : "w-[104px]";

  if (clock.state === "signed") {
    return (
      <svg viewBox="0 0 120 110" className={cn(width, "shrink-0", className)} role="img" aria-labelledby={`${id}-t`}>
        <title id={`${id}-t`}>Report signed off</title>
        <defs>
          <linearGradient id={`${id}-copper`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#F3BD97" />
            <stop offset="0.35" stopColor="#CF8253" />
            <stop offset="0.7" stopColor="#B4673A" />
            <stop offset="1" stopColor="#8D4A26" />
          </linearGradient>
        </defs>
        <circle cx={CX} cy={50} r={30} fill={`url(#${id}-copper)`} />
        <path d="M 46 50 L 56 60 L 75 40" fill="none" stroke="#FFFFFF" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
        <text x={CX} y={100} textAnchor="middle" fontSize={12.5} fontWeight={600} fill={quiet}>
          Signed off
        </text>
      </svg>
    );
  }

  const known = clock.state === "open" && clock.daysLeft !== undefined && clock.total !== undefined;
  const daysLeft = known ? clock.daysLeft! : 0;
  const total = known ? clock.total! : 1;
  const big = !known ? "–" : daysLeft === 0 ? "Today" : String(Math.abs(daysLeft));
  const small = !known
    ? "no report date"
    : daysLeft === 0
      ? "report due"
      : daysLeft < 0
        ? `${daysLeft === -1 ? "day" : "days"} late`
        : `${daysLeft === 1 ? "day" : "days"} to report`;
  const angle = needleAngle(daysLeft, total);
  const tip = point(angle, R - 10);
  const left = point(angle + 90, 4);
  const right = point(angle - 90, 4);
  const spoken = !known
    ? "No report date"
    : daysLeft < 0
      ? `Report ${plural(-daysLeft, "day")} late${due ? `, due ${formatDay(due)}` : ""}`
      : daysLeft === 0
        ? `Report due today${due ? `, ${formatDay(due)}` : ""}`
        : `${plural(daysLeft, "day")} to report${due ? `, due ${formatDay(due)}` : ""}`;

  return (
    <svg
      viewBox="0 0 120 110"
      className={cn(width, "shrink-0", className)}
      role="img"
      aria-labelledby={`${id}-t ${id}-d`}
    >
      <title id={`${id}-t`}>Days to the report date</title>
      <desc id={`${id}-d`}>{spoken}</desc>
      <g fill="none" strokeWidth={10} strokeLinecap="butt">
        <path d={arc(START, TODAY + 2)} stroke={known ? "#E0474F" : "#9AA8B0"} />
        <path d={arc(TODAY - 2, YELLOW_END + 2)} stroke={known ? "#F7C548" : "#9AA8B0"} />
        <path d={arc(YELLOW_END - 2, END)} stroke={known ? "#34A7E0" : "#9AA8B0"} />
      </g>
      {known && (
        <g>
          <polygon
            points={`${tip.x.toFixed(2)},${tip.y.toFixed(2)} ${left.x.toFixed(2)},${left.y.toFixed(2)} ${right.x.toFixed(2)},${right.y.toFixed(2)}`}
            fill={ink}
          />
          <circle cx={CX} cy={CY} r={6} fill={ink} />
        </g>
      )}
      <text
        x={CX}
        y={known ? 86 : 70}
        textAnchor="middle"
        fontSize={big.length > 3 ? 19 : 22}
        fontWeight={700}
        fill={ink}
        style={{ fontFamily: "var(--brand-heading)" }}
      >
        {big}
      </text>
      <text x={CX} y={known ? 103 : 86} textAnchor="middle" fontSize={12.5} fontWeight={600} fill={quiet}>
        {small}
      </text>
    </svg>
  );
}
