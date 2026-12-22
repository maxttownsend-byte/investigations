import { useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Loader2Icon, LockIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tone } from "@/components/brand";
import { RecordField } from "@/components/record-field";
import { SubHeading, Wording, type StageProps } from "@/components/event/shared";
import { useConfirm } from "@/hooks/use-confirm";
import { canSeeStatements } from "@/lib/queries";
import { formatDateTime } from "@/lib/dates";
import { dateTimeToInstant, nowValue, type DateTimeValue } from "@/lib/datetime-value";
import type { PersonRow, StatementRow } from "@/lib/model";
import { createPersonRow, createStatement, removePerson, removeStatement, updatePersonRow, updateStatement } from "@/lib/mutations";
import {
  AREA_COLUMNS,
  DECLINED,
  emptyValue,
  isBlank,
  payloadFrom,
  PERSON_COLUMNS,
  personColumnShown,
  SIGNED,
  STATEMENT_COLUMNS,
  STATEMENT_SPEC,
  statementColumnShown,
  statementNeeded,
  TEAM_GROUP,
  valuesFrom,
  type ColumnSpec,
  type FormValue,
  type FormValues,
} from "@/lib/records";
import { appliesAtLevel, byRef, mainStatement, personRemovalBlock, statementComplete } from "@/lib/rules";

function focusField(id: string) {
  requestAnimationFrame(() => {
    const el = document.getElementById(id) ?? document.getElementById(`${id}-label`);
    el?.scrollIntoView({ block: "center" });
    el?.focus?.();
  });
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "?"
  );
}

const GROUP_ORDER = (p: PersonRow) => (p.interviewNeeded === "Yes" ? 0 : p.group === TEAM_GROUP ? 2 : 1);

function sortPeople(people: PersonRow[]): PersonRow[] {
  return [...people].sort(
    (a, b) =>
      GROUP_ORDER(a) - GROUP_ORDER(b) ||
      (a.interviewPriority ?? 999) - (b.interviewPriority ?? 999) ||
      a.name.localeCompare(b.name),
  );
}

function statementState(row: StatementRow): { text: string; tone: "info" | "soon" | "quiet" } {
  if (statementComplete(row)) {
    return { text: `${row.ref} ${row.signedStatus === SIGNED ? "signed" : "declined to sign"}`, tone: "info" };
  }
  if (row.status === "Planned") {
    return { text: `${row.ref} planned${row.interviewAt ? ` ${formatDateTime(row.interviewAt)}` : ""}`, tone: "soon" };
  }
  if (row.status === "Held") return { text: `${row.ref} held, not finished`, tone: "soon" };
  if (row.status) return { text: `${row.ref} ${row.status.toLowerCase()}`, tone: "soon" };
  return { text: `${row.ref} not finished`, tone: "soon" };
}

// ---------------------------------------------------------------- the section

export function PeopleSection({ props }: { props: StageProps }) {
  const { ctx, access, editable } = props;
  const statements = ctx.statements;
  const canSee = statements !== null && canSeeStatements(access, ctx.incident);
  const [personOpen, setPersonOpen] = useState<{ person?: PersonRow } | undefined>(undefined);
  const [statementOpen, setStatementOpen] = useState<{ person?: PersonRow; row?: StatementRow } | undefined>(undefined);
  const people = sortPeople(ctx.people);
  const register = canSee ? [...statements].sort(byRef) : [];

  return (
    <div>
      {editable && (
        <Button type="button" variant="outline" onClick={() => setPersonOpen({})} className="mb-4 h-11 rounded-[10px] text-base font-semibold">
          <PlusIcon aria-hidden="true" /> Add a person
        </Button>
      )}
      {people.length === 0 ? (
        <p className="text-quiet">No one has been added to this event yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {people.map((person) => (
            <li key={person.id}>
              <PersonCard
                person={person}
                statement={canSee ? mainStatement(statements, person) : undefined}
                canSee={canSee}
                editable={editable}
                onEdit={() => setPersonOpen({ person })}
                onStatement={(row) => setStatementOpen({ person, row })}
              />
            </li>
          ))}
        </ul>
      )}

      <SubHeading source="F5 Part A, worked out from INV_People and INV_Statements">Statements</SubHeading>
      {!canSee ? (
        <p className="flex items-start gap-2 rounded-[12px] bg-soft px-4 py-3 text-ink">
          <LockIcon className="mt-0.5 size-5 shrink-0 text-quiet" aria-hidden="true" />
          Statements are only open to the HSE Lead and the lead investigator.
        </p>
      ) : register.length === 0 ? (
        <p className="text-quiet">No interview has been planned yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Ref</TableHead>
                <TableHead scope="col">Person</TableHead>
                <TableHead scope="col">Interviewed</TableHead>
                <TableHead scope="col">Read back</TableHead>
                <TableHead scope="col">Signature</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {register.map((row) => {
                const person = ctx.people.find((p) => p.id === row.personId);
                return (
                  <TableRow key={row.id}>
                    <TableHead scope="row" className="font-normal">
                      <button
                        type="button"
                        onClick={() => setStatementOpen({ person, row })}
                        className="font-semibold text-link underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {row.ref}
                      </button>
                    </TableHead>
                    <TableCell className="whitespace-normal">{row.personName ?? person?.name ?? ""}</TableCell>
                    <TableCell>{row.interviewAt ? formatDateTime(row.interviewAt) : ""}</TableCell>
                    <TableCell>{row.readBack ?? "Not yet"}</TableCell>
                    <TableCell>
                      <Tone tone={row.signedStatus === SIGNED ? "info" : row.signedStatus === DECLINED ? "quiet" : "soon"}>
                        {row.signedStatus ?? "Not yet signed"}
                      </Tone>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {personOpen && <PersonDialog props={props} person={personOpen.person} onClose={() => setPersonOpen(undefined)} />}
      {statementOpen && canSee && (
        <StatementDialog
          key={statementOpen.row?.id ?? `new-${statementOpen.person?.id}`}
          props={props}
          person={statementOpen.person}
          row={statementOpen.row}
          onClose={() => setStatementOpen(undefined)}
        />
      )}
    </div>
  );
}

function PersonCard({
  person,
  statement,
  canSee,
  editable,
  onEdit,
  onStatement,
}: {
  person: PersonRow;
  statement?: StatementRow;
  canSee: boolean;
  editable: boolean;
  onEdit: () => void;
  onStatement: (row?: StatementRow) => void;
}) {
  let chip: ReactNode;
  if (person.interviewNeeded === "No") chip = <Tone tone="quiet">No statement needed</Tone>;
  else if (person.interviewNeeded !== "Yes") chip = <Tone tone="quiet">Statement needed? Not decided</Tone>;
  else if (!canSee) chip = <Tone tone="soon">Statement needed</Tone>;
  else if (!statement) {
    chip = editable ? (
      <Button type="button" size="sm" variant="outline" onClick={() => onStatement(undefined)} className="rounded-[10px] font-semibold">
        <PlusIcon aria-hidden="true" /> Plan the interview
        <span className="sr-only"> with {person.name}</span>
      </Button>
    ) : (
      <Tone tone="soon">Statement needed</Tone>
    );
  } else {
    const state = statementState(statement);
    chip = (
      <button
        type="button"
        onClick={() => onStatement(statement)}
        className="rounded-md outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <Tone tone={state.tone} className="underline-offset-4 hover:underline">
          {state.text}
        </Tone>
        <span className="sr-only">, open the statement</span>
      </button>
    );
  }
  return (
    <article className="flex h-full flex-col gap-3 rounded-[18px] border border-line bg-white p-4" aria-label={person.name}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="font-heading grid size-12 shrink-0 place-items-center rounded-full bg-risk-low text-[18px] text-band">
          {initials(person.name)}
        </span>
        <div className="min-w-0">
          {editable ? (
            <button
              type="button"
              onClick={onEdit}
              className="text-left font-semibold text-ink underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {person.name}
              <span className="sr-only">, edit their details</span>
            </button>
          ) : (
            <p className="font-semibold text-ink">{person.name}</p>
          )}
          <p className="text-quiet">{[person.group, person.organisation].filter(Boolean).join(", ")}</p>
        </div>
      </div>
      <div className="mt-auto">{chip}</div>
    </article>
  );
}

// ---------------------------------------------------------------- a person

export function PersonDialog({
  props,
  person,
  preset,
  onClose,
}: {
  props: StageProps;
  person?: PersonRow;
  preset?: FormValues;
  onClose: () => void;
}) {
  const { ctx, save, actor, editable } = props;
  const uid = useId();
  const initial = useMemo(() => (person ? valuesFrom(PERSON_COLUMNS, person.raw) : undefined), [person]);
  const [values, setValues] = useState<FormValues>(
    () => initial ?? { ...Object.fromEntries(PERSON_COLUMNS.map((c) => [c.key, emptyValue(c)])), ...(preset ?? {}) },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const group = (values.PersonGroup as string) ?? "";
  const specs = PERSON_COLUMNS.filter((c) => personColumnShown(c, ctx.level, group));
  const confirmedBy = typeof person?.raw.IndependentBy === "string" ? person.raw.IndependentBy : undefined;
  const confirm = useConfirm();
  const [removeBlock, setRemoveBlock] = useState<string | undefined>(undefined);

  // Only someone added by mistake, with nothing recorded against them, comes off the event.
  async function remove() {
    if (!person || busy || !editable) return;
    const block = personRemovalBlock(ctx, person);
    setRemoveBlock(block ? `${person.name} can't be removed: ${block}` : undefined);
    if (block) return;
    const sure = await confirm({
      title: `Remove ${person.name} from ${ctx.incident.ref}?`,
      description: "Their row is deleted from INV_People and goes to the Quality site's recycle bin. Use this only for someone added by mistake.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!sure) return;
    setBusy(true);
    const ok = await save(`Removed ${person.name}`, () => removePerson(ctx, person), ["people"]);
    setBusy(false);
    if (ok) onClose();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !editable) return;
    const { payload, problems } = payloadFrom(specs, values, initial, (c) => !!c.needed);
    setErrors(problems);
    const first = Object.keys(problems)[0];
    if (first) {
      focusField(`${uid}-${first}`);
      return;
    }
    // Who confirmed independence is the signed-in person.
    if ("Independent" in payload) payload.IndependentBy = `${actor.name}, ${actor.signerRole}`;
    if (person && Object.keys(payload).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    const name = String(values.Title ?? "").trim();
    const ok = await save(
      person ? `Saved ${name}` : `Added ${name}`,
      () => (person ? updatePersonRow(person, payload) : createPersonRow(ctx.incident, payload)),
      ["people"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-[18px] shadow-xl sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">{person ? person.name : "Add a person"}</DialogTitle>
            <DialogDescription className="text-quiet">Everyone connected to the event. Saved to INV_People.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            {specs.map((spec) => (
              <RecordField
                key={spec.key}
                spec={spec}
                id={`${uid}-${spec.key}`}
                value={values[spec.key]}
                onChange={(v) => setValues((prev) => ({ ...prev, [spec.key]: v }))}
                error={errors[spec.key]}
                needed={spec.needed}
                disabled={!editable || busy}
                className={spec.type === "note" || spec.key === "PersonGroup" ? "sm:col-span-2" : undefined}
              />
            ))}
            {group === TEAM_GROUP && confirmedBy && (
              <div>
                <p className="mb-1.5 font-semibold text-ink">Independence confirmed by</p>
                <p className="text-ink">{confirmedBy}</p>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <Button type="submit" disabled={busy || !editable} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Save
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              Cancel
            </Button>
            {person && editable && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void remove()}
                aria-describedby={removeBlock ? `${uid}-remove-block` : undefined}
                className="h-11 rounded-[10px] border-late px-5 text-base font-semibold text-late hover:bg-late-bg hover:text-late sm:ml-auto"
              >
                Remove from this event
              </Button>
            )}
          </div>
          {removeBlock && (
            <p id={`${uid}-remove-block`} role="alert" className="rounded-[10px] bg-late-bg px-3 py-2 text-sm font-semibold text-late">
              {removeBlock}
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- a statement

const PLAN_KEYS = new Set([
  "PersonName",
  "WhyInterviewed",
  "ArrangedThrough",
  "FitAndAdjustments",
  "Companion",
  "InterviewAt",
  "InterviewPlace",
  "Interviewer",
  "NoteTaker",
  "SupportOffered",
  "ItemsToShow",
  "SpecificQuestions",
  "HandleWithCare",
  "InterviewStatus",
]);
const CONDUCT_KEYS = new Set(["EndedAt", "Uninterrupted", "IssuesArising", "FollowUp"]);
const tabOf = (key: string) => (PLAN_KEYS.has(key) ? "plan" : CONDUCT_KEYS.has(key) ? "conduct" : "statement");

/** F6 sections that have no INV_Library rows take the Form map's names. */
const PART_D = "Part D Free account";
const PART_F = "Part F Plans, sketches and photographs";
const PART_H = "Part H Declaration";

function personLine(person: PersonRow | undefined): string {
  if (!person) return "";
  return [person.name, person.role, person.organisation].filter(Boolean).join(", ");
}

function shownValue(spec: ColumnSpec, value: FormValue | undefined): string {
  if (spec.type === "datetime") {
    const instant = value && typeof value !== "string" ? dateTimeToInstant(value as DateTimeValue) : undefined;
    return instant ? formatDateTime(instant) : "Not recorded yet";
  }
  const text = typeof value === "string" ? value.trim() : "";
  return text || "Not recorded yet";
}

export function StatementDialog({
  props,
  person,
  row,
  onClose,
}: {
  props: StageProps;
  person?: PersonRow;
  row?: StatementRow;
  onClose: () => void;
}) {
  const { ctx, save, editable, actor } = props;
  const confirm = useConfirm();
  const uid = useId();
  const level = ctx.level;
  const initial = useMemo(() => (row ? valuesFrom(STATEMENT_COLUMNS, row.raw) : undefined), [row]);
  const [values, setValues] = useState<FormValues>(() => {
    if (initial) return initial;
    const blank = Object.fromEntries(STATEMENT_COLUMNS.map((c) => [c.key, emptyValue(c)]));
    // The interviewer is the signed-in person unless changed: nobody types their own name.
    return { ...blank, PersonName: personLine(person), InterviewStatus: "Planned", SignedStatus: "Not yet signed", Interviewer: actor.name };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("plan");
  const status = (values.InterviewStatus as string) ?? "";
  const signed = (values.SignedStatus as string) ?? "";

  const spec = (key: string) => STATEMENT_SPEC.get(key)!;
  const visible = (key: string) => statementColumnShown(spec(key), level, signed);
  const needed = (s: ColumnSpec) => statementNeeded(s, status) || (s.key === "DeclinedReason" && signed === DECLINED);
  const set = (key: string, value: FormValue) =>
    setValues((prev) => {
      const next = { ...prev, [key]: value };
      // Choosing Signed times the signature now, so it isn't typed as well.
      if (key === "SignedStatus" && value === SIGNED && isBlank(next.SignedAt)) next.SignedAt = nowValue();
      return next;
    });
  const libRow = (key: string) => {
    const r = ctx.lib.byKey.get(key);
    return r && appliesAtLevel(r, level) ? r : undefined;
  };
  const sectionOf = (key: string, fallback: string) => ctx.lib.byKey.get(key)?.section ?? fallback;

  // Plain functions, not components, so a box keeps its focus while typing.
  function field(key: string, opts: { labelledBy?: string; rows?: number; wide?: boolean; hint?: ReactNode } = {}) {
    if (!visible(key)) return null;
    const s = spec(key);
    return (
      <RecordField
        key={key}
        spec={s}
        id={`${uid}-${key}`}
        value={values[key]}
        onChange={(v) => set(key, v)}
        error={errors[key]}
        needed={needed(s)}
        disabled={!editable || busy}
        labelledBy={opts.labelledBy}
        rows={opts.rows}
        hint={opts.hint}
        className={opts.wide || s.type === "note" ? "sm:col-span-2" : undefined}
      />
    );
  }

  function kept(key: string) {
    if (!visible(key)) return null;
    const s = spec(key);
    return (
      <p key={key} className="text-sm">
        <span className="text-quiet">{s.label}: </span>
        <span className="whitespace-pre-line text-ink">{shownValue(s, values[key])}</span>
      </p>
    );
  }

  /** An INV_Library row, its wording exactly as stored, then its columns. */
  function libItem(key: string, inputs: string[] = [], keptKeys: string[] = [], extra?: ReactNode) {
    const r = libRow(key);
    if (!r) return null;
    const ins = inputs.filter(visible);
    const ks = keptKeys.filter(visible);
    if (ins.length === 0 && ks.length === 0 && !extra) return null;
    const wid = `${uid}-w-${key}`;
    const single = ins.length === 1 && ks.length === 0;
    return (
      <div key={key} className="border-b border-line py-4">
        <Wording row={r} id={wid} />
        {(ks.length > 0 || extra) && (
          <div className="mt-2 space-y-0.5">
            {ks.map(kept)}
            {extra}
          </div>
        )}
        {ins.length > 0 && (
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {ins.map((k) => field(k, single ? { labelledBy: wid, wide: true } : {}))}
          </div>
        )}
      </div>
    );
  }

  function partHeading(text: string) {
    return <h3 className="font-heading mt-6 mb-1 text-[20px] leading-tight text-ink first:mt-0">{text}</h3>;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !editable) return;
    const specs = STATEMENT_COLUMNS.filter((s) => visible(s.key));
    const { payload, problems } = payloadFrom(specs, values, initial, needed);
    const items = typeof values.ItemsToShow === "string" ? values.ItemsToShow : "";
    const other = [...items.matchAll(/\bS-\d{1,3}\b/gi)].map((m) => m[0].toUpperCase()).find((ref) => ref !== row?.ref);
    if (other && visible("ItemsToShow")) problems.ItemsToShow = `Never show another statement. Take ${other} out of this list.`;
    const link = typeof values.SignedCopyLink === "string" ? values.SignedCopyLink.trim() : "";
    if (link && !problems.SignedCopyLink && !/^https:\/\/contoso\.sharepoint\.com\//i.test(link)) {
      problems.SignedCopyLink = "Paste a link to the signed copy in INV_StatementFiles on the Quality site.";
    }
    setErrors(problems);
    const first = STATEMENT_COLUMNS.map((s) => s.key).find((k) => problems[k]);
    if (first) {
      setTab(tabOf(first));
      focusField(`${uid}-${first}`);
      return;
    }
    if (row && Object.keys(payload).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    const ok = await save(
      row ? `Saved ${row.ref}` : "Saved the interview plan",
      () => {
        if (row) return updateStatement(row, payload);
        if (!person) throw new Error("Couldn't save: the person for this statement is missing.");
        return createStatement(ctx.incident, person, payload);
      },
      ["statements"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  async function remove() {
    if (!row) return;
    const yes = await confirm({
      title: `Remove ${row.ref}?`,
      description: "This planned interview comes out of the register. Nothing was recorded from it.",
      confirmLabel: "Remove it",
      destructive: true,
    });
    if (!yes) return;
    setBusy(true);
    const ok = await save(`Removed ${row.ref}`, () => removeStatement(row), ["statements"]);
    setBusy(false);
    if (ok) onClose();
  }

  const freeBlank = isBlank(initial?.FreeAccount);
  const areaRows = AREA_COLUMNS.map((col, i) => ({ col, row: libRow(`F05-Q${i + 1}`) }));
  const told = ["ToldPurpose", "ToldUse", "ToldDisclosure", "ToldCompanion", "FitAndWilling"];
  const contact = person?.contactDetails;
  // B20 to B22 share EndedAt; below Level 2 only B20's start time shows.
  const conductRows = (visible("EndedAt") ? ["F05-B20", "F05-B21", "F05-B22"] : ["F05-B20"]).map(libRow).filter((r) => !!r);
  const savedStamp = row?.savedAt
    ? `Saved by ${row.savedBy ?? "an unknown account"} on ${formatDateTime(row.savedAt)}`
    : "Stamped with the signed-in account when the statement is saved";

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-[18px] p-0 shadow-xl sm:max-w-3xl">
        <form onSubmit={submit} noValidate>
          <div className="px-6 pt-6">
            <DialogHeader className="text-left">
              <DialogTitle className="font-heading text-[26px]">{row ? `Statement ${row.ref}` : "Plan an interview"}</DialogTitle>
              <DialogDescription className="text-quiet">
                {row ? (row.personName ?? personLine(person)) : `${personLine(person)}. The reference S-01, S-02 … is given when it is first saved.`}
              </DialogDescription>
            </DialogHeader>
          </div>
          <Tabs value={tab} onValueChange={setTab} className="px-6 pt-4 pb-6">
            <TabsList className="h-auto w-full flex-wrap justify-start">
              <TabsTrigger value="plan" className="min-h-10 px-4 text-base">
                Plan (F5)
              </TabsTrigger>
              <TabsTrigger value="statement" className="min-h-10 px-4 text-base">
                Statement (F6)
              </TabsTrigger>
              <TabsTrigger value="conduct" className="min-h-10 px-4 text-base">
                Conduct record (F5)
              </TabsTrigger>
            </TabsList>

            <TabsContent value="plan" className="mt-2">
              {partHeading(sectionOf("F05-B1", "Part B Individual interview plan (one per person)"))}
              {libItem("F05-B1", ["PersonName"])}
              {libItem("F05-B2", ["WhyInterviewed"])}
              {libItem("F05-B3", ["ArrangedThrough"])}
              {libItem("F05-B4", ["FitAndAdjustments"])}
              {libItem("F05-B5", ["Companion"])}
              {libItem("F05-B6", ["InterviewAt", "InterviewPlace"])}
              {libItem("F05-B7", ["Interviewer", "NoteTaker"])}
              {libItem("F05-B8", ["SupportOffered"])}
              {libItem("F05-B9", ["ItemsToShow"])}
              {(visible("SpecificQuestions") || visible("HandleWithCare")) && (
                <div className="grid gap-4 border-b border-line py-4 sm:grid-cols-2">
                  {field("SpecificQuestions")}
                  {field("HandleWithCare")}
                </div>
              )}
              {areaRows.some((a) => a.row) && (
                <div className="border-b border-line py-4">
                  <p className="text-sm text-quiet">Worked out: {areaRows.find((a) => a.row)?.row?.autoRule ?? ""}</p>
                  <ul className="mt-1">
                    {areaRows.map(({ col, row: r }) => {
                      if (!r) return null;
                      const done = !isBlank(values[col]);
                      return (
                        <li key={r.key} className="flex items-start justify-between gap-4 border-t border-line py-2.5 first:border-t-0">
                          <Wording row={r} />
                          <Tone tone={done ? "info" : "quiet"} className="self-start">
                            {done ? "Done" : "Not yet"}
                          </Tone>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              <div className="py-4">{field("InterviewStatus", { wide: true })}</div>
            </TabsContent>

            <TabsContent value="statement" className="mt-2">
              {partHeading(sectionOf("F06-Q1", "Part A Person"))}
              {libItem("F06-Q1", [], [], <p className="text-sm text-ink">{row?.ref ?? "Given when it is first saved"}</p>)}
              {libItem("F06-Q2", [], ["PersonName"])}
              {libItem(
                "F06-Q3",
                [],
                [],
                <p className="text-sm">
                  <span className="text-quiet">Contact details (kept in INV_People): </span>
                  <span className="text-ink">{contact ?? "Not recorded yet"}</span>
                </p>,
              )}
              {libItem("F06-Q4", [], ["WhyInterviewed"])}
              {libItem("F06-Q5", [], ["InterviewAt", "InterviewPlace"])}
              {libItem("F06-Q6", [], ["Interviewer", "NoteTaker", "EndedAt"])}
              {libItem("F06-Q7", [], ["Companion"])}

              {partHeading(sectionOf("F06-E1", "Part B Explanation given before the interview"))}
              {told.map((key, i) => libItem(`F06-E${i + 1}`, [key]))}

              {partHeading(sectionOf("F06-Q13", "Part C Background to the task"))}
              {libItem("F06-Q13", ["TimeInRole"])}
              {libItem("F06-Q14", ["TrainingHeld"])}
              {libItem("F06-Q15", ["SiteExperience"])}
              {libItem("F06-Q16", ["HoursWorked"])}

              {partHeading(PART_D)}
              <div className="py-4">{field("FreeAccount", { rows: 10, wide: true })}</div>

              {partHeading(sectionOf("F06-Q17", "Part E Questions to cover the remaining areas"))}
              {AREA_COLUMNS.map((col, i) => libItem(`F06-Q${17 + i}`, [col]))}

              {partHeading(PART_F)}
              <div className="py-4">{field("SketchRefs", { wide: true })}</div>

              {partHeading(sectionOf("F06-Q27", "Part G Summary, prevention and close"))}
              {libItem("F06-Q27", ["ReadBack"])}
              {libItem("F06-Q28", ["PreventionView"])}
              {libItem("F06-Q29", ["AnythingElse"])}
              {libItem("F06-Q30", [], ["SupportOffered"])}

              {partHeading(PART_H)}
              <div className="grid gap-4 py-4 sm:grid-cols-2">
                {field("SignedStatus", { wide: true })}
                {field("SignedAt")}
                {field("DeclinedReason")}
                {field("SignedCopyLink", {
                  wide: true,
                  hint: (
                    <>
                      Put the signed copy in the{" "}
                      <a
                        href="https://contoso.sharepoint.com/sites/Quality/INV_StatementFiles"
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-link underline underline-offset-4"
                      >
                        INV_StatementFiles library
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                      , then paste its link here.
                    </>
                  ),
                })}
              </div>
              <div className="border-t border-line py-4">{field("InterviewerNote", { wide: true })}</div>
            </TabsContent>

            <TabsContent value="conduct" className="mt-2">
              {partHeading(sectionOf("F05-B20", "Part C Interview conduct record"))}
              {conductRows.length > 0 && (
                <div className="border-b border-line py-4">
                  {conductRows.map((r) => (
                    <div key={r.key} className="mb-2">
                      <Wording row={r} />
                    </div>
                  ))}
                  <div className="mt-2 space-y-0.5">{kept("InterviewAt")}</div>
                  <div className="mt-3 grid gap-4">{field("EndedAt", { wide: true })}</div>
                </div>
              )}
              {libItem("F05-B23", [], ["ToldPurpose", "ToldUse", "ToldDisclosure", "ToldCompanion"])}
              {libItem("F05-B24", ["Uninterrupted"])}
              {libItem("F05-B25", [], ["ReadBack", "SignedStatus", "DeclinedReason"])}
              {libItem("F05-B26", ["IssuesArising"])}
              {libItem("F05-B27", ["FollowUp"])}
              {libItem("F05-B28", [], ["Interviewer"], <p className="text-sm text-ink">{savedStamp}</p>)}
            </TabsContent>
          </Tabs>
          <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-line bg-white px-6 py-4">
            {editable ? (
              <>
                <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
                  {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
                  Save
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={onClose} className="h-11 rounded-[10px] px-5 text-base font-semibold">
                  Cancel
                </Button>
                {row && row.status === "Planned" && freeBlank && (
                  <Button type="button" variant="outline" disabled={busy} onClick={() => void remove()} className="ml-auto h-11 rounded-[10px] px-5 text-base font-semibold">
                    Remove
                  </Button>
                )}
              </>
            ) : (
              <Button type="button" variant="outline" onClick={onClose} className="h-11 rounded-[10px] px-5 text-base font-semibold">
                Close
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- F2 sections 2 and 3, shown in Stage 1

/** People in some groups, for F2's boundaries and team sections. Kept in INV_People. */
export function PeopleGroupList({
  props,
  heading,
  groups,
  addAs,
  empty,
}: {
  props: StageProps;
  heading: string;
  groups: readonly string[];
  addAs: string;
  empty: string;
}) {
  const { ctx, editable } = props;
  const [open, setOpen] = useState<{ person?: PersonRow } | undefined>(undefined);
  const people = ctx.people.filter((p) => groups.includes(p.group ?? "")).sort((a, b) => a.name.localeCompare(b.name));
  const team = groups.includes(TEAM_GROUP);
  return (
    <div>
      <SubHeading source="F2, kept in INV_People">{heading}</SubHeading>
      {people.length === 0 ? (
        <p className="text-quiet">{empty}</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {people.map((p) => {
            const independent = typeof p.raw.Independent === "object" && p.raw.Independent !== null ? (p.raw.Independent as { Value?: string }).Value : undefined;
            const by = typeof p.raw.IndependentBy === "string" ? p.raw.IndependentBy : undefined;
            const time = typeof p.raw.TimeAvailable === "string" ? p.raw.TimeAvailable : undefined;
            return (
              <li key={p.id} className="py-3">
                {editable ? (
                  <button
                    type="button"
                    onClick={() => setOpen({ person: p })}
                    className="font-semibold text-link underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {p.name}
                  </button>
                ) : (
                  <p className="font-semibold text-ink">{p.name}</p>
                )}
                <p className="text-quiet">{[p.role, p.organisation, team ? undefined : p.group].filter(Boolean).join(", ")}</p>
                {team && (
                  <p className="text-sm text-ink">
                    {[
                      independent ? `Independent of the event: ${independent}${by ? ` (confirmed by ${by})` : ""}` : "Independence not confirmed yet",
                      ctx.level >= 2 && time ? `Time available: ${time}` : undefined,
                    ]
                      .filter(Boolean)
                      .join(". ")}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editable && (
        <Button type="button" variant="outline" onClick={() => setOpen({})} className="mt-3 h-11 rounded-[10px] text-base font-semibold">
          <PlusIcon aria-hidden="true" /> Add a person
        </Button>
      )}
      {open && (
        <PersonDialog
          props={props}
          person={open.person}
          preset={open.person ? undefined : { PersonGroup: addAs }}
          onClose={() => setOpen(undefined)}
        />
      )}
    </div>
  );
}
