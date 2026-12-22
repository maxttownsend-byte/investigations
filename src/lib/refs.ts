// References a person can pick instead of typing: evidence, statements,
// timeline entries and causes.
import { byRef, causesInOrder, type EventCtx } from "@/lib/rules";
import { shortText } from "@/lib/ui-helpers";

export interface RefOption {
  ref: string;
  /** A few words that say what the reference is. */
  label?: string;
  group: string;
}

/** Evidence and statement references, and timeline entries and gaps when asked. */
export function evidenceRefOptions(ctx: EventCtx, withTimeline = false): RefOption[] {
  const out: RefOption[] = [...ctx.evidence].sort(byRef).map((e) => ({ ref: e.ref, label: shortText(e.description), group: "Evidence log" }));
  if (ctx.statements) {
    out.push(...[...ctx.statements].sort(byRef).map((st) => ({ ref: st.ref, label: st.personName, group: "Statements" })));
  }
  if (withTimeline) {
    out.push(
      ...ctx.timeline
        .filter((t) => /^[TG]-\d+$/.test(t.ref))
        .sort(byRef)
        .map((t) => ({ ref: t.ref, label: shortText(t.what), group: "Timeline" })),
    );
  }
  return out;
}

export function causeRefOptions(ctx: EventCtx, exclude?: string): RefOption[] {
  return causesInOrder(ctx)
    .filter((c) => c.ref !== exclude)
    .map((c) => ({ ref: c.ref, label: [c.level, shortText(c.statement, 22)].filter(Boolean).join(": "), group: "Cause register" }));
}
