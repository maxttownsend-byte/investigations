import { useId, useState, type FormEvent } from "react";
import { Loader2Icon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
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
import { useChoices } from "@/lib/queries";
import { formatDateTime, formatDay, londonDayKey, londonTime } from "@/lib/dates";
import type { ContactRow } from "@/lib/model";
import { markContactNotDone, saveRiddor, updateContact, updateIncident } from "@/lib/mutations";
import {
  contactLabel,
  directorRole,
  isAuthorityType,
  RIDDOR_CHECK,
  riddorDueFor,
  stageOneNotifications,
} from "@/lib/rules";
import { SubHeading, type StageProps } from "@/components/event/shared";
import { ContactDialog, type ContactField } from "@/components/event/contact-dialog";

/** Notifications whose due time the rules set: Directors one hour after the report, the RIDDOR report on RiddorDue. */
const DUE_BY_RULE = new Set(["Directors", "RIDDOR report"]);

const DONE_FIELDS: ContactField[] = [
  { key: "DoneAt", needed: true },
  { key: "DoneBy", needed: true },
  { key: "ContactMethod", needed: true },
  { key: "ContactSummary" },
  { key: "ContactRef" },
  { key: "ApprovedBy" },
  { key: "NextStep" },
];

export function StatutorySection({ props }: { props: StageProps }) {
  const { ctx, editable, save } = props;
  const incident = ctx.incident;
  const [authorityPending, setAuthorityPending] = useState<string | undefined>(undefined);

  async function setAuthority(value: string) {
    if (!editable || value === incident.authorityContact) return;
    setAuthorityPending(value);
    await save("Saved whether an authority made contact", () => updateIncident(incident, { AuthorityContact: { Value: value } }), ["incident"]);
    setAuthorityPending(undefined);
  }

  return (
    <div>
      <p className="mb-1 text-sm text-quiet">F1 7 Statutory decisions and notifications</p>
      <div className="flex flex-col gap-3 border-b border-line py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <p id="authority-q">Has an enforcing authority made contact?</p>
        <ChoiceButtonsFromList
          source="incidents"
          field="AuthorityContact"
          value={authorityPending ?? incident.authorityContact}
          onChange={(v) => void setAuthority(v)}
          disabled={!editable || authorityPending !== undefined}
          pending={authorityPending !== undefined}
          label="Has an enforcing authority made contact?"
        />
      </div>

      <SubHeading>RIDDOR decision</SubHeading>
      <RiddorForm props={props} />

      <SubHeading>Notifications</SubHeading>
      <Notifications props={props} />
    </div>
  );
}

function RiddorForm({ props }: { props: StageProps }) {
  const { ctx, editable, save } = props;
  const incident = ctx.incident;
  const uid = useId();
  const report = ctx.contacts.find((c) => c.type === "RIDDOR report");
  const [decision, setDecision] = useState(incident.riddorDecision ?? "");
  const [category, setCategory] = useState(incident.riddorCategory ?? "");
  const [decidedBy, setDecidedBy] = useState(incident.riddorDecidedBy ?? "");
  const [decidedAt, setDecidedAt] = useState<DateTimeValue>(dateTimeFrom(incident.riddorDecidedAt));
  // One HSE reference: if it was recorded on the RIDDOR report notification, it is already here.
  const [ref, setRef] = useState(incident.riddorRef ?? report?.ref ?? "");

  /** A decision made now is timed now, and made by the Managing Director (from INV_Leads) unless changed. */
  function choose(next: string) {
    setDecision(next);
    if (next !== "Reportable" && next !== "Not reportable") return;
    if (!decidedAt.day && !decidedAt.time) {
      const now = new Date();
      setDecidedAt({ day: londonDayKey(now), time: londonTime(now) });
    }
    if (!decidedBy.trim()) {
      const md = ctx.leads.find((l) => l.active && directorRole(l.role) === "Managing Director");
      if (md) setDecidedBy(`${md.name}, Managing Director`);
    }
  }
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const decided = decision === "Reportable" || decision === "Not reportable";
  const due = riddorDueFor(decision, category || undefined, incident.eventAt);
  const changed =
    decision !== (incident.riddorDecision ?? "") ||
    category !== (incident.riddorCategory ?? "") ||
    decidedBy !== (incident.riddorDecidedBy ?? "") ||
    JSON.stringify(decidedAt) !== JSON.stringify(dateTimeFrom(incident.riddorDecidedAt)) ||
    ref !== (incident.riddorRef ?? "");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !editable) return;
    const next: Record<string, string> = {};
    if (!decision) next.decision = "Choose the decision.";
    if (decision === "Reportable" && !category) next.category = "Choose the RIDDOR category.";
    if (decided && !decidedBy.trim()) next.decidedBy = "Say who made the decision.";
    const problem = dateTimeProblem(decidedAt, decided, { past: true });
    if (problem) next.decidedAt = problem;
    setErrors(next);
    if (Object.keys(next).length) {
      document.getElementById(`${uid}-${Object.keys(next)[0]}`)?.focus();
      return;
    }
    setBusy(true);
    await save("Saved the RIDDOR decision", () =>
      saveRiddor(ctx, {
        decision,
        category: decision === "Reportable" ? category : undefined,
        decidedBy: decidedBy.trim() || undefined,
        decidedAt: dateTimeToInstant(decidedAt),
        ref: ref.trim() || undefined,
      }),
      ["incident", "contacts"],
    );
    setBusy(false);
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <div>
        <p id={`${uid}-decision-label`} className="mb-1.5 font-semibold">
          RIDDOR decision
        </p>
        <div id={`${uid}-decision`} tabIndex={-1} className="outline-none">
          <ChoiceButtonsFromList
            source="incidents"
            field="RiddorDecision"
            value={decision}
            onChange={choose}
            disabled={!editable}
            label="RIDDOR decision"
          />
        </div>
        <FieldError id={`${uid}-decision-error`}>{errors.decision}</FieldError>
      </div>
      {decision === "Reportable" && (
        <div>
          <FieldLabel htmlFor={`${uid}-category`} needed>
            RIDDOR category
          </FieldLabel>
          <ChoiceSelect
            id={`${uid}-category`}
            source="incidents"
            field="RiddorCategory"
            value={category}
            onChange={setCategory}
            disabled={!editable}
            invalid={!!errors.category}
            describedBy={errors.category ? `${uid}-category-error` : undefined}
          />
          <FieldError id={`${uid}-category-error`}>{errors.category}</FieldError>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor={`${uid}-decidedBy`} needed={decided}>
            RIDDOR decision made by
          </FieldLabel>
          <p className="-mt-1 mb-1.5 text-sm text-quiet">For now the Managing Director decides and the HSE Lead records it.</p>
          <Input
            id={`${uid}-decidedBy`}
            value={decidedBy}
            onChange={(e) => setDecidedBy(e.target.value)}
            readOnly={!editable}
            maxLength={255}
            aria-invalid={!!errors.decidedBy || undefined}
            aria-describedby={errors.decidedBy ? `${uid}-decidedBy-error` : undefined}
            className="h-11 text-base"
          />
          <FieldError id={`${uid}-decidedBy-error`}>{errors.decidedBy}</FieldError>
        </div>
        <div>
          <FieldLabel htmlFor={`${uid}-decidedAt`} needed={decided} id={`${uid}-decidedAt-label`}>
            RIDDOR decision date and time
          </FieldLabel>
          <DateTimeField
            id={`${uid}-decidedAt`}
            value={decidedAt}
            onChange={setDecidedAt}
            disabled={!editable}
            invalid={!!errors.decidedAt}
            describedBy={errors.decidedAt ? `${uid}-decidedAt-error` : undefined}
            labelledBy={`${uid}-decidedAt-label`}
          />
          <FieldError id={`${uid}-decidedAt-error`}>{errors.decidedAt}</FieldError>
        </div>
      </div>
      {decision === "Reportable" && (
        <div className="rounded-[12px] bg-soft px-4 py-3">
          <p className="font-semibold">RIDDOR report due</p>
          <p>
            {due.day ? formatDay(due.day) : due.text ?? (incident.eventAt ? "Choose the category" : "Needs the date of the event")}
            {due.day && <span className="text-quiet">, counted from the date of the event</span>}
          </p>
          <p className="mt-1 font-semibold text-soon">{RIDDOR_CHECK}</p>
        </div>
      )}
      <div className="sm:max-w-sm">
        <FieldLabel htmlFor={`${uid}-ref`}>HSE reference number</FieldLabel>
        <Input id={`${uid}-ref`} value={ref} onChange={(e) => setRef(e.target.value)} readOnly={!editable} maxLength={255} className="h-11 text-base" />
      </div>
      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || !changed} className="h-11 rounded-[10px] px-5 text-base font-semibold">
            {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
            Save the RIDDOR decision
          </Button>
          {!changed && !busy && <span className="text-sm text-quiet">No changes to save</span>}
        </div>
      )}
      {incident.riddorDecidedAt && incident.riddorDecision && (
        <p className="text-sm text-quiet">
          Recorded: {incident.riddorDecision}
          {incident.riddorDecision === "Reportable" && incident.riddorCategory ? ` (${incident.riddorCategory})` : ""}, decided by {incident.riddorDecidedBy ?? "not recorded"} on{" "}
          {formatDateTime(incident.riddorDecidedAt)}.
        </p>
      )}
    </form>
  );
}

/** The notification rows. Stage 7 shows the same rows without Stage 1's notes. */
export function Notifications({ props, stageOneNotes = true }: { props: StageProps; stageOneNotes?: boolean }) {
  const { ctx, editable, actor } = props;
  const [adding, setAdding] = useState(false);
  const [recording, setRecording] = useState<ContactRow | undefined>(undefined);
  const [changing, setChanging] = useState<ContactRow | undefined>(undefined);
  const stageOne = new Map(stageOneNotifications(ctx).map((n) => [n.contact?.id, n]));
  const rows = ctx.contacts
    .filter((c) => !isAuthorityType(c.type))
    .sort((a, b) => a.id - b.id);
  const missing = stageOneNotes ? stageOneNotifications(ctx).filter((n) => !n.contact) : [];

  return (
    <div>
      {missing.length > 0 && (
        <p className="mb-3 rounded-[10px] bg-late-bg px-3 py-2 font-semibold text-late">
          No {missing.map((m) => m.label.toLowerCase()).join(" or ")} notification row. Use "Add the missing rows" at the top of the page.
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-quiet">No notifications recorded.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((c) => (
            <NotificationRow
              key={c.id}
              contact={c}
              props={props}
              stageOne={stageOneNotes && stageOne.has(c.id)}
              onRecord={() => setRecording(c)}
              onChange={() => setChanging(c)}
            />
          ))}
        </ul>
      )}
      {editable && (
        <Button type="button" variant="outline" onClick={() => setAdding(true)} className="mt-4 rounded-[10px] font-semibold">
          <PlusIcon aria-hidden="true" /> Add a notification
        </Button>
      )}
      {adding && (
        <ContactDialog
          props={props}
          title="Add a notification"
          submitLabel="Add"
          fields={[
            { key: "ContactType", needed: true, excludeChoice: (o) => isAuthorityType(o) },
            { key: "Title", needed: true },
            { key: "IsRequired", needed: true },
            { key: "DueAt" },
          ]}
          onClose={() => setAdding(false)}
        />
      )}
      {recording && (
        <ContactDialog
          props={props}
          title={`Record: ${contactLabel(recording)}`}
          submitLabel="Save"
          contact={recording}
          defaults={{ DoneAt: { day: londonDayKey(new Date()), time: londonTime(new Date()) }, DoneBy: actor.name }}
          fields={[
            { key: "DoneAt", needed: true },
            { key: "DoneBy", needed: true },
            { key: "ContactMethod", needed: true },
            { key: "ContactSummary" },
            { key: "ContactRef" },
            { key: "ApprovedBy" },
            { key: "NextStep" },
          ]}
          onClose={() => setRecording(undefined)}
        />
      )}
      {changing && (
        <ContactDialog
          props={props}
          title={`Change: ${contactLabel(changing)}`}
          description={
            DUE_BY_RULE.has(changing.type ?? "")
              ? `${changing.type}. The due time is set by the rules, so it isn't changed here.`
              : changing.type
          }
          submitLabel="Save"
          contact={changing}
          fields={[
            { key: "Title", needed: true },
            ...(DUE_BY_RULE.has(changing.type ?? "") ? [] : [{ key: "DueAt" } as ContactField]),
            ...(changing.doneAt ? DONE_FIELDS : [{ key: "NextStep" } as ContactField]),
          ]}
          undo={
            changing.doneAt
              ? {
                  label: "It hasn't been done",
                  confirmTitle: `Mark ${contactLabel(changing)} as not done?`,
                  confirmText: "This clears when it was done and who did it. What was said, the method and the reference stay on the row.",
                  saved: `Marked ${contactLabel(changing)} as not done`,
                  run: () => markContactNotDone(changing),
                }
              : undefined
          }
          onClose={() => setChanging(undefined)}
        />
      )}
    </div>
  );
}

function NotificationRow({
  contact,
  props,
  stageOne,
  onRecord,
  onChange,
}: {
  contact: ContactRow;
  props: StageProps;
  stageOne: boolean;
  onRecord: () => void;
  onChange: () => void;
}) {
  const { editable, save } = props;
  const uid = useId();
  const required = useChoices("contacts", "IsRequired");
  const [pending, setPending] = useState<string | undefined>(undefined);
  const now = Date.now();
  const late = !contact.doneAt && contact.required === "Yes" && contact.dueAt && contact.dueAt.getTime() < now;

  async function setRequired(value: string) {
    setPending(value);
    await save(`Updated ${contactLabel(contact)}`, () => updateContact(contact, { IsRequired: { Value: value } }), ["contacts"]);
    setPending(undefined);
  }

  return (
    <li className="grid gap-3 py-4 md:grid-cols-[1.3fr_1fr_1.3fr] md:items-start">
      <div className="min-w-0">
        <p className="font-semibold">{contactLabel(contact)}</p>
        <p className="text-sm text-quiet">
          {contact.type}
          {contact.title && contact.title !== contact.type ? `: ${contact.title}` : ""}
          {stageOne ? " · needed for Stage 1" : ""}
        </p>
      </div>
      <div>
        <label htmlFor={`${uid}-req`} className="block text-sm text-quiet">
          Required?
        </label>
        {required.data ? (
          <NativeSelect
            id={`${uid}-req`}
            value={pending ?? contact.required ?? ""}
            disabled={!editable || pending !== undefined}
            onChange={(e) => void setRequired(e.target.value)}
            className="h-10 text-base"
          >
            <NativeSelectOption value="" disabled>
              Choose
            </NativeSelectOption>
            {required.data.map((o) => (
              <NativeSelectOption key={o} value={o}>
                {o}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : (
          <p>{contact.required ?? "Not set"}</p>
        )}
      </div>
      <div className="flex flex-col items-start gap-1.5">
        {contact.doneAt ? (
          <>
            <Tone tone="done">Done {formatDateTime(contact.doneAt)}</Tone>
            <p className="text-sm text-quiet">
              {[contact.doneBy, contact.method, contact.ref].filter(Boolean).join(" · ")}
            </p>
            {editable && (
              <Button type="button" size="sm" variant="outline" onClick={onChange} aria-label={`Change ${contactLabel(contact)}`} className="rounded-[10px] font-semibold">
                Change
              </Button>
            )}
          </>
        ) : (
          <>
            {contact.dueAt ? (
              <Tone tone={late ? "late" : "quiet"}>
                {late ? "Late: due " : "Due "}
                {formatDateTime(contact.dueAt)}
              </Tone>
            ) : (
              <span className="text-sm text-quiet">No due time</span>
            )}
            {editable && (
              <div className="flex flex-wrap gap-2">
                {contact.required !== "No" && (
                  <Button type="button" size="sm" variant="outline" onClick={onRecord} className="rounded-[10px] font-semibold">
                    Record as done
                  </Button>
                )}
                <Button type="button" size="sm" variant="ghost" onClick={onChange} aria-label={`Change ${contactLabel(contact)}`} className="rounded-[10px] font-semibold text-link">
                  Change
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}
