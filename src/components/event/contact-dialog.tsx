import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  ChoiceSelect,
  DateField,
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
import type { INV_ContactsWrite } from "../../../generated/models/INV_ContactsModel";
import { toSharePointInstant, type DayKey } from "@/lib/dates";
import type { ContactRow } from "@/lib/model";
import { createContact, saveContactRecord } from "@/lib/mutations";
import { useConfirm } from "@/hooks/use-confirm";
import { knownParties, useSuggestions } from "@/lib/suggestions";
import type { StageProps } from "@/components/event/shared";

export type ContactKey =
  | "Title"
  | "ContactType"
  | "IsRequired"
  | "DueAt"
  | "DoneAt"
  | "DoneBy"
  | "ContactMethod"
  | "ContactSummary"
  | "ApprovedBy"
  | "ContactRef"
  | "NextStep"
  | "InformedWho"
  | "LegalAdvice"
  | "Attendees"
  | "ItemsTaken"
  | "AdviceGiven"
  | "UnderCaution"
  | "ComplianceDate"
  | "FileLink";

type Kind = "text" | "textarea" | "datetime" | "date" | "choice";

const KIND: Record<ContactKey, Kind> = {
  Title: "text",
  ContactType: "choice",
  IsRequired: "choice",
  DueAt: "datetime",
  DoneAt: "datetime",
  DoneBy: "text",
  ContactMethod: "choice",
  ContactSummary: "textarea",
  ApprovedBy: "text",
  ContactRef: "text",
  NextStep: "text",
  InformedWho: "text",
  LegalAdvice: "text",
  Attendees: "textarea",
  ItemsTaken: "textarea",
  AdviceGiven: "textarea",
  UnderCaution: "choice",
  ComplianceDate: "date",
  FileLink: "text",
};

/** The workbook's "Label in the app" for each INV_Contacts column. */
const CONTACT_LABELS: Record<ContactKey, string> = {
  Title: "Who it is to or from",
  ContactType: "Type of contact",
  IsRequired: "Required?",
  DueAt: "Due",
  DoneAt: "Done",
  DoneBy: "By",
  ContactMethod: "Method",
  ContactSummary: "What was said, asked or sent (facts only)",
  ApprovedBy: "Approved by",
  ContactRef: "Reference number",
  NextStep: "Next step and date",
  InformedWho: "Authority: when the HSE Lead and Managing Director were told",
  LegalAdvice: "Authority: legal advice considered? (decision, by, date)",
  Attendees: "Authority: who attended, areas visited",
  ItemsTaken: "Authority: items photographed, sampled, removed or seized",
  AdviceGiven: "Authority: verbal advice given",
  UnderCaution: "Authority interview",
  ComplianceDate: "Notice: compliance date",
  FileLink: "Copy kept in the event's folder",
};

export interface ContactField {
  key: ContactKey;
  label?: ReactNode;
  guidance?: string;
  needed?: boolean;
  excludeChoice?: (option: string) => boolean;
}

type Value = string | DateTimeValue | DayKey | undefined;

function initialValue(key: ContactKey, contact: ContactRow | undefined, defaults: Partial<Record<ContactKey, Value>>): Value {
  if (defaults[key] !== undefined && !contact) return defaults[key];
  if (!contact) return KIND[key] === "datetime" ? { day: undefined, time: "" } : "";
  switch (key) {
    case "Title": return contact.title;
    case "ContactType": return contact.type ?? "";
    case "IsRequired": return contact.required ?? "";
    case "DueAt": return dateTimeFrom(contact.dueAt);
    case "DoneAt": return defaults.DoneAt !== undefined && !contact.doneAt ? defaults.DoneAt : dateTimeFrom(contact.doneAt);
    case "DoneBy": return contact.doneBy ?? (typeof defaults.DoneBy === "string" ? defaults.DoneBy : "");
    case "ContactMethod": return contact.method ?? "";
    case "ContactSummary": return contact.summary ?? "";
    case "ApprovedBy": return contact.approvedBy ?? "";
    case "ContactRef": return contact.ref ?? "";
    case "NextStep": return contact.nextStep ?? "";
    case "InformedWho": return contact.informedWho ?? "";
    case "LegalAdvice": return contact.legalAdvice ?? "";
    case "Attendees": return contact.attendees ?? "";
    case "ItemsTaken": return contact.itemsTaken ?? "";
    case "AdviceGiven": return contact.adviceGiven ?? "";
    case "UnderCaution": return contact.underCaution ?? "";
    case "ComplianceDate": return contact.complianceDate ?? "";
    case "FileLink": return contact.fileLink ?? "";
  }
}

export function ContactDialog({
  props,
  title,
  description,
  fields,
  contact,
  fixed,
  defaults = {},
  submitLabel,
  onClose,
  undo,
}: {
  props: StageProps;
  title: string;
  description?: string;
  fields: ContactField[];
  contact?: ContactRow;
  /** Values set by the app, not shown as fields (for example the contact type). */
  fixed?: Partial<INV_ContactsWrite>;
  defaults?: Partial<Record<ContactKey, Value>>;
  submitLabel: string;
  onClose: () => void;
  /** A second way out of the dialog that undoes the record, for example "It hasn't been done". */
  undo?: { label: string; confirmTitle: string; confirmText: string; saved: string; run: () => Promise<unknown> };
}) {
  const { ctx, save } = props;
  const uid = useId();
  const confirm = useConfirm();
  // Who it was to or from, and who did it, are offered from what the event already knows.
  const suggest = useSuggestions();
  const offeredFor = (key: ContactKey) => (key === "Title" ? knownParties(ctx) : suggest(key));
  const [values, setValues] = useState<Partial<Record<ContactKey, Value>>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, initialValue(f.key, contact, defaults)])),
  );
  const [errors, setErrors] = useState<Partial<Record<ContactKey, string>>>({});
  const [busy, setBusy] = useState(false);
  const set = (key: ContactKey, value: Value) => setValues((v) => ({ ...v, [key]: value }));

  function build(): { payload: Partial<INV_ContactsWrite>; problems: Partial<Record<ContactKey, string>> } {
    const payload: Record<string, unknown> = {};
    const problems: Partial<Record<ContactKey, string>> = {};
    for (const field of fields) {
      const value = values[field.key];
      const kind = KIND[field.key];
      if (kind === "datetime") {
        const dt = value as DateTimeValue;
        // When something was done can't be later than now; a due time can.
        const problem = dateTimeProblem(dt, !!field.needed, { past: field.key === "DoneAt" });
        if (problem) problems[field.key] = problem;
        const instant = dateTimeToInstant(dt);
        if (instant) payload[field.key] = toSharePointInstant(instant);
        else if (contact) payload[field.key] = null;
      } else if (kind === "date") {
        const day = value as string;
        if (!day && field.needed) problems[field.key] = "Choose the date.";
        if (day) payload[field.key] = day;
        else if (contact) payload[field.key] = null;
      } else if (kind === "choice") {
        const choice = (value as string) ?? "";
        if (!choice && field.needed) problems[field.key] = "Choose one.";
        if (choice) payload[field.key] = { Value: choice };
      } else {
        const text = ((value as string) ?? "").trim();
        if (!text && field.needed) problems[field.key] = "Fill this in.";
        if (text) payload[field.key] = text;
        else if (contact) payload[field.key] = null;
      }
    }
    return { payload: payload as Partial<INV_ContactsWrite>, problems };
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const { payload, problems } = build();
    setErrors(problems);
    const first = Object.keys(problems)[0];
    if (first) {
      document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }
    setBusy(true);
    const ok = await save(
      contact ? `Updated ${contact.title}` : `Added ${String(payload.Title ?? "the contact")}`,
      () =>
        contact
          ? saveContactRecord(ctx, contact, { ...payload, ...(fixed ?? {}) })
          : createContact(ctx.incident, { ...(fixed ?? {}), ...payload, Title: String(payload.Title ?? fixed?.Title ?? "") }),
      // Recording a notification can fill in the HSE reference or the day the lessons were issued.
      ["contacts", "incident"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  async function runUndo() {
    if (busy || !undo) return;
    const sure = await confirm({ title: undo.confirmTitle, description: undo.confirmText, confirmLabel: undo.label, destructive: true });
    if (!sure) return;
    setBusy(true);
    const ok = await save(undo.saved, undo.run, ["contacts"]);
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-[calc(100%-1.5rem)] rounded-[18px] shadow-xl sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">{title}</DialogTitle>
            {description && <DialogDescription className="text-quiet">{description}</DialogDescription>}
          </DialogHeader>
          {fields.map((field) => {
            const fid = `${uid}-${field.key}`;
            const errorId = `${fid}-error`;
            const kind = KIND[field.key];
            const error = errors[field.key];
            const label = field.label ?? CONTACT_LABELS[field.key];
            return (
              <div key={field.key}>
                <FieldLabel htmlFor={fid} needed={field.needed} id={`${fid}-label`}>
                  {label}
                </FieldLabel>
                {field.guidance && <p className="-mt-1 mb-1.5 text-sm whitespace-pre-line text-quiet">{field.guidance}</p>}
                {kind === "text" && offeredFor(field.key).length > 0 && (
                  <datalist id={`${fid}-offered`}>
                    {offeredFor(field.key).map((o) => (
                      <option key={o} value={o} />
                    ))}
                  </datalist>
                )}
                {kind === "text" && (
                  <Input
                    id={fid}
                    value={(values[field.key] as string) ?? ""}
                    onChange={(e) => set(field.key, e.target.value)}
                    list={offeredFor(field.key).length ? `${fid}-offered` : undefined}
                    autoComplete={offeredFor(field.key).length ? "off" : undefined}
                    maxLength={255}
                    aria-invalid={!!error || undefined}
                    aria-describedby={error ? errorId : undefined}
                    className="h-11 text-base"
                  />
                )}
                {kind === "textarea" && (
                  <Textarea
                    id={fid}
                    rows={3}
                    value={(values[field.key] as string) ?? ""}
                    onChange={(e) => set(field.key, e.target.value)}
                    aria-invalid={!!error || undefined}
                    aria-describedby={error ? errorId : undefined}
                    className="text-base"
                  />
                )}
                {kind === "datetime" && (
                  <DateTimeField
                    id={fid}
                    value={(values[field.key] as DateTimeValue) ?? { day: undefined, time: "" }}
                    onChange={(v) => set(field.key, v)}
                    invalid={!!error}
                    describedBy={error ? errorId : undefined}
                    labelledBy={`${fid}-label`}
                  />
                )}
                {kind === "date" && (
                  <DateField
                    id={fid}
                    value={(values[field.key] as string) || undefined}
                    onChange={(d) => set(field.key, d ?? "")}
                    invalid={!!error}
                    describedBy={error ? errorId : undefined}
                    labelledBy={`${fid}-label`}
                  />
                )}
                {kind === "choice" && (
                  <ChoiceSelect
                    id={fid}
                    source="contacts"
                    field={field.key}
                    value={(values[field.key] as string) ?? ""}
                    onChange={(v) => set(field.key, v)}
                    invalid={!!error}
                    describedBy={error ? errorId : undefined}
                    exclude={field.excludeChoice}
                  />
                )}
                <FieldError id={errorId}>{error}</FieldError>
              </div>
            );
          })}
          <div className="flex flex-wrap gap-3 pt-1">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              {submitLabel}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              Cancel
            </Button>
            {undo && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void runUndo()}
                className="h-11 rounded-[10px] border-late px-5 text-base font-semibold text-late hover:bg-late-bg hover:text-late sm:ml-auto"
              >
                {undo.label}
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
