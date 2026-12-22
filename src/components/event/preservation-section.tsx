import { useId, useState, type FormEvent } from "react";
import { Loader2Icon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  ChoiceButtons,
  ChoiceButtonsFromList,
  ChoiceSelect,
  DateTimeField,
  FieldError,
  FieldLabel,
} from "@/components/fields";
import {
  dateTimeFrom,
  dateTimeProblem,
  dateTimeToInstant,
  type DateTimeValue,
} from "@/lib/datetime-value";
import { Tone } from "@/components/brand";
import { useConfirm } from "@/hooks/use-confirm";
import { formatDateTime, londonDayKey, londonTime, toSharePointInstant } from "@/lib/dates";
import type { PersonRow } from "@/lib/model";
import { addPerson, setInstructionIssued, updatePerson } from "@/lib/mutations";
import { useChoices } from "@/lib/queries";
import { answerKind, groupBySection, recipients, stageRows } from "@/lib/rules";
import { ChoiceQuestion, KeptQuestion, NotSet, SubHeading, type StageProps } from "@/components/event/shared";
import { ReleasedItems, ThirdPartyRequests } from "@/components/event/evidence-section";
import { PersonDialog } from "@/components/event/statements-section";

const nowValue = (): DateTimeValue => ({ day: londonDayKey(new Date()), time: londonTime(new Date()) });

export function PreservationSection({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const incident = ctx.incident;
  const rows = stageRows(ctx, "F03");
  const partA = rows.filter((r) => answerKind(r) !== "choice");
  const ticks = groupBySection(rows.filter((r) => answerKind(r) === "choice"));
  const people = recipients(ctx).sort((a, b) => a.id - b.id);
  const issued = incident.instructionIssuedAt;
  const ackLeft = people.filter((p) => !p.instructionAckAt).length;
  const [choosing, setChoosing] = useState<"issue" | "change" | undefined>(undefined);
  const [recording, setRecording] = useState<{ person: PersonRow; what: "sent" | "ack" } | undefined>(undefined);
  const [editingPerson, setEditingPerson] = useState<PersonRow | undefined>(undefined);
  const [changingIssue, setChangingIssue] = useState(false);

  const partAValue = (key: string) => {
    switch (key) {
      case "F03-Q1":
        return `${incident.ref}${incident.summary ? `: ${incident.summary}` : ""}`;
      case "F03-Q2":
        return incident.leadName ? [incident.leadName, incident.leadRole].filter(Boolean).join(", ") : <NotSet />;
      case "F03-Q3":
        return issued ? formatDateTime(issued) : <span className="text-quiet">Not issued yet</span>;
      default:
        return <span className="text-quiet">Fixed wording on the instruction</span>;
    }
  };

  return (
    <div>
      {/* The whole instruction is one step: who gets it, how it goes, issue. */}
      <div className="mb-6 rounded-[14px] border border-line bg-white p-4">
        {issued ? (
          <>
            <p className="font-semibold text-ink">
              Issued {formatDateTime(issued)} to {people.length} {people.length === 1 ? "person" : "people"}.
            </p>
            <p className="text-sm text-quiet">
              {people.length === 0
                ? "Nobody is on the list. Choose who must get it."
                : ackLeft === 0
                  ? "Everyone on the list has acknowledged it."
                  : `${ackLeft} still to acknowledge. Tap "Acknowledged" beside each name in Part C when they confirm.`}
            </p>
            {editable && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="outline" className="h-10 rounded-[10px] font-semibold" onClick={() => setChoosing("change")}>
                  Change who gets it
                </Button>
                <Button type="button" variant="ghost" className="h-10 rounded-[10px] font-semibold text-link" onClick={() => setChangingIssue(true)}>
                  Change when it was issued
                </Button>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="font-semibold text-ink">The preservation instruction hasn't been issued.</p>
            <p className="text-sm text-quiet">One step: tick who must get it, say how it is sent, and issue it.</p>
            {editable && (
              <Button type="button" onClick={() => setChoosing("issue")} className="mt-3 h-11 rounded-[10px] px-5 text-base font-semibold">
                Issue the preservation instruction
              </Button>
            )}
          </>
        )}
      </div>

      {partA.length > 0 && <SubHeading source="F3">{partA[0].section}</SubHeading>}
      {partA.map((row) => (
        <KeptQuestion key={row.key} row={row} value={<span className="whitespace-pre-line">{partAValue(row.key)}</span>} />
      ))}

      {ticks.map((group) => (
        <div key={group.section}>
          <SubHeading source="F3">{group.section}</SubHeading>
          {group.rows.map((row) => (
            <ChoiceQuestion key={row.key} row={row} props={props} />
          ))}
        </div>
      ))}

      <SubHeading source="F3">Part C Distribution and acknowledgement</SubHeading>
      {people.length === 0 ? (
        <p className="text-quiet">Nobody yet. You choose who gets it when you issue it.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {people.map((p) => (
            <RecipientRow
              key={p.id}
              person={p}
              props={props}
              issued={!!issued}
              onEdit={() => setEditingPerson(p)}
              onRecord={(what) => setRecording({ person: p, what })}
            />
          ))}
        </ul>
      )}
      <ThirdPartyRequests props={props} />
      <ReleasedItems props={props} />
      {choosing && <IssueDialog props={props} mode={choosing} onClose={() => setChoosing(undefined)} />}
      {recording && <RecordInstructionDialog props={props} person={recording.person} what={recording.what} onClose={() => setRecording(undefined)} />}
      {editingPerson && <PersonDialog props={props} person={editingPerson} onClose={() => setEditingPerson(undefined)} />}
      {changingIssue && issued && <IssuedDialog props={props} issuedAt={issued} onClose={() => setChangingIssue(false)} />}
    </div>
  );
}

/** One person on the distribution list: when it was sent, and a one-tap acknowledgement. */
function RecipientRow({
  person: p,
  props,
  issued,
  onEdit,
  onRecord,
}: {
  person: PersonRow;
  props: StageProps;
  issued: boolean;
  onEdit: () => void;
  onRecord: (what: "sent" | "ack") => void;
}) {
  const { editable, save } = props;
  const [busy, setBusy] = useState(false);

  async function acknowledgedNow() {
    if (busy) return;
    setBusy(true);
    await save(
      `Recorded ${p.name}'s acknowledgement`,
      () => updatePerson(p, { InstructionAckAt: toSharePointInstant(new Date()) }),
      ["people"],
    );
    setBusy(false);
  }

  return (
    <li className="grid gap-3 py-4 md:grid-cols-[1.3fr_1fr_1fr] md:items-start">
      <div className="min-w-0">
        {editable ? (
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Change ${p.name}'s details`}
            className="text-left font-semibold text-link underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {p.name}
          </button>
        ) : (
          <p className="font-semibold">{p.name}</p>
        )}
        <p className="text-sm text-quiet">{[p.role, p.organisation, p.group].filter(Boolean).join(" · ")}</p>
      </div>
      {!issued ? (
        <p className="text-sm text-quiet md:col-span-2">Gets it when it is issued.</p>
      ) : (
        <>
          <div className="flex flex-col items-start gap-1.5">
            {p.instructionSentAt ? (
              <Tone tone="quiet">
                Sent {formatDateTime(p.instructionSentAt)}
                {p.instructionMethod ? `, ${p.instructionMethod}` : ""}
              </Tone>
            ) : (
              <span className="text-sm text-quiet">Not sent</span>
            )}
            {editable && (
              <Button
                type="button"
                size="sm"
                variant={p.instructionSentAt ? "ghost" : "outline"}
                aria-label={p.instructionSentAt ? `Change when the instruction was sent to ${p.name}` : undefined}
                className={p.instructionSentAt ? "rounded-[10px] font-semibold text-link" : "rounded-[10px] font-semibold"}
                onClick={() => onRecord("sent")}
              >
                {p.instructionSentAt ? "Change" : "Record as sent"}
              </Button>
            )}
          </div>
          <div className="flex flex-col items-start gap-1.5">
            {p.instructionAckAt ? (
              <Tone tone="done">Acknowledged {formatDateTime(p.instructionAckAt)}</Tone>
            ) : (
              <span className="text-sm text-quiet">Not acknowledged</span>
            )}
            {editable &&
              (p.instructionAckAt ? (
                <Button type="button" size="sm" variant="ghost" aria-label={`Change ${p.name}'s acknowledgement`} className="rounded-[10px] font-semibold text-link" onClick={() => onRecord("ack")}>
                  Change
                </Button>
              ) : (
                <Button type="button" size="sm" variant="outline" disabled={busy} aria-label={`${p.name} acknowledged it now`} className="rounded-[10px] font-semibold" onClick={() => void acknowledgedNow()}>
                  {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
                  Acknowledged
                </Button>
              ))}
          </div>
        </>
      )}
    </li>
  );
}

interface NewPerson {
  name: string;
  role: string;
  organisation: string;
  group: string;
  statement?: string;
}

const EMPTY_PERSON: NewPerson = { name: "", role: "", organisation: "", group: "", statement: undefined };
const NOT_SENT = "Not sent yet";

/**
 * Issuing the instruction in one go: tick who must get it (or add someone),
 * say how it is sent, issue. Used again to change the list afterwards.
 */
function IssueDialog({ props, mode, onClose }: { props: StageProps; mode: "issue" | "change"; onClose: () => void }) {
  const { ctx, save } = props;
  const incident = ctx.incident;
  const uid = useId();
  const everyone = [...ctx.people].sort((a, b) => a.id - b.id);
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(everyone.filter((p) => p.mustPreserve === "Yes").map((p) => p.id)));
  const [extra, setExtra] = useState<NewPerson[]>([]);
  const [adding, setAdding] = useState(everyone.length === 0);
  const [draft, setDraft] = useState<NewPerson>(EMPTY_PERSON);
  const [method, setMethod] = useState<string | undefined>(undefined);
  const [at, setAt] = useState<DateTimeValue>(nowValue());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const methods = useChoices("people", "InstructionMethod");
  const issued = !!incident.instructionIssuedAt;
  const recorded = (p: PersonRow) => !!(p.instructionSentAt || p.instructionAckAt);
  const newlyListed = everyone.filter((p) => chosen.has(p.id) && p.mustPreserve !== "Yes").length + extra.length;
  const askHow = mode === "issue" || (issued && newlyListed > 0);
  const count = chosen.size + extra.length;

  function toggle(p: PersonRow, on: boolean) {
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(p.id);
      else next.delete(p.id);
      return next;
    });
  }

  function addDraft() {
    const next: Record<string, string> = {};
    if (!draft.name.trim()) next.name = "Enter the name.";
    if (!draft.role.trim()) next.role = "Enter the role or job title.";
    if (!draft.group) next.group = "Choose their connection to the event.";
    if (!draft.statement) next.statement = "Say whether a statement is needed.";
    setErrors(next);
    if (Object.keys(next).length) {
      document.getElementById(`${uid}-new-${Object.keys(next)[0]}`)?.focus();
      return;
    }
    setExtra((prev) => [...prev, { ...draft, name: draft.name.trim(), role: draft.role.trim(), organisation: draft.organisation.trim() }]);
    setDraft(EMPTY_PERSON);
    setAdding(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (count === 0) next.people = "Tick at least one person, or add someone.";
    if (askHow && !method) next.method = "Choose how it is sent, or Not sent yet.";
    if (mode === "issue") {
      const problem = dateTimeProblem(at, true, { past: true });
      if (problem) next.at = problem;
    }
    if (adding && (draft.name.trim() || draft.role.trim())) next.name = "Add this person to the list first, or clear the name.";
    setErrors(next);
    if (Object.keys(next).length) return;
    const when = mode === "issue" ? dateTimeToInstant(at)! : new Date();
    const sending = askHow && method && method !== NOT_SENT ? { InstructionSentAt: toSharePointInstant(when), InstructionMethod: { Value: method } } : undefined;
    setBusy(true);
    const ok = await save(
      mode === "issue" ? "Issued the preservation instruction" : "Saved who gets the preservation instruction",
      async () => {
        for (const n of extra) {
          await addPerson(incident, {
            Title: n.name,
            PersonRole: n.role,
            ...(n.organisation ? { Organisation: n.organisation } : {}),
            PersonGroup: { Value: n.group },
            InterviewNeeded: { Value: n.statement! },
            MustPreserve: { Value: "Yes" },
            ...(sending ?? {}),
          });
        }
        for (const p of everyone) {
          const on = chosen.has(p.id);
          const changed: Record<string, unknown> = {};
          if (on && p.mustPreserve !== "Yes") changed.MustPreserve = { Value: "Yes" };
          if (!on && p.mustPreserve === "Yes" && !recorded(p)) changed.MustPreserve = { Value: "No" };
          if (on && sending && !p.instructionSentAt) Object.assign(changed, sending);
          if (Object.keys(changed).length) await updatePerson(p, changed);
        }
        if (mode === "issue") await setInstructionIssued(incident, when);
      },
      ["people", "incident"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  const fid = (name: string) => `${uid}-${name}`;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-[18px] shadow-xl sm:max-w-xl">
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">
              {mode === "issue" ? "Issue the preservation instruction" : "Who gets the preservation instruction"}
            </DialogTitle>
            <DialogDescription className="text-quiet">
              {mode === "issue" ? "Tick who must get it, say how it is sent, then issue it." : "Tick or untick people. Anyone it was already sent to stays on the list."}
            </DialogDescription>
          </DialogHeader>

          <fieldset aria-describedby={errors.people ? fid("people-error") : undefined}>
            <legend className="mb-2 font-semibold text-ink">Who must get it</legend>
            {everyone.length === 0 && extra.length === 0 && <p className="mb-2 text-sm text-quiet">Nobody is on this event yet. Add them below.</p>}
            <ul className="grid gap-2">
              {everyone.map((p) => {
                const id = fid(`p-${p.id}`);
                const locked = recorded(p);
                return (
                  <li key={p.id} className="flex items-start gap-3 rounded-[10px] border border-line px-3 py-2.5">
                    <Checkbox
                      id={id}
                      checked={chosen.has(p.id)}
                      disabled={locked || busy}
                      onCheckedChange={(v) => toggle(p, v === true)}
                      className="mt-0.5 size-5"
                    />
                    <label htmlFor={id} className="min-w-0 leading-snug">
                      <span className="font-semibold text-ink">{p.name}</span>
                      <span className="block text-sm text-quiet">
                        {[p.role, p.organisation, p.group].filter(Boolean).join(" · ")}
                        {locked ? ". Already sent, so stays on the list." : ""}
                      </span>
                    </label>
                  </li>
                );
              })}
              {extra.map((n, i) => (
                <li key={`new-${i}`} className="flex items-start justify-between gap-3 rounded-[10px] border border-line px-3 py-2.5">
                  <span className="min-w-0 leading-snug">
                    <span className="font-semibold text-ink">{n.name}</span>
                    <span className="block text-sm text-quiet">{[n.role, n.organisation, n.group, "added now"].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Button type="button" size="sm" variant="ghost" className="text-link" onClick={() => setExtra((prev) => prev.filter((_, j) => j !== i))}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
            <FieldError id={fid("people-error")}>{errors.people}</FieldError>
          </fieldset>

          {adding ? (
            <div className="grid gap-3 rounded-[12px] bg-soft p-3">
              <p className="font-semibold text-ink">Add someone not listed</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel htmlFor={fid("new-name")} needed>
                    Name
                  </FieldLabel>
                  <Input id={fid("new-name")} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={255} aria-invalid={!!errors.name || undefined} className="h-11 text-base" />
                  <FieldError id={fid("new-name-error")}>{errors.name}</FieldError>
                </div>
                <div>
                  <FieldLabel htmlFor={fid("new-role")} needed>
                    Role or job title
                  </FieldLabel>
                  <Input id={fid("new-role")} value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} maxLength={255} aria-invalid={!!errors.role || undefined} className="h-11 text-base" />
                  <FieldError id={fid("new-role-error")}>{errors.role}</FieldError>
                </div>
                <div>
                  <FieldLabel htmlFor={fid("new-org")}>Employer or organisation</FieldLabel>
                  <Input id={fid("new-org")} value={draft.organisation} onChange={(e) => setDraft({ ...draft, organisation: e.target.value })} maxLength={255} className="h-11 text-base" />
                </div>
                <div>
                  <FieldLabel htmlFor={fid("new-group")} needed>
                    Connection to the event
                  </FieldLabel>
                  <ChoiceSelect id={fid("new-group")} source="people" field="PersonGroup" value={draft.group} onChange={(v) => setDraft({ ...draft, group: v })} invalid={!!errors.group} />
                  <FieldError id={fid("new-group-error")}>{errors.group}</FieldError>
                </div>
              </div>
              <div>
                <p className="mb-1.5 font-semibold" id={fid("new-statement-label")}>
                  Statement needed? <span className="font-normal text-quiet">(needed)</span>
                </p>
                <div id={fid("new-statement")} tabIndex={-1} className="outline-none">
                  <ChoiceButtonsFromList source="people" field="InterviewNeeded" value={draft.statement} onChange={(v) => setDraft({ ...draft, statement: v })} label="Statement needed?" />
                </div>
                <FieldError id={fid("new-statement-error")}>{errors.statement}</FieldError>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" className="h-10 rounded-[10px] font-semibold" onClick={addDraft}>
                  Add to the list
                </Button>
                <Button type="button" variant="ghost" className="h-10 rounded-[10px]" onClick={() => { setAdding(false); setDraft(EMPTY_PERSON); setErrors({}); }}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" variant="outline" className="h-10 justify-self-start rounded-[10px] font-semibold" onClick={() => setAdding(true)}>
              <PlusIcon aria-hidden="true" /> Add someone not listed
            </Button>
          )}

          {askHow && (
            <div>
              <p className="mb-1.5 font-semibold text-ink" id={fid("method-label")}>
                {mode === "issue" ? "How is it being sent?" : "How was it sent to the people just added?"} <span className="font-normal text-quiet">(needed)</span>
              </p>
              {methods.data ? (
                <ChoiceButtons
                  options={[...methods.data, NOT_SENT]}
                  value={method}
                  onChange={setMethod}
                  disabled={busy}
                  label={mode === "issue" ? "How is it being sent?" : "How was it sent?"}
                />
              ) : (
                <p className="text-sm text-quiet">Loading the options</p>
              )}
              <p className="mt-1 text-sm text-quiet">Everyone ticked is recorded as sent at the same time. Choose Not sent yet to record each person later.</p>
              <FieldError id={fid("method-error")}>{errors.method}</FieldError>
            </div>
          )}

          {mode === "issue" && (
            <div>
              <FieldLabel htmlFor={fid("at")} needed id={fid("at-label")}>
                Issued
              </FieldLabel>
              <DateTimeField id={fid("at")} value={at} onChange={setAt} invalid={!!errors.at} describedBy={errors.at ? fid("at-error") : undefined} labelledBy={fid("at-label")} />
              <FieldError id={fid("at-error")}>{errors.at}</FieldError>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              {mode === "issue" ? `Issue it to ${count} ${count === 1 ? "person" : "people"}` : "Save the list"}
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

function RecordInstructionDialog({
  props,
  person,
  what,
  onClose,
}: {
  props: StageProps;
  person: PersonRow;
  what: "sent" | "ack";
  onClose: () => void;
}) {
  const { save } = props;
  const uid = useId();
  const confirm = useConfirm();
  const recorded = what === "sent" ? person.instructionSentAt : person.instructionAckAt;
  const [at, setAt] = useState<DateTimeValue>(recorded ? dateTimeFrom(recorded) : nowValue());
  const [method, setMethod] = useState(what === "sent" ? (person.instructionMethod ?? "") : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const heading = what === "sent" ? "Instruction sent" : "Instruction acknowledged";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    const problem = dateTimeProblem(at, true, { past: true });
    if (problem) next.at = problem;
    if (what === "sent" && !method) next.method = "Choose how it was sent.";
    setErrors(next);
    if (Object.keys(next).length) return;
    const instant = toSharePointInstant(dateTimeToInstant(at)!);
    setBusy(true);
    const ok = await save(
      what === "sent" ? `Recorded the instruction as sent to ${person.name}` : `Recorded ${person.name}'s acknowledgement`,
      () =>
        updatePerson(
          person,
          what === "sent"
            ? { InstructionSentAt: instant, InstructionMethod: { Value: method } }
            : { InstructionAckAt: instant },
        ),
      ["people"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  // A record made by mistake goes back to not sent or not acknowledged.
  async function clearRecord() {
    if (busy) return;
    const sure = await confirm({
      title: what === "sent" ? `Mark the instruction as not sent to ${person.name}?` : `Mark ${person.name}'s acknowledgement as not received?`,
      description: recorded ? `This clears ${formatDateTime(recorded)}.` : undefined,
      confirmLabel: what === "sent" ? "Not sent" : "Not acknowledged",
      destructive: true,
    });
    if (!sure) return;
    setBusy(true);
    const ok = await save(
      what === "sent" ? `Marked the instruction as not sent to ${person.name}` : `Marked ${person.name}'s acknowledgement as not received`,
      () => updatePerson(person, what === "sent" ? { InstructionSentAt: null as unknown as undefined } : { InstructionAckAt: null as unknown as undefined }),
      ["people"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-[18px] shadow-xl sm:max-w-lg">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">{heading}</DialogTitle>
            <DialogDescription className="text-quiet">{person.name}</DialogDescription>
          </DialogHeader>
          {what === "sent" && (
            <div>
              <FieldLabel htmlFor={`${uid}-method`} needed>
                How it was sent
              </FieldLabel>
              <ChoiceSelect id={`${uid}-method`} source="people" field="InstructionMethod" value={method} onChange={setMethod} invalid={!!errors.method} describedBy={errors.method ? `${uid}-method-error` : undefined} />
              <FieldError id={`${uid}-method-error`}>{errors.method}</FieldError>
            </div>
          )}
          <div>
            <FieldLabel htmlFor={`${uid}-at`} needed id={`${uid}-at-label`}>
              {heading}
            </FieldLabel>
            <DateTimeField id={`${uid}-at`} value={at} onChange={setAt} invalid={!!errors.at} describedBy={errors.at ? `${uid}-at-error` : undefined} labelledBy={`${uid}-at-label`} />
            <FieldError id={`${uid}-at-error`}>{errors.at}</FieldError>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Save
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              Cancel
            </Button>
            {recorded && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void clearRecord()}
                className="h-11 rounded-[10px] border-late px-5 text-base font-semibold text-late hover:bg-late-bg hover:text-late sm:ml-auto"
              >
                {what === "sent" ? "Not sent" : "Not acknowledged"}
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Corrects when the preservation instruction was issued, or takes it back to not issued. */
function IssuedDialog({ props, issuedAt, onClose }: { props: StageProps; issuedAt: Date; onClose: () => void }) {
  const { ctx, save } = props;
  const uid = useId();
  const confirm = useConfirm();
  const [at, setAt] = useState<DateTimeValue>(dateTimeFrom(issuedAt));
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  // Once it is recorded as sent or acknowledged, it was issued.
  const recordedFor = ctx.people.filter((p) => p.instructionSentAt || p.instructionAckAt).length;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const problem = dateTimeProblem(at, true, { past: true });
    setError(problem);
    if (problem) return;
    const instant = dateTimeToInstant(at)!;
    if (instant.getTime() === issuedAt.getTime()) {
      onClose();
      return;
    }
    setBusy(true);
    const ok = await save("Changed when the preservation instruction was issued", () => setInstructionIssued(ctx.incident, instant), ["incident"]);
    setBusy(false);
    if (ok) onClose();
  }

  async function notIssued() {
    if (busy || recordedFor > 0) return;
    const sure = await confirm({
      title: "Mark the preservation instruction as not issued?",
      description: `This clears ${formatDateTime(issuedAt)}.`,
      confirmLabel: "Not issued",
      destructive: true,
    });
    if (!sure) return;
    setBusy(true);
    const ok = await save("Marked the preservation instruction as not issued", () => setInstructionIssued(ctx.incident, undefined), ["incident"]);
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-[18px] shadow-xl sm:max-w-lg">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">When it was issued</DialogTitle>
            <DialogDescription className="text-quiet">The preservation instruction for {ctx.incident.ref}.</DialogDescription>
          </DialogHeader>
          <div>
            <FieldLabel htmlFor={`${uid}-at`} needed id={`${uid}-at-label`}>
              Issued
            </FieldLabel>
            <DateTimeField id={`${uid}-at`} value={at} onChange={setAt} invalid={!!error} describedBy={error ? `${uid}-at-error` : undefined} labelledBy={`${uid}-at-label`} />
            <FieldError id={`${uid}-at-error`}>{error}</FieldError>
          </div>
          {recordedFor > 0 && (
            <p className="text-sm text-quiet">
              It's recorded as sent or acknowledged for {recordedFor} {recordedFor === 1 ? "person" : "people"}, so it stays issued. You can still change the time.
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Save
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              Cancel
            </Button>
            {recordedFor === 0 && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void notIssued()}
                className="h-11 rounded-[10px] border-late px-5 text-base font-semibold text-late hover:bg-late-bg hover:text-late sm:ml-auto"
              >
                Not issued
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
