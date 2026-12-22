// Stage 7, Feedback (F11) and Stage 8, Close (F12, F15).
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { CheckIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tone } from "@/components/brand";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ChoiceButtons, ChoiceSelect, DateTimeField, FieldError, FieldLabel } from "@/components/fields";
import { KeptQuestion, NotSet, SubHeading, TextQuestion, type StageProps } from "@/components/event/shared";
import { CheckRow } from "@/components/event/stage-checks";
import { AddButton, RecordDialog } from "@/components/event/records-ui";
import { DecisionDialog, DecisionTable } from "@/components/event/analysis-sections";
import { ActionDialog } from "@/components/event/actions-section";
import { PersonDialog } from "@/components/event/statements-section";
import { DoneDialog, NewDateDialog } from "@/components/event/timetable";
import { useConfirm } from "@/hooks/use-confirm";
import { cn } from "@/lib/utils";
import { formatDay, formatDateTime, londonDayKey, todayKey } from "@/lib/dates";
import { dateTimeFrom, dateTimeProblem, dateTimeToInstant, type DateTimeValue } from "@/lib/datetime-value";
import type { ActionRow, PersonRow, PlanRow } from "@/lib/model";
import { closeFile, issueLessons, saveCheck, updatePersonRow } from "@/lib/mutations";
import { canRecordDecision } from "@/lib/queries";
import { CHECK_COLUMNS, FEEDBACK_COLUMNS, isBlank, TEAM_GROUP, type FormValues } from "@/lib/records";
import {
  ACTION_CLOSED,
  applicableMilestones,
  byRef,
  checkerIsOwner,
  checklistDone,
  checklistRows,
  closeBlock,
  contactOfType,
  directorRole,
  effectiveDue,
  feedbackPeople,
  folderUrl,
  lastCheckDay,
  milestoneAuto,
  milestoneSettled,
  REOPEN_RESULTS,
  retentionFor,
  STAGES,
  workedCheck,
  type EventCtx,
} from "@/lib/rules";

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

// ---------------------------------------------------------------- Stage 7: people to tell first (F11 Part C)

function toldTone(p: PersonRow): { tone: "soon" | "done" | "quiet" | "info"; text: string } {
  if (p.feedbackNeeded === "No") return { tone: "quiet", text: "Not needed" };
  if (p.feedbackNeeded === "Yes") return p.feedbackAt ? { tone: "done", text: `Told ${formatDay(p.feedbackAt)}` } : { tone: "soon", text: "Not told yet" };
  return p.group === TEAM_GROUP ? { tone: "quiet", text: "Investigation team" } : { tone: "soon", text: "Must they be told?" };
}

export function ToldSection({ props }: { props: StageProps }) {
  const { ctx, editable, save, actor } = props;
  const [open, setOpen] = useState<PersonRow | undefined>(undefined);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<number | undefined>(undefined);
  const people = feedbackPeople(ctx);

  async function run(p: PersonRow, label: string, changed: Record<string, unknown>) {
    setBusy(p.id);
    await save(label, () => updatePersonRow(p, changed), ["people"]);
    setBusy(undefined);
  }

  return (
    <div>
      {editable && (
        <div className="mb-4">
          <AddButton onClick={() => setAdding(true)}>Add a person</AddButton>
        </div>
      )}
      {people.length === 0 ? (
        <p className="text-quiet">Nobody is recorded against this event yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {people.map((p) => {
            const state = toldTone(p);
            const pending = busy === p.id;
            return (
              <li key={p.id} className="flex flex-col gap-3 rounded-[18px] border border-line bg-white p-4">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-[#DCEFF9] font-heading text-[17px] text-link">
                    {initialsOf(p.name)}
                  </span>
                  <span className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setOpen(p)}
                      className="text-left font-semibold text-ink underline-offset-4 outline-none hover:text-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {p.name}
                    </button>
                    <span className="block text-quiet">{[p.group, p.organisation].filter(Boolean).join(", ")}</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Tone tone={state.tone}>{state.text}</Tone>
                  {pending && <Loader2Icon className="size-4 animate-spin text-quiet" aria-label="Saving" />}
                </div>
                {editable && !pending && !p.feedbackNeeded && p.group !== TEAM_GROUP && (
                  <ChoiceButtons
                    options={["Yes", "No"]}
                    value={undefined}
                    onChange={(v) => void run(p, `${p.name}: ${v === "Yes" ? "to be told" : "not needed"}`, { FeedbackNeeded: { Value: v } })}
                    label={`Must ${p.name} be told the outcome?`}
                    size="sm"
                  />
                )}
                {editable && !pending && p.feedbackNeeded === "Yes" && !p.feedbackAt && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void run(p, `Told ${p.name}`, { FeedbackAt: todayKey(), FeedbackBy: actor.name })}
                    className="h-10 self-start rounded-[10px] font-semibold"
                  >
                    <CheckIcon aria-hidden="true" /> Told today
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {open && (
        <RecordDialog
          title={open.name}
          description={[open.role, open.group, open.organisation].filter(Boolean).join(", ")}
          specs={FEEDBACK_COLUMNS}
          raw={open.raw}
          editable={editable}
          isNeeded={(spec, values) => spec.needed || (spec.key === "FeedbackBy" && !isBlank(values.FeedbackAt))}
          derive={(key, next) => (key === "FeedbackAt" && !isBlank(next.FeedbackAt) && isBlank(next.FeedbackBy) ? { ...next, FeedbackBy: actor.name } : next)}
          onSave={(payload) => save(`Saved ${open.name}`, () => updatePersonRow(open, payload), ["people"])}
          onClose={() => setOpen(undefined)}
        />
      )}
      {adding && <PersonDialog props={props} onClose={() => setAdding(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- Stage 7: lessons (F11 Part E)

export function LessonsSection({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const inc = ctx.incident;
  const allStaff = contactOfType(ctx, "All staff lessons");
  const [issuing, setIssuing] = useState(false);
  const row = (key: string) => ctx.lib.byKey.get(key);
  const q4 = row("F11-Q4");
  const q5 = row("F11-Q5");
  const q6 = row("F11-Q6");
  const q7 = row("F11-Q7");
  const issued = inc.lessonsIssuedAt;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {issued ? (
          <Tone tone="done">
            Issued {formatDay(issued)}
            {allStaff?.doneBy ? ` by ${allStaff.doneBy}` : ""}
          </Tone>
        ) : (
          <Tone tone="soon">Not issued yet</Tone>
        )}
        {editable && (
          <Button type="button" variant={issued ? "outline" : "default"} onClick={() => setIssuing(true)} className="h-11 rounded-[10px] font-semibold">
            {!issued && <CheckIcon aria-hidden="true" />}
            {issued ? "Change" : "Record the lessons as issued"}
          </Button>
        )}
      </div>
      {q4 && (
        <KeptQuestion
          row={q4}
          value={
            inc.lessons ? (
              <span className="whitespace-pre-line">{inc.lessons}</span>
            ) : (
              <span className="text-quiet">Not written yet. They are written in the report, in Stage 6.</span>
            )
          }
        />
      )}
      {q5 && <KeptQuestion row={q5} value={allStaff?.method ?? <NotSet />} />}
      {q6 && <TextQuestion row={q6} props={props} />}
      {q7 && (
        <KeptQuestion
          row={q7}
          value={[issued ? formatDay(issued) : undefined, allStaff?.doneBy, allStaff?.ref].filter(Boolean).join(", ") || <NotSet />}
        />
      )}
      {issuing && <IssueLessonsDialog props={props} onClose={() => setIssuing(false)} />}
    </div>
  );
}

/**
 * One step for issuing the lessons: the day on the event, the all staff
 * lessons notification, and how they were shared. Who issued them is the
 * signed-in person; the time starts at now.
 */
function IssueLessonsDialog({ props, onClose }: { props: StageProps; onClose: () => void }) {
  const { ctx, actor, save } = props;
  const uid = useId();
  const contact = contactOfType(ctx, "All staff lessons");
  const methodRow = ctx.lib.byKey.get("F11-Q5");
  const [at, setAt] = useState<DateTimeValue>(() => (contact?.doneAt ? dateTimeFrom(contact.doneAt) : dateTimeFrom(new Date())));
  const [method, setMethod] = useState(contact?.method ?? "");
  const [ref, setRef] = useState(contact?.ref ?? "");
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const problem = dateTimeProblem(at, true, { past: true });
    setError(problem);
    const when = dateTimeToInstant(at);
    if (problem || !when) {
      document.getElementById(`${uid}-at`)?.focus();
      return;
    }
    setBusy(true);
    const ok = await save(
      `Lessons issued ${formatDay(londonDayKey(when))}`,
      () => issueLessons(ctx, actor, { at: when, method: method || undefined, ref: ref.trim() || undefined }),
      ["incident", "contacts"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-[calc(100%-1.5rem)] rounded-[18px] shadow-xl sm:max-w-lg">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">Lessons issued</DialogTitle>
            <DialogDescription className="text-quiet">
              Recorded as issued by {actor.name}. This also records the all staff lessons notification, so it isn&apos;t entered twice.
            </DialogDescription>
          </DialogHeader>
          <div>
            <FieldLabel htmlFor={`${uid}-at`} id={`${uid}-at-label`} needed>
              Issued on
            </FieldLabel>
            <DateTimeField
              id={`${uid}-at`}
              value={at}
              onChange={setAt}
              invalid={!!error}
              describedBy={error ? `${uid}-at-error` : undefined}
              labelledBy={`${uid}-at-label`}
            />
            <FieldError id={`${uid}-at-error`}>{error}</FieldError>
          </div>
          <div>
            <FieldLabel htmlFor={`${uid}-method`}>{methodRow?.prompt ?? "Method"}</FieldLabel>
            <ChoiceSelect id={`${uid}-method`} source="contacts" field="ContactMethod" value={method} onChange={setMethod} />
          </div>
          <div>
            <FieldLabel htmlFor={`${uid}-ref`}>Attendance record or reference</FieldLabel>
            <Input id={`${uid}-ref`} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={255} className="h-11 text-base" />
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Save
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose} className="h-11 rounded-[10px] font-semibold">
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Stage 8: did the actions work? (F12)

function resultTone(a: ActionRow): { tone: "info" | "soon" | "late" | "quiet" | "done"; text: string } {
  if (a.status !== ACTION_CLOSED) return { tone: "quiet", text: "Close it first" };
  if (!a.checkResult || a.checkResult === "Not checked") return { tone: "soon", text: "Not checked" };
  if (a.checkResult === "Worked") return { tone: "done", text: "Worked" };
  if (REOPEN_RESULTS.includes(a.checkResult)) return { tone: "late", text: `${a.checkResult}${a.reopenedAs ? `, reopened as ${a.reopenedAs}` : ""}` };
  return { tone: "quiet", text: a.checkResult };
}

function tdLine(ctx: EventCtx): string {
  return ctx.leads
    .filter((l) => l.active && directorRole(l.role) === "Technical Director")
    .map((l) => `${l.name}, Technical Director`)
    .join("; ");
}

export function EffectSection({ props }: { props: StageProps }) {
  const { ctx, access } = props;
  const [open, setOpen] = useState<ActionRow | undefined>(undefined);
  const [telling, setTelling] = useState(false);
  const actions = [...ctx.actions].sort(byRef);
  const reviews = ctx.decisions.filter((d) => d.type === "Effectiveness reviewed");
  const canRecord = canRecordDecision(access, ctx.incident) && ctx.incident.status !== "Closed";
  return (
    <div>
      {canRecord && (
        <Button type="button" variant="outline" onClick={() => setTelling(true)} className="mb-4 h-11 rounded-[10px] font-semibold">
          Record that the Technical Director was told
        </Button>
      )}
      {actions.length === 0 ? (
        <p className="text-quiet">No actions. They are added in Stage 5.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          <li aria-hidden="true" className="hidden py-2 text-sm font-semibold text-quiet sm:grid sm:grid-cols-[4rem_minmax(0,1fr)_9rem_9rem_auto] sm:gap-3">
            <span>Ref</span>
            <span>Action</span>
            <span>Closed</span>
            <span>Check due</span>
            <span>Did it work?</span>
          </li>
          {actions.map((a) => {
            const r = resultTone(a);
            return (
              <li key={a.id} className="grid gap-1 py-3 sm:grid-cols-[4rem_minmax(0,1fr)_9rem_9rem_auto] sm:items-start sm:gap-3">
                <button
                  type="button"
                  onClick={() => setOpen(a)}
                  className="self-start text-left font-semibold text-link underline underline-offset-4 outline-none hover:text-band focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {a.ref}
                </button>
                <span className="whitespace-pre-line text-ink">{a.text}</span>
                <span className="text-sm text-quiet sm:text-base sm:text-ink">
                  <span className="sm:sr-only">Closed: </span>
                  {a.closedAt ? formatDay(a.closedAt) : "Not yet"}
                </span>
                <span className="text-sm text-quiet sm:text-base sm:text-ink">
                  <span className="sm:sr-only">Check due: </span>
                  {a.checkDue ? formatDay(a.checkDue) : ""}
                </span>
                <Tone tone={r.tone} className="self-start">
                  {r.text}
                </Tone>
              </li>
            );
          })}
        </ul>
      )}
      {reviews.length > 0 && (
        <>
          <SubHeading source="F12 Part C">Results reported</SubHeading>
          <DecisionTable decisions={reviews} empty="" />
        </>
      )}
      {open &&
        (open.status === ACTION_CLOSED ? (
          <CheckDialog props={props} row={open} onClose={() => setOpen(undefined)} />
        ) : (
          <ActionDialog props={props} row={open} onClose={() => setOpen(undefined)} />
        ))}
      {telling && (
        <DecisionDialog
          props={props}
          type="Effectiveness reviewed"
          title="Technical Director told"
          notifiedLabel="Told to"
          notifiedPreset={tdLine(ctx)}
          detailLabel="Results reported"
          saveLabel="Record it"
          onClose={() => setTelling(false)}
        />
      )}
    </div>
  );
}

function CheckDialog({ props, row, onClose }: { props: StageProps; row: ActionRow; onClose: () => void }) {
  const { ctx, editable, save, actor } = props;
  return (
    <RecordDialog
      title={`Effectiveness check: ${row.ref}`}
      description={
        <>
          {row.text}
          {row.checkDue ? ` Check due ${formatDay(row.checkDue)}.` : ""} The person who checks it can&apos;t be its owner
          {row.owner ? ` (${row.owner})` : ""}.
        </>
      }
      specs={CHECK_COLUMNS}
      raw={row.raw}
      editable={editable}
      isNeeded={(spec, values) => {
        const result = values.CheckResult as string;
        return !!result && result !== "Not checked" && ["CheckedBy", "CheckedAt", "WhatWasSeen"].includes(spec.key);
      }}
      derive={(key, next) => {
        // Choosing the result dates the check today and names the signed-in person as checker, unless they own the action.
        if (key !== "CheckResult") return next;
        const out = { ...next };
        if (isBlank(out.CheckedAt)) out.CheckedAt = todayKey();
        if (isBlank(out.CheckedBy) && !checkerIsOwner(actor.name, row.owner)) out.CheckedBy = actor.name;
        return out;
      }}
      validate={(values: FormValues): Record<string, string> => {
        const out: Record<string, string> = {};
        if (checkerIsOwner(values.CheckedBy as string, row.owner)) out.CheckedBy = "The person who checks an action can't be its owner.";
        const day = values.CheckedAt as string;
        if (day && day > todayKey()) out.CheckedAt = "The check date can't be in the future.";
        return out;
      }}
      onSave={(payload, values) =>
        save(`Saved the check on ${row.ref}`, async () => {
          const reopened = await saveCheck(ctx, row, payload, values.CheckResult as string);
          if (reopened) toast.info(`${reopened} opened from ${row.ref}. Give it an owner, a plan and the Technical Director's approval in Stage 5.`);
          return reopened;
        }, ["actions"])
      }
      onClose={onClose}
    />
  );
}

// ---------------------------------------------------------------- Stage 8: timescales (F15)

function metTone(m: PlanRow): { tone: "done" | "late" | "quiet" | "info"; text: string } | undefined {
  if (!m.actualDate) return undefined;
  const due = effectiveDue(m);
  if (!due || m.actualDate <= due) return { tone: "done", text: m.revisedDate ? "Yes, on the new date" : "Yes" };
  return milestoneSettled(m) ? { tone: "info", text: "Moved, with a reason" } : { tone: "late", text: "No" };
}

export function TimescalesSection({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const [action, setAction] = useState<{ plan: PlanRow; kind: "done" | "date" } | undefined>(undefined);
  const milestones = applicableMilestones(ctx);
  return (
    <div>
      <ul className="divide-y divide-line border-y border-line">
        {milestones.map((m) => {
          const met = metTone(m);
          const due = effectiveDue(m);
          const late = !milestoneSettled(m) && !!due && ((m.actualDate && m.actualDate > due) || (!m.actualDate && due < ctx.today));
          return (
            <li key={m.id} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
              <div className="min-w-0">
                <p className="font-semibold text-ink">{m.title}</p>
                <p className="text-sm text-quiet">
                  {[
                    m.targetDate ? `Target ${formatDay(m.targetDate)}` : "Dated later",
                    m.revisedDate ? `New date ${formatDay(m.revisedDate)}` : undefined,
                    m.actualDate ? `Done ${formatDay(m.actualDate)}` : "Not done yet",
                  ]
                    .filter(Boolean)
                    .join(". ")}
                </p>
                {m.revisedReason && <p className="text-sm text-quiet">Reason: {m.revisedReason}{m.revisedApprovedBy ? `. Approved by ${m.revisedApprovedBy}.` : ""}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                {met && <Tone tone={met.tone}>Met: {met.text}</Tone>}
                {!m.actualDate && milestoneAuto(ctx, m) && <span className="text-sm text-quiet">{milestoneAuto(ctx, m)?.note}</span>}
                {editable && !m.actualDate && !milestoneAuto(ctx, m) && (
                  <Button type="button" variant="outline" onClick={() => setAction({ plan: m, kind: "done" })} className="h-10 rounded-[10px] font-semibold">
                    Record as done
                  </Button>
                )}
                {editable && late && (
                  <Button type="button" variant="outline" onClick={() => setAction({ plan: m, kind: "date" })} className="h-10 rounded-[10px] font-semibold">
                    Give a new date and reason
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {action?.kind === "done" && <DoneDialog props={props} plan={action.plan} onClose={() => setAction(undefined)} />}
      {action?.kind === "date" && <NewDateDialog props={props} plan={action.plan} onClose={() => setAction(undefined)} />}
    </div>
  );
}

// ---------------------------------------------------------------- Stage 8: master checklist and closing (F15)

export function MasterSection({ props }: { props: StageProps }) {
  const { ctx, access, actor, save } = props;
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState<"Still to do" | "All">("Still to do");
  const all = checklistRows(ctx);
  const left = all.filter((r) => !checklistDone(ctx, r));
  const rows = show === "All" ? all : left;
  const open = closeBlock(ctx);
  const closed = ctx.incident.status === "Closed";
  const canClose = access.role === "hse" && !closed;

  async function close() {
    if (open.length || busy) return;
    const keep = retentionFor(new Date());
    const yes = await confirm({
      title: `Close ${ctx.incident.ref}?`,
      description: `The file closes and is kept until ${formatDay(keep)}, ten years from today. Closing also ticks 8.3: the file is complete and secured. Recorded as ${actor.name}, ${actor.signerRole}. A closed file can't be changed in the app.`,
      confirmLabel: "Close the file",
    });
    if (!yes) return;
    setBusy(true);
    await save(`Closed ${ctx.incident.ref}`, () => closeFile(ctx, actor), ["incident", "decisions"]);
    setBusy(false);
  }

  let stage = 0;
  const blocks: ReactNode[] = [];
  for (const row of rows) {
    if (row.stage !== stage) {
      stage = row.stage ?? 0;
      blocks.push(
        <h3 key={`h-${stage}`} className="mt-6 mb-1 text-[18px]">
          {stage >= 1 && stage <= 8 ? STAGES[stage - 1] : "Closure"}
        </h3>,
      );
    }
    blocks.push(<CheckRow key={row.key} row={row} props={props} />);
  }

  return (
    <div>
      {closed ? (
        <p className="mb-4 font-semibold text-ink">
          Closed{ctx.incident.closedAt ? ` ${formatDateTime(ctx.incident.closedAt)}` : ""}.
          {ctx.incident.retentionUntil ? ` Kept until ${formatDay(ctx.incident.retentionUntil)}.` : ""}
        </p>
      ) : (
        canClose && (
          <div className="mb-4">
            <Button type="button" disabled={open.length > 0 || busy} onClick={() => void close()} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Close the file
            </Button>
            {open.length > 0 && (
              <p className={cn("mt-2 text-sm text-quiet")}>
                {open.length} {open.length === 1 ? "item" : "items"} still to do before the file can close. Closing the file ticks 8.4 itself.
              </p>
            )}
          </div>
        )
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <span id="master-show" className="text-sm font-semibold text-ink">
          Show
        </span>
        <ChoiceButtons
          options={["Still to do", "All"]}
          value={show}
          onChange={(v) => setShow(v as "Still to do" | "All")}
          label="Show checklist items"
          size="sm"
        />
        <span className="text-sm text-quiet">
          {left.length} still to do, {all.length - left.length} done
        </span>
      </div>
      {rows.length === 0 && <p className="mt-4 text-ink">Every checklist item is done.</p>}
      {blocks}
      <FileClosure ctx={ctx} />
    </div>
  );
}

/** F15 file closure: three lines the app fills from the checks and the File closed decision. */
function FileClosure({ ctx }: { ctx: EventCtx }) {
  const row = (key: string) => ctx.lib.byKey.get(key);
  const checksDone = row("F15-Q38");
  const retention = row("F15-Q39");
  const closedBy = row("F15-Q40");
  if (!checksDone && !retention && !closedBy) return null;
  const last = lastCheckDay(ctx);
  const allChecked = workedCheck(ctx, "F15-8.1")?.state === "done";
  const closing = ctx.decisions
    .filter((d) => d.type === "File closed")
    .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0))
    .pop();
  const folder = folderUrl(ctx.incident.folderLink);
  const keep = ctx.incident.retentionUntil;
  return (
    <>
      <SubHeading source="F15">File closure</SubHeading>
      {checksDone && <KeptQuestion row={checksDone} value={allChecked && last ? formatDay(last) : <NotSet />} />}
      {retention && (
        <KeptQuestion
          row={retention}
          value={
            keep ? (
              <span>
                Keep until {formatDay(keep)}
                {folder && (
                  <>
                    {". "}
                    <a href={folder} target="_blank" rel="noreferrer noopener" className="font-semibold text-link underline underline-offset-4">
                      Event folder<span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  </>
                )}
              </span>
            ) : (
              <NotSet />
            )
          }
        />
      )}
      {closedBy && (
        <KeptQuestion
          row={closedBy}
          value={
            closing ? (
              [closing.signerName, closing.signerRole, closing.signedAt ? formatDateTime(closing.signedAt) : undefined].filter(Boolean).join(", ")
            ) : (
              <NotSet />
            )
          }
        />
      )}
    </>
  );
}
