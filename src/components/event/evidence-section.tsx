import { useId, useMemo, useState, type FormEvent } from "react";
import { CameraIcon, Loader2Icon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tone } from "@/components/brand";
import { FieldError, FieldLabel } from "@/components/fields";
import { RecordField } from "@/components/record-field";
import { SubHeading, type StageProps } from "@/components/event/shared";
import { useConfirm } from "@/hooks/use-confirm";
import { cn } from "@/lib/utils";
import { formatDateTime, formatDay, todayKey } from "@/lib/dates";
import type { CustodyRow, EvidenceRow } from "@/lib/model";
import { createCustody, createEvidence, removeEvidence, updateCustody, updateEvidence } from "@/lib/mutations";
import {
  categoryCode,
  CUSTODY_COLUMNS,
  emptyValue,
  EVIDENCE_COLUMNS,
  evidenceColumnShown,
  isBlank,
  KIND_DATA,
  KIND_DOCUMENT,
  payloadFrom,
  STATUS_RELEASED,
  STATUS_HELD,
  STATUS_REQUESTED,
  STATUS_TO_GET,
  valuesFrom,
  type ColumnSpec,
  type FormValue,
  type FormValues,
} from "@/lib/records";
import { stageRows } from "@/lib/rules";
import { nowValue } from "@/lib/datetime-value";

/** Statuses of an item still being asked for: moving on from them to Held means it arrived. */
const STILL_WANTED: string[] = [STATUS_TO_GET, STATUS_REQUESTED];

/** Who holds an item now: whoever received it last, else whoever collected it. */
function holderOf(evidence: EvidenceRow[], custody: CustodyRow[], ref: string): string | undefined {
  const last = custody
    .filter((c) => c.ref === ref)
    .sort((a, b) => (a.handoverAt?.getTime() ?? 0) - (b.handoverAt?.getTime() ?? 0) || a.id - b.id)
    .pop();
  const received = last ? (typeof last.raw.ReceivedBy === "string" ? last.raw.ReceivedBy : last.to) : undefined;
  if (received?.trim()) return received.trim();
  const collected = evidence.find((e) => e.ref === ref)?.raw.CollectedBy;
  return typeof collected === "string" && collected.trim() ? collected.trim() : undefined;
}

const SPEC = new Map(EVIDENCE_COLUMNS.map((c) => [c.key, c]));

const BADGE: Record<string, string> = {
  PE: "bg-soon-bg text-soon",
  PS: "bg-risk-low text-band",
  PT: "bg-[#F6E3D6] text-[#6E3A1E]",
  PR: "bg-[#E6ECEF] text-ink",
};

function statusTone(status: string | undefined): "info" | "soon" | "quiet" {
  if (status === "To get" || status === "Requested") return "soon";
  if (status === "Released" || status === "Not available" || !status) return "quiet";
  return "info";
}

function focusField(id: string) {
  requestAnimationFrame(() => {
    const el = document.getElementById(id) ?? document.getElementById(`${id}-label`);
    el?.scrollIntoView({ block: "center" });
    el?.focus?.();
  });
}

const byId = (a: { id: number }, b: { id: number }) => a.id - b.id;

// ---------------------------------------------------------------- evidence log

export function EvidenceSection({ props, onAddPhotos }: { props: StageProps; onAddPhotos?: () => void }) {
  const { ctx, editable, save } = props;
  const [open, setOpen] = useState<{ row?: EvidenceRow; preset?: FormValues } | undefined>(undefined);
  const [adding, setAdding] = useState<string | undefined>(undefined);
  const rows = [...ctx.evidence].sort(byId);
  const prompts = stageRows(ctx, "F04", "Event", 2);
  const inLog = new Set(rows.map((r) => r.description?.trim()));
  const toAsk = prompts.filter((p) => !inLog.has(p.prompt.trim()));

  async function ask(key: string, prompt: string) {
    setAdding(key);
    await save(
      `Added ${prompt} to chase`,
      () =>
        createEvidence(ctx.incident, {
          Category: { Value: "PR Paper and data" },
          ItemKind: { Value: KIND_DOCUMENT },
          ItemDescription: prompt,
          EvidenceStatus: { Value: STATUS_TO_GET },
        }),
      ["evidence"],
    );
    setAdding(undefined);
  }

  return (
    <div>
      {editable && (
        <div className="mb-4 flex flex-wrap gap-3">
          {onAddPhotos && (
            <Button type="button" onClick={onAddPhotos} className="h-11 rounded-[10px] text-base font-semibold">
              <CameraIcon aria-hidden="true" /> Add photos
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => setOpen({})} className="h-11 rounded-[10px] text-base font-semibold">
            <PlusIcon aria-hidden="true" /> Add evidence
          </Button>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="text-quiet">Nothing is in the evidence log yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map((row) => (
            <li key={row.id}>
              <EvidenceCard row={row} onOpen={() => setOpen({ row })} />
            </li>
          ))}
        </ul>
      )}

      {prompts.length > 0 && (
        <>
          <SubHeading source="F4 Part D">Documents to ask for</SubHeading>
          {toAsk.length === 0 ? (
            <p className="text-quiet">Every document on the list is in the evidence log.</p>
          ) : (
            <>
              <p className="mb-3 text-quiet">Tap the ones that matter for this event. Each becomes a line to chase.</p>
              <ul className="flex flex-wrap gap-2">
                {toAsk.map((p) => (
                  <li key={p.key}>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!editable || adding !== undefined}
                      onClick={() => void ask(p.key, p.prompt)}
                      className="h-auto min-h-10 rounded-[10px] py-2 text-left font-semibold whitespace-normal"
                    >
                      {adding === p.key ? <Loader2Icon className="animate-spin" aria-hidden="true" /> : <PlusIcon aria-hidden="true" />}
                      <span className="whitespace-pre-line">{p.prompt}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {open && <EvidenceDialog props={props} row={open.row} preset={open.preset} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

function EvidenceCard({ row, onOpen }: { row: EvidenceRow; onOpen: () => void }) {
  const code = categoryCode(row.category) ?? row.ref.slice(0, 2);
  const number = row.ref.split("-")[1] ?? "";
  const when = row.collectedAt ?? row.receivedAt;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full w-full flex-col gap-3 rounded-[18px] border border-line bg-white p-4 text-left outline-none hover:border-control-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <span className="flex items-start gap-3">
        <span
          className={cn("grid size-12 shrink-0 place-items-center rounded-[10px] text-center leading-tight", BADGE[code] ?? BADGE.PR)}
          aria-hidden="true"
        >
          <span className="font-heading text-[17px]">{code}</span>
          <span className="-mt-2 text-xs font-semibold">{number}</span>
        </span>
        <span className="min-w-0">
          <span className="sr-only">{row.ref}: </span>
          <span className="line-clamp-3 block font-semibold whitespace-pre-line text-ink">{row.description ?? "No description yet"}</span>
          <span className="mt-1 block text-quiet">{[row.kind, row.storedWhere ?? row.foundWhere].filter(Boolean).join(". ")}</span>
        </span>
      </span>
      <span className="mt-auto flex flex-wrap gap-2">
        <Tone tone={statusTone(row.status)}>{row.status ?? "No status"}</Tone>
        {when && <Tone tone="quiet">{formatDateTime(when)}</Tone>}
      </span>
    </button>
  );
}

const GROUPS: { title?: string; keys: string[] }[] = [
  { keys: ["Category", "ItemKind", "EvidenceStatus", "ItemDescription"] },
  { title: "Where it came from", keys: ["FoundWhere", "CollectedBy", "CollectedAt", "OriginalOrCopy", "StoredWhere", "RelevantTo"] },
  { title: "Asking for it", keys: ["DateRange", "RequestedAt", "ConfirmedBy", "ReceivedAt"] },
  { title: "Photo", keys: ["DirectionFacing", "ScaleUsed"] },
  { title: "Test", keys: ["TestWanted", "TestBy", "TestReportRef"] },
  { title: "Release", keys: ["ReleaseReason", "ReleasedBy", "ReleasedAt"] },
  { title: "Notes and file", keys: ["EvidenceNotes", "FileLink"] },
];

export function EvidenceDialog({
  props,
  row,
  preset,
  onClose,
}: {
  props: StageProps;
  row?: EvidenceRow;
  preset?: FormValues;
  onClose: () => void;
}) {
  const { ctx, save, actor, editable } = props;
  const confirm = useConfirm();
  const uid = useId();
  const initial = useMemo(() => (row ? valuesFrom(EVIDENCE_COLUMNS, row.raw) : undefined), [row]);
  const [values, setValues] = useState<FormValues>(
    () =>
      initial ?? {
        ...Object.fromEntries(EVIDENCE_COLUMNS.map((c) => [c.key, emptyValue(c)])),
        // Logged by the signed-in person unless changed: nobody types their own name.
        CollectedBy: actor.name,
        ...(preset ?? {}),
      },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const kind = (values.ItemKind as string) ?? "";
  const status = (values.EvidenceStatus as string) ?? "";
  const shown = (spec: ColumnSpec) => evidenceColumnShown(spec, ctx.level, kind, status);
  // The reference depends on the category, so it can't change once given.
  const editableSpecs = EVIDENCE_COLUMNS.filter(
    (c) => shown(c) && c.key !== "ReleasedBy" && !(row && c.key === "Category"),
  );

  function set(key: string, value: FormValue) {
    setValues((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "EvidenceStatus" && value === STATUS_RELEASED && isBlank(next.ReleasedAt)) next.ReleasedAt = todayKey();
      // A status change is timed now, so the date isn't typed as well.
      if (key === "EvidenceStatus" && value === STATUS_REQUESTED && isBlank(next.RequestedAt)) next.RequestedAt = nowValue();
      if (key === "EvidenceStatus" && value === STATUS_HELD && STILL_WANTED.includes(String(prev.EvidenceStatus ?? "")) && isBlank(next.ReceivedAt)) {
        next.ReceivedAt = nowValue();
      }
      return next;
    });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !editable) return;
    const { payload, problems } = payloadFrom(editableSpecs, values, initial, (c) => !!c.needed);
    setErrors(problems);
    const first = Object.keys(problems)[0];
    if (first) {
      focusField(`${uid}-${first}`);
      return;
    }
    // Who authorised a release is the signed-in person, never typed.
    if (status === STATUS_RELEASED && !row?.releasedBy) payload.ReleasedBy = `${actor.name}, ${actor.signerRole}`;
    if (row && Object.keys(payload).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    const ok = await save(
      row ? `Saved ${row.ref}` : "Added the evidence",
      () => (row ? updateEvidence(row, payload) : createEvidence(ctx.incident, payload)),
      ["evidence"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  async function remove() {
    if (!row) return;
    const yes = await confirm({
      title: `Remove ${row.ref}?`,
      description: "It was never collected, so it comes out of the evidence log. Nothing else is changed.",
      confirmLabel: "Remove it",
      destructive: true,
    });
    if (!yes) return;
    setBusy(true);
    const ok = await save(`Removed ${row.ref}`, () => removeEvidence(row), ["evidence"]);
    setBusy(false);
    if (ok) onClose();
  }

  const releasedBy = row?.releasedBy ?? (status === STATUS_RELEASED ? `${actor.name}, ${actor.signerRole} (saved with the release)` : undefined);

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-[18px] p-0 shadow-xl sm:max-w-3xl">
        <form onSubmit={submit} noValidate>
          <div className="grid gap-5 p-6">
            <DialogHeader className="text-left">
              <DialogTitle className="font-heading text-[26px]">{row ? `Evidence ${row.ref}` : "Add evidence"}</DialogTitle>
              <DialogDescription className="text-quiet">
                {row
                  ? `${row.category ?? ""}${editable ? "" : ". Read only."}`
                  : "The reference is given from the category: PE, PS, PT or PR and the next number."}
              </DialogDescription>
            </DialogHeader>
            {GROUPS.map((group) => {
              const keys = group.keys.filter((k) => {
                const spec = SPEC.get(k)!;
                if (k === "ReleasedBy") return shown(spec) && !!releasedBy;
                if (k === "Category" && row) return false;
                return shown(spec);
              });
              if (keys.length === 0) return null;
              return (
                <fieldset key={group.title ?? "main"} className="grid gap-4 sm:grid-cols-2">
                  {group.title && <legend className="font-heading mb-1 text-[20px] text-ink sm:col-span-2">{group.title}</legend>}
                  {keys.map((key) => {
                    const spec = SPEC.get(key)!;
                    if (key === "ReleasedBy") {
                      return (
                        <div key={key}>
                          <p className="mb-1.5 font-semibold text-ink">{spec.label}</p>
                          <p className="text-ink">{releasedBy}</p>
                        </div>
                      );
                    }
                    return (
                      <RecordField
                        key={key}
                        spec={spec}
                        id={`${uid}-${key}`}
                        value={values[key]}
                        onChange={(v) => set(key, v)}
                        error={errors[key]}
                        needed={spec.needed}
                        disabled={!editable || busy}
                        className={spec.type === "note" || key === "ItemKind" || key === "FileLink" ? "sm:col-span-2" : undefined}
                        hint={key === "FileLink" ? "Paste the link to the file in the event's folder." : undefined}
                      />
                    );
                  })}
                </fieldset>
              );
            })}
          </div>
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
                {row?.status === STATUS_TO_GET && (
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

// ---------------------------------------------------------------- F3 Parts D and E, shown in Stage 1

export function ThirdPartyRequests({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const [open, setOpen] = useState<{ row?: EvidenceRow; preset?: FormValues } | undefined>(undefined);
  const rows = ctx.evidence.filter((e) => e.kind === KIND_DATA).sort(byId);
  return (
    <div>
      <SubHeading source="F3, kept in INV_Evidence">Part D Third-party preservation requests</SubHeading>
      {rows.length === 0 ? (
        <p className="text-quiet">No data held by others has been asked for.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => setOpen({ row })}
                  className="font-semibold text-link underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {row.ref}
                </button>
                <p className="whitespace-pre-line text-ink">{row.description ?? ""}</p>
                <p className="text-sm text-quiet">
                  {[
                    row.foundWhere,
                    row.dateRange,
                    row.requestedAt ? `Requested ${formatDateTime(row.requestedAt)}` : undefined,
                    row.confirmedBy ? `Confirmed kept ${row.confirmedBy}` : undefined,
                    row.receivedAt ? `Received ${formatDateTime(row.receivedAt)}` : undefined,
                  ]
                    .filter(Boolean)
                    .join(". ")}
                </p>
              </div>
              <Tone tone={statusTone(row.status)} className="self-start">
                {row.status ?? "No status"}
              </Tone>
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setOpen({ preset: { Category: "PR Paper and data", ItemKind: KIND_DATA, EvidenceStatus: STATUS_TO_GET } })
          }
          className="mt-3 h-11 rounded-[10px] text-base font-semibold"
        >
          <PlusIcon aria-hidden="true" /> Add a request
        </Button>
      )}
      {open && <EvidenceDialog props={props} row={open.row} preset={open.preset} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

export function ReleasedItems({ props }: { props: StageProps }) {
  const rows = props.ctx.evidence.filter((e) => e.status === STATUS_RELEASED).sort(byId);
  return (
    <div>
      <SubHeading source="F3, kept in INV_Evidence">Part E Release of preserved items</SubHeading>
      {rows.length === 0 ? (
        <p className="text-quiet">Nothing has been released. To release an item, open it in the evidence log in Stage 2 and set its status to Released.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((row) => (
            <li key={row.id} className="py-3">
              <p className="font-semibold text-ink">
                {row.ref} <span className="font-normal whitespace-pre-line">{row.description ?? ""}</span>
              </p>
              <p className="text-sm text-quiet">
                {[row.releasedAt ? `Released ${formatDay(row.releasedAt)}` : "Release date not recorded", row.releasedBy ? `by ${row.releasedBy}` : undefined]
                  .filter(Boolean)
                  .join(" ")}
              </p>
              {row.releaseReason && <p className="mt-1 whitespace-pre-line text-ink">{row.releaseReason}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- chain of custody

export function CustodySection({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const [open, setOpen] = useState<{ row?: CustodyRow } | undefined>(undefined);
  const rows = [...ctx.custody].sort((a, b) => (a.handoverAt?.getTime() ?? 0) - (b.handoverAt?.getTime() ?? 0) || a.id - b.id);
  return (
    <div>
      {editable && (
        <div className="mb-4">
          <Button
            type="button"
            variant="outline"
            disabled={ctx.evidence.length === 0}
            onClick={() => setOpen({})}
            className="h-11 rounded-[10px] text-base font-semibold"
          >
            <PlusIcon aria-hidden="true" /> Record a handover
          </Button>
          {ctx.evidence.length === 0 && <p className="mt-1 text-sm text-quiet">Add the item to the evidence log first.</p>}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="text-quiet">No item has changed hands.</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Item</TableHead>
                <TableHead scope="col">When</TableHead>
                <TableHead scope="col">From</TableHead>
                <TableHead scope="col">To</TableHead>
                <TableHead scope="col">Seal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableHead scope="row" className="font-normal">
                    <button
                      type="button"
                      onClick={() => setOpen({ row })}
                      className="font-semibold text-link underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {row.ref}
                    </button>
                  </TableHead>
                  <TableCell>{row.handoverAt ? formatDateTime(row.handoverAt) : ""}</TableCell>
                  <TableCell className="whitespace-normal">{row.from ?? ""}</TableCell>
                  <TableCell className="whitespace-normal">{row.to ?? ""}</TableCell>
                  <TableCell>{row.sealNo ?? ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {open && <CustodyDialog props={props} row={open.row} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

function CustodyDialog({ props, row, onClose }: { props: StageProps; row?: CustodyRow; onClose: () => void }) {
  const { ctx, save, editable, actor } = props;
  const uid = useId();
  const initial = useMemo(() => (row ? valuesFrom(CUSTODY_COLUMNS, row.raw) : undefined), [row]);
  // A new handover is timed now; the time can be changed.
  const [values, setValues] = useState<FormValues>(
    () => initial ?? { ...Object.fromEntries(CUSTODY_COLUMNS.map((c) => [c.key, emptyValue(c)])), HandoverAt: nowValue() },
  );
  const [item, setItem] = useState(row?.ref ?? "");

  /** The chain carries on: it is handed over by whoever holds it now, and received by the signed-in person unless that is them. */
  function chooseItem(ref: string) {
    setItem(ref);
    const holder = holderOf(ctx.evidence, ctx.custody, ref);
    setValues((prev) => {
      const next = { ...prev };
      if (holder && isBlank(prev.HandedOverBy)) next.HandedOverBy = holder;
      const me = holder && holder.toLowerCase().startsWith(actor.name.toLowerCase());
      if (!me && isBlank(prev.ReceivedBy)) next.ReceivedBy = actor.name;
      return next;
    });
  }
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const items = [...ctx.evidence].sort(byId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !editable) return;
    const { payload, problems } = payloadFrom(CUSTODY_COLUMNS, values, initial, (c) => !!c.needed);
    if (!row && !item) problems.item = "Choose the item.";
    setErrors(problems);
    const first = Object.keys(problems)[0];
    if (first) {
      focusField(`${uid}-${first}`);
      return;
    }
    if (row && Object.keys(payload).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    const ok = await save(
      row ? `Saved the handover of ${row.ref}` : `Recorded a handover of ${item}`,
      () => (row ? updateCustody(row, payload) : createCustody(ctx.incident, item, payload)),
      ["custody"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-[18px] shadow-xl sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">{row ? `Handover of ${row.ref}` : "Record a handover"}</DialogTitle>
            <DialogDescription className="text-quiet">One row each time an item changes hands. Saved to INV_Custody.</DialogDescription>
          </DialogHeader>
          {!row && (
            <div>
              <FieldLabel htmlFor={`${uid}-item`} needed>
                Item
              </FieldLabel>
              <NativeSelect
                id={`${uid}-item`}
                value={item}
                onChange={(e) => chooseItem(e.target.value)}
                aria-invalid={!!errors.item || undefined}
                aria-describedby={errors.item ? `${uid}-item-error` : undefined}
                className="h-11 text-base"
              >
                <NativeSelectOption value="" disabled>
                  Choose
                </NativeSelectOption>
                {items.map((ev) => (
                  <NativeSelectOption key={ev.id} value={ev.ref}>
                    {ev.ref}
                    {ev.description ? `: ${ev.description.length > 60 ? `${ev.description.slice(0, 59)}…` : ev.description}` : ""}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError id={`${uid}-item-error`}>{errors.item}</FieldError>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {CUSTODY_COLUMNS.map((spec) => (
              <RecordField
                key={spec.key}
                spec={spec}
                id={`${uid}-${spec.key}`}
                value={values[spec.key]}
                onChange={(v) => setValues((prev) => ({ ...prev, [spec.key]: v }))}
                error={errors[spec.key]}
                needed={spec.needed}
                disabled={!editable || busy}
                className={spec.type === "note" ? "sm:col-span-2" : undefined}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            {editable ? (
              <>
                <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
                  {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
                  Save
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={onClose} className="h-11 rounded-[10px] px-5 text-base font-semibold">
                  Cancel
                </Button>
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
