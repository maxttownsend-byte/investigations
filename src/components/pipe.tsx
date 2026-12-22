import { CheckIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { STAGES } from "@/lib/rules";

// The company's own idea: a stage is a dashed drawing until it is finished, then it
// becomes fitted copper pipe. A finished length fills left to right in 0.9 s.

export function StagePipe({
  done,
  current,
  selected,
  notes,
  onSelect,
}: {
  done: boolean[];
  current: number;
  selected: number;
  notes: string[];
  onSelect: (stage: number) => void;
}) {
  return (
    <nav aria-label="Stages">
      <div className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0">
          {STAGES.slice(0, 7).map((name, i) => (
            <span
              key={`pipe-${name}`}
              className="absolute top-[12px] h-[10px] sm:top-[15px] sm:h-[18px]"
              style={{ left: `${(i + 0.5) * 12.5}%`, width: "12.5%" }}
            >
              {done[i] ? (
                <span className="block h-full w-full overflow-hidden">
                  <span className="pipe-fill copper block h-full w-full" />
                </span>
              ) : (
                <span className="block h-full w-full border-y-2 border-dashed border-white/85" />
              )}
            </span>
          ))}
        </div>
      <ol className="relative grid grid-cols-8">
        {STAGES.map((name, i) => {
          const stage = i + 1;
          const isDone = done[i];
          const isCurrent = stage === current && !isDone;
          const isSelected = stage === selected;
          return (
            <li key={name} className="relative z-10 flex min-w-0 flex-col items-center text-center">
              <button
                type="button"
                onClick={() => onSelect(stage)}
                aria-pressed={isSelected}
                aria-current={isCurrent ? "step" : undefined}
                className="group flex min-w-0 flex-col items-center gap-2 rounded-[10px] px-1 pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <span aria-hidden="true" className="relative grid size-[34px] place-items-center sm:size-12">
                  {isCurrent && <span aria-hidden="true" className="absolute -inset-[5px] rounded-full bg-white/30" />}
                  <span
                    className={cn(
                      "relative grid size-full place-items-center rounded-full font-heading text-lg sm:text-xl",
                      isDone && "copper border-2 border-[#8D4A26] text-white",
                      !isDone && isCurrent && "border-2 border-white bg-white text-band",
                      !isDone && !isCurrent && "border-2 border-dashed border-white bg-band text-white",
                    )}
                  >
                    {isDone ? <CheckIcon className="size-5 sm:size-6" strokeWidth={3} aria-hidden="true" /> : stage}
                  </span>
                </span>
                <span className="sr-only">
                  Stage {stage}
                  {isDone ? ", finished" : ""}:{" "}
                </span>
                <span
                  className={cn(
                    "max-sm:sr-only text-[15px] leading-tight font-semibold text-white",
                    isSelected && "border-b-[3px] border-[#E8A77E] pb-0.5",
                  )}
                >
                  {name}
                </span>
                <span className="max-sm:sr-only text-sm text-band-quiet">{notes[i]}</span>
              </button>
            </li>
          );
        })}
      </ol>
      </div>
      <p className="mt-3 text-center text-sm text-band-quiet sm:hidden" aria-hidden="true">
        <span className="font-semibold text-white">
          Stage {selected}: {STAGES[selected - 1]}
        </span>{" "}
        · {notes[selected - 1]}
      </p>
    </nav>
  );
}

export function MiniPipe({ done, current, className }: { done: boolean[]; current: number; className?: string }) {
  const finished = done.filter(Boolean).length;
  return (
    <div
      role="img"
      aria-label={`${finished} of 8 stages finished. At stage ${current}, ${STAGES[current - 1]}.`}
      className={cn("flex gap-[3px]", className)}
    >
      {done.map((isDone, i) => (
        <span
          key={STAGES[i]}
          className={cn(
            "h-[9px] min-w-0 flex-1 rounded-full",
            isDone ? "copper border border-[#8D4A26]" : "border-[1.5px] border-dashed border-[#7A8A93]",
          )}
        />
      ))}
    </div>
  );
}
