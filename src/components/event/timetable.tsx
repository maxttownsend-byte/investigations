import { useId, useState, type FormEvent } from "react";
import { ChevronDownIcon, Loader2Icon, MoreHorizontalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DateField, FieldError, FieldLabel } from "@/components/fields";
import { DueChip } from "@/components/brand";
import { cn } from "@/lib/utils";
import { dayDiff, formatDay, todayKey, type DayKey } from "@/lib/dates";
import type { PlanRow } from "@/lib/model";
import { clearMilestoneDone, markMilestoneDone, reviseMilestone } from "@/lib/mutations";
import { useConfirm } from "@/hooks/use-confirm";
import { appliesAtLevel, effectiveDue, milestoneAuto, milestoneLater } from "@/lib/rules";
import type { StageProps } from "@/components/event/shared";

export function Timetable({ props }: { props: StageProps }) {
  const { ctx, editable, save } = props;
  const confirm = useConfirm();
  const [open, setOpen] = useState(true);
  const [action, setAction] = useState<{ plan: PlanRow; kind: "done" | "date" } | undefined>(undefined);
  const today = todayKey(ctx.now);
  const milestones = ctx.plan
    .filter((p) => p.kind === "Milestone")
    .sort((a, b) => (a.milestoneNo ?? 0) - (b.milestoneNo ?? 0));

  async function notDone(plan: PlanRow) {
    const sure = await confirm({
      title: `Mark "${plan.title}" as not done?`,
      description: plan.actualDate ? `This clears the date it was done, ${formatDay(plan.actualDate)}.` : undefined,
      confirmLabel: "Not done yet",
      destructive: true,
    });
    if (sure) await save(`Marked ${plan.title} as not done`, () => clearMilestoneDone(plan), ["plan"]);
  }

  return (
    <section aria-labelledby="timetable-heading" className="mt-6">
      <h2 id="timetable-heading" className="text-[20px]">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="timetable-panel"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-2 rounded-[6px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ChevronDownIcon className={cn("size-5 transition-transform", !open && "-rotate-90")} aria-hidden="true" />
          Timetable
        </button>
      </h2>
      <ol id="timetable-panel" hidden={!open} className="mt-3 space-y-4">
        {milestones.length === 0 && <li className="text-quiet">No milestones on INV_Plan yet.</li>}
        {milestones.map((plan) => {
          const libRow = plan.milestoneNo !== undefined ? ctx.lib.byKey.get(`M${plan.milestoneNo}`) : undefined;
          const applies = libRow ? appliesAtLevel(libRow, ctx.level) : true;
          const due = effectiveDue(plan);
          const days = due ? dayDiff(today, due) : undefined;
          const done = !!plan.actualDate;
          const late = !done && applies && days !== undefined && days < 0;
          const later = libRow ? milestoneLater(libRow) : undefined;
          // Milestones the records show are filled in by the app; nobody records them by hand.
          const auto = !done && applies ? milestoneAuto(ctx, plan) : undefined;
          const menu = editable && (applies || done) && (done || !auto || !!due);
          return (
            <li key={plan.id} className="grid grid-cols-[18px_1fr_auto] gap-x-3">
              <span
                aria-hidden="true"
                className={cn(
                  "mt-1 size-4 rounded-full",
                  done ? "copper border border-[#8D4A26]" : late ? "bg-late" : "border-2 border-ink/70 bg-white",
                )}
              />
              <div className={cn("min-w-0", !applies && "text-quiet")}>
                <p className="leading-snug">{plan.title}</p>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-quiet">
                  {!applies ? (
                    <span>Not needed at Level {ctx.level}</span>
                  ) : done ? (
                    <span>
                      Done {formatDay(plan.actualDate!)}
                      {due ? `, due ${formatDay(due)}` : ""}
                    </span>
                  ) : due ? (
                    <>
                      <span>{formatDay(due)}</span>
                      {days !== undefined && <DueChip days={days} className="text-xs" />}
                    </>
                  ) : (
                    <span>{later ?? "Dated later"}</span>
                  )}
                </p>
                {auto && <p className="text-sm text-quiet">{auto.note}</p>}
                {plan.revisedDate && plan.targetDate && (
                  <p className="text-sm text-quiet">
                    New date agreed (was {formatDay(plan.targetDate)}): {plan.revisedReason}
                    {plan.revisedApprovedBy ? `. Approved by ${plan.revisedApprovedBy}.` : ""}
                  </p>
                )}
              </div>
              {menu && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Change ${plan.title}`}>
                      <MoreHorizontalIcon aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {done ? (
                      <>
                        <DropdownMenuItem onSelect={() => setAction({ plan, kind: "done" })}>Change the date it was done</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void notDone(plan)}>Not done yet</DropdownMenuItem>
                      </>
                    ) : (
                      <>
                        {!auto && <DropdownMenuItem onSelect={() => setAction({ plan, kind: "done" })}>Record as done</DropdownMenuItem>}
                        {due && <DropdownMenuItem onSelect={() => setAction({ plan, kind: "date" })}>Set a new date</DropdownMenuItem>}
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          );
        })}
      </ol>
      {action?.kind === "done" && <DoneDialog props={props} plan={action.plan} onClose={() => setAction(undefined)} />}
      {action?.kind === "date" && <NewDateDialog props={props} plan={action.plan} onClose={() => setAction(undefined)} />}
    </section>
  );
}

export function DoneDialog({ props, plan, onClose }: { props: StageProps; plan: PlanRow; onClose: () => void }) {
  const uid = useId();
  const changing = !!plan.actualDate;
  const [day, setDay] = useState<DayKey | undefined>(plan.actualDate ?? todayKey());
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!day) {
      setError("Choose the date it was done.");
      return;
    }
    if (day > todayKey()) {
      setError("The date can't be in the future.");
      return;
    }
    setBusy(true);
    if (day === plan.actualDate) {
      onClose();
      return;
    }
    const ok = await props.save(
      changing ? `Changed the date ${plan.title} was done` : `Recorded ${plan.title} as done`,
      () => markMilestoneDone(plan, day),
      ["plan"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-[18px] shadow-xl sm:max-w-md">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">{changing ? "Change the date it was done" : "Record as done"}</DialogTitle>
            <DialogDescription className="text-quiet">{plan.title}</DialogDescription>
          </DialogHeader>
          <div>
            <FieldLabel htmlFor={`${uid}-day`} needed id={`${uid}-day-label`}>
              Actual date
            </FieldLabel>
            <DateField id={`${uid}-day`} value={day} onChange={setDay} invalid={!!error} describedBy={error ? `${uid}-error` : undefined} labelledBy={`${uid}-day-label`} />
            <FieldError id={`${uid}-error`}>{error}</FieldError>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Save
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewDateDialog({ props, plan, onClose }: { props: StageProps; plan: PlanRow; onClose: () => void }) {
  const { ctx, actor, access } = props;
  const uid = useId();
  const [day, setDay] = useState<DayKey | undefined>(undefined);
  const [reason, setReason] = useState("");
  const [approvedBy, setApprovedBy] = useState(access.role === "hse" ? `${actor.name}, ${actor.signerRole}` : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (!day) next.day = "Choose the new date.";
    if (!reason.trim()) next.reason = "Give the reason for the new date.";
    if (!approvedBy.trim()) next.approvedBy = "Say who approved the new date.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    const ok = await props.save(
      `Set a new date for ${plan.title}`,
      () => reviseMilestone(ctx, plan, { day: day!, reason: reason.trim(), approvedBy: approvedBy.trim() }, actor, (d) => (d ? formatDay(d) : "no date")),
      ["plan", "decisions"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-[18px] shadow-xl sm:max-w-md">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">Set a new date</DialogTitle>
            <DialogDescription className="text-quiet">
              {plan.title}. Also recorded as a "Date extended" decision.
            </DialogDescription>
          </DialogHeader>
          <div>
            <FieldLabel htmlFor={`${uid}-day`} needed id={`${uid}-day-label`}>
              Revised date
            </FieldLabel>
            <DateField id={`${uid}-day`} value={day} onChange={setDay} invalid={!!errors.day} describedBy={errors.day ? `${uid}-day-error` : undefined} labelledBy={`${uid}-day-label`} />
            <FieldError id={`${uid}-day-error`}>{errors.day}</FieldError>
          </div>
          <div>
            <FieldLabel htmlFor={`${uid}-reason`} needed>
              Reason for the new date
            </FieldLabel>
            <Textarea id={`${uid}-reason`} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!errors.reason || undefined} aria-describedby={errors.reason ? `${uid}-reason-error` : undefined} className="text-base" />
            <FieldError id={`${uid}-reason-error`}>{errors.reason}</FieldError>
          </div>
          <div>
            <FieldLabel htmlFor={`${uid}-approved`} needed>
              New date approved by
            </FieldLabel>
            <Input id={`${uid}-approved`} value={approvedBy} onChange={(e) => setApprovedBy(e.target.value)} maxLength={255} aria-invalid={!!errors.approvedBy || undefined} aria-describedby={errors.approvedBy ? `${uid}-approved-error` : undefined} className="h-11 text-base" />
            <FieldError id={`${uid}-approved-error`}>{errors.approvedBy}</FieldError>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Save
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
