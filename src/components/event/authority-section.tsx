import { useState } from "react";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { formatDateTime, londonDayKey, londonTime } from "@/lib/dates";
import type { ContactRow, LibraryRow } from "@/lib/model";
import { answerKind, authorityContact, contactRef, groupBySection, stageRows } from "@/lib/rules";
import {
  ChoiceQuestion,
  KeptQuestion,
  NotSet,
  SubHeading,
  Wording,
  type StageProps,
} from "@/components/event/shared";
import { ContactDialog, type ContactField } from "@/components/event/contact-dialog";

const OTHER_TYPES = ["Authority document", "Authority interview", "Authority notice"];

function row(rows: LibraryRow[], key: string) {
  return rows.find((r) => r.key === key);
}

function asField(r: LibraryRow | undefined, key: ContactField["key"], needed?: boolean): ContactField[] {
  return r ? [{ key, label: r.prompt, guidance: r.guidance, needed }] : [];
}

export function AuthoritySection({ props }: { props: StageProps }) {
  const { ctx, editable, actor } = props;
  const rows = stageRows(ctx, "F13", "Authority");
  const first = authorityContact(ctx);
  const visits = ctx.contacts.filter((c) => c.type === "Authority visit").sort((a, b) => a.id - b.id);
  const others = ctx.contacts.filter((c) => OTHER_TYPES.includes(c.type ?? "")).sort((a, b) => a.id - b.id);
  const [dialog, setDialog] = useState<
    | { kind: "first"; contact?: ContactRow }
    | { kind: "visit"; contact?: ContactRow }
    | { kind: "other"; type: string; contact?: ContactRow }
    | undefined
  >(undefined);
  const [otherType, setOtherType] = useState(OTHER_TYPES[0]);
  const groups = groupBySection(rows);
  const partA = groups.find((g) => g.rows.some((r) => r.key === "F13-Q1"));
  const partB = groups.find((g) => g.rows.some((r) => answerKind(r) === "choice"));
  const partC = groups.find((g) => g.rows.some((r) => r.key === "F13-Q12"));

  const firstFields: ContactField[] = [
    ...asField(row(rows, "F13-Q1"), "Title", true),
    ...asField(row(rows, "F13-Q2"), "DoneAt", true),
    ...(row(rows, "F13-Q2") ? [{ key: "ContactMethod" as const }] : []),
    ...asField(row(rows, "F13-Q3"), "ContactSummary"),
    ...asField(row(rows, "F13-Q4"), "DoneBy"),
    ...asField(row(rows, "F13-Q5"), "InformedWho"),
    ...asField(row(rows, "F13-Q6"), "LegalAdvice"),
  ];
  const attendeeRows = ["F13-Q13", "F13-Q14", "F13-Q15"].map((k) => row(rows, k)).filter((r): r is LibraryRow => !!r);
  const visitFields: ContactField[] = [
    { key: "Title", needed: true },
    ...asField(row(rows, "F13-Q12"), "DoneAt", true),
    ...(attendeeRows.length
      ? [
          {
            key: "Attendees" as const,
            label: (
              <span className="block">
                {attendeeRows.map((r) => (
                  <span key={r.key} className="block whitespace-pre-line">
                    {r.prompt}
                  </span>
                ))}
              </span>
            ),
          },
        ]
      : []),
    ...asField(row(rows, "F13-Q16"), "ContactSummary"),
    ...asField(row(rows, "F13-Q17"), "ItemsTaken"),
    ...asField(row(rows, "F13-Q18"), "AdviceGiven"),
  ];
  const otherFields = (type: string): ContactField[] => [
    { key: "Title", needed: true },
    { key: "DoneAt" },
    { key: "ContactSummary" },
    ...(type === "Authority interview" ? [{ key: "UnderCaution" as const }] : []),
    ...(type === "Authority notice" ? [{ key: "ComplianceDate" as const }] : []),
    { key: "ContactRef" },
    { key: "NextStep" },
    { key: "FileLink" },
  ];

  const valueFor = (contact: ContactRow, key: string) => {
    switch (key) {
      case "F13-Q1":
        return contact.title;
      case "F13-Q2":
        return [contact.doneAt ? formatDateTime(contact.doneAt) : undefined, contact.method].filter(Boolean).join(", ");
      case "F13-Q3":
        return contact.summary;
      case "F13-Q4":
        return contact.doneBy;
      case "F13-Q5":
        return contact.informedWho;
      case "F13-Q6":
        return contact.legalAdvice;
      case "F13-Q12":
        return contact.doneAt ? formatDateTime(contact.doneAt) : undefined;
      case "F13-Q13":
      case "F13-Q14":
      case "F13-Q15":
        return contact.attendees;
      case "F13-Q16":
        return contact.summary;
      case "F13-Q17":
        return contact.itemsTaken;
      case "F13-Q18":
        return contact.adviceGiven;
      default:
        return undefined;
    }
  };

  return (
    <div>
      {partA && (
        <>
          <SubHeading source="F13">{partA.section}</SubHeading>
          {first ? (
            <>
              {partA.rows.map((r) => (
                <KeptQuestion key={r.key} row={r} value={valueFor(first, r.key) ?? <NotSet />} />
              ))}
              {editable && (
                <Button type="button" variant="outline" className="mt-3 rounded-[10px] font-semibold" onClick={() => setDialog({ kind: "first", contact: first })}>
                  Edit the first contact
                </Button>
              )}
            </>
          ) : (
            <>
              {partA.rows.map((r) => (
                <div key={r.key} className="border-b border-line py-3">
                  <Wording row={r} />
                </div>
              ))}
              {editable && (
                <Button type="button" className="mt-4 h-11 rounded-[10px] px-5 font-semibold" onClick={() => setDialog({ kind: "first" })}>
                  Log the first contact
                </Button>
              )}
            </>
          )}
        </>
      )}

      {partB && (
        <>
          <SubHeading source="F13">{partB.section}</SubHeading>
          {first ? (
            partB.rows.map((r) => <ChoiceQuestion key={r.key} row={r} props={props} parentRef={contactRef(first)} />)
          ) : (
            <p className="text-quiet">Log the first contact before answering these.</p>
          )}
        </>
      )}

      {partC && (
        <>
          <SubHeading source="F13">{partC.section}</SubHeading>
          {visits.length === 0 && <p className="text-quiet">No visit recorded.</p>}
          {visits.map((visit) => (
            <div key={visit.id} className="mb-4 rounded-[14px] border border-line p-4">
              <p className="mb-1 font-semibold">{visit.title}</p>
              {partC.rows.map((r) => (
                <KeptQuestion key={r.key} row={r} value={valueFor(visit, r.key) ?? <NotSet />} />
              ))}
              {editable && (
                <Button type="button" size="sm" variant="outline" className="mt-3 rounded-[10px] font-semibold" onClick={() => setDialog({ kind: "visit", contact: visit })}>
                  Edit this visit
                </Button>
              )}
            </div>
          ))}
          {editable && (
            <Button type="button" variant="outline" className="rounded-[10px] font-semibold" onClick={() => setDialog({ kind: "visit" })}>
              <PlusIcon aria-hidden="true" /> Add a visit record
            </Button>
          )}
        </>
      )}

      <SubHeading source="F13 Parts D to F">Documents, interviews and notices</SubHeading>
      {others.length === 0 ? (
        <p className="text-quiet">None recorded.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {others.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold">
                  {c.type}: {c.title}
                </p>
                <p className="text-sm text-quiet">
                  {[c.doneAt ? formatDateTime(c.doneAt) : undefined, c.underCaution, c.ref].filter(Boolean).join(" · ")}
                </p>
                {c.summary && <p className="mt-1 whitespace-pre-line">{c.summary}</p>}
              </div>
              {editable && (
                <Button type="button" size="sm" variant="outline" className="rounded-[10px] font-semibold" onClick={() => setDialog({ kind: "other", type: c.type ?? OTHER_TYPES[0], contact: c })}>
                  Edit
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="authority-other-type" className="mb-1.5 block text-sm font-semibold">
              Kind of record
            </label>
            <NativeSelect id="authority-other-type" value={otherType} onChange={(e) => setOtherType(e.target.value)} className="h-10 text-base">
              {OTHER_TYPES.map((t) => (
                <NativeSelectOption key={t} value={t}>
                  {t}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <Button type="button" variant="outline" className="rounded-[10px] font-semibold" onClick={() => setDialog({ kind: "other", type: otherType })}>
            <PlusIcon aria-hidden="true" /> Add
          </Button>
        </div>
      )}

      {dialog?.kind === "first" && (
        <ContactDialog
          props={props}
          title={dialog.contact ? "Edit the first contact" : "Log the first contact"}
          submitLabel="Save"
          contact={dialog.contact}
          fixed={{ ContactType: { Value: "Enforcing authority" }, IsRequired: { Value: "Yes" } }}
          defaults={{ DoneAt: { day: londonDayKey(new Date()), time: londonTime(new Date()) }, DoneBy: `${actor.name}, ${actor.signerRole}` }}
          fields={firstFields}
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog?.kind === "visit" && (
        <ContactDialog
          props={props}
          title={dialog.contact ? "Edit the visit record" : "Add a visit record"}
          submitLabel="Save"
          contact={dialog.contact}
          fixed={{ ContactType: { Value: "Authority visit" }, IsRequired: { Value: "Yes" } }}
          fields={visitFields}
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog?.kind === "other" && (
        <ContactDialog
          props={props}
          title={dialog.contact ? `Edit: ${dialog.type}` : `Add: ${dialog.type}`}
          submitLabel="Save"
          contact={dialog.contact}
          fixed={{ ContactType: { Value: dialog.type }, IsRequired: { Value: "Yes" } }}
          fields={otherFields(dialog.type)}
          onClose={() => setDialog(undefined)}
        />
      )}
    </div>
  );
}
