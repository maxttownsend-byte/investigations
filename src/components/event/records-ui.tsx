// Shared pieces for the Stage 4 and 5 lists: a dialog built from the
// workbook's column specs, a picker for references, and a table that turns
// into cards on a phone.
import { useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { CheckIcon, Loader2Icon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FieldError, FieldLabel } from "@/components/fields";
import { RecordField } from "@/components/record-field";
import { useConfirm } from "@/hooks/use-confirm";
import { cn } from "@/lib/utils";
import { focusField } from "@/lib/ui-helpers";
import {
  emptyValue,
  joinRefs,
  payloadFrom,
  splitRefs,
  valuesFrom,
  type ColumnSpec,
  type FormValue,
  type FormValues,
} from "@/lib/records";

// ---------------------------------------------------------------- reference picker

export type { RefOption } from "@/lib/refs";
import type { RefOption } from "@/lib/refs";

/**
 * Picks references with a tap: evidence, statements, timeline entries or
 * causes. Others can be typed in the box below, separated by commas. Stored
 * as "PS-001, S-01".
 */
export function RefPicker({
  id,
  value,
  onChange,
  options,
  disabled,
  invalid,
  describedBy,
  labelledBy,
  allowOther = true,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: RefOption[];
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  labelledBy?: string;
  allowOther?: boolean;
}) {
  const known = new Set(options.map((o) => o.ref.toUpperCase()));
  const chosen = splitRefs(value);
  const picked = chosen.filter((r) => known.has(r.toUpperCase()));
  const pickedSet = new Set(picked.map((r) => r.toUpperCase()));
  // Typed references keep their own text, so a comma can be typed between them.
  const [other, setOther] = useState(() => chosen.filter((r) => !known.has(r.toUpperCase())).join(", "));
  const groups = [...new Set(options.map((o) => o.group))];
  const otherId = `${id}-other`;

  function emit(nextPicked: string[], nextOther: string) {
    onChange(joinRefs([...nextPicked, ...(allowOther ? splitRefs(nextOther) : [])]));
  }

  function toggle(ref: string) {
    const on = pickedSet.has(ref.toUpperCase());
    emit(on ? picked.filter((r) => r.toUpperCase() !== ref.toUpperCase()) : [...picked, ref], other);
  }

  return (
    <div
      id={id}
      role="group"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      tabIndex={-1}
      className={cn("grid gap-3 rounded-[12px] outline-none", invalid && "ring-2 ring-late ring-offset-2")}
    >
      {groups.map((group) => (
        <div key={group}>
          <p className="mb-1.5 text-sm text-quiet">{group}</p>
          <ul className="flex flex-wrap gap-2">
            {options
              .filter((o) => o.group === group)
              .map((o) => {
                const on = pickedSet.has(o.ref.toUpperCase());
                return (
                  <li key={o.ref}>
                    <button
                      type="button"
                      aria-pressed={on}
                      disabled={disabled}
                      onClick={() => toggle(o.ref)}
                      title={o.label}
                      className={cn(
                        "inline-flex min-h-10 max-w-[18rem] items-center gap-1.5 rounded-[10px] border px-3 py-1.5 text-left text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60",
                        on ? "border-link bg-link text-white" : "border-control-border bg-white text-ink hover:bg-soft",
                      )}
                    >
                      {on && <CheckIcon className="size-4 shrink-0" aria-hidden="true" />}
                      <span className="font-semibold">{o.ref}</span>
                      {o.label && <span className={cn("truncate", on ? "text-white/85" : "text-quiet")}>{o.label}</span>}
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
      {allowOther && (
        <div>
          <label htmlFor={otherId} className="mb-1 block text-sm text-quiet">
            {groups.length ? "Other references, separated by commas" : "References, separated by commas"}
          </label>
          <Input
            id={otherId}
            value={other}
            disabled={disabled}
            onChange={(e) => {
              setOther(e.target.value);
              emit(picked, e.target.value);
            }}
            maxLength={200}
            className="h-11 max-w-md text-base"
          />
        </div>
      )}
      {!allowOther && groups.length === 0 && <p className="text-sm text-quiet">Nothing to choose from yet.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- dialog from column specs

export interface FieldRenderArgs {
  spec: ColumnSpec;
  id: string;
  value: FormValue | undefined;
  onChange: (value: FormValue) => void;
  error?: string;
  disabled: boolean;
  needed: boolean;
}

export interface FieldGroup {
  title?: string;
  keys: string[];
}

export function RecordDialog({
  title,
  description,
  specs,
  raw,
  preset,
  editable,
  fixed = [],
  validate,
  derive,
  isNeeded,
  hints,
  wide = [],
  groups,
  render,
  onSave,
  onRemove,
  removeLabel = "Remove",
  removeConfirm,
  onClose,
  saveLabel = "Save",
  footer,
  children,
}: {
  title: string;
  description?: ReactNode;
  specs: ColumnSpec[];
  /** The stored row, for an edit. */
  raw?: Record<string, unknown>;
  /** Values for a new row. */
  preset?: FormValues;
  editable: boolean;
  /** Shown but kept as stored: a library prompt, word for word. */
  fixed?: string[];
  validate?: (values: FormValues) => Record<string, string>;
  /** Adjusts the values after a change, for example a due date from the priority. */
  derive?: (key: string, next: FormValues, prev: FormValues) => FormValues;
  /** A column that is needed only in some cases. */
  isNeeded?: (spec: ColumnSpec, values: FormValues) => boolean;
  hints?: Record<string, ReactNode>;
  wide?: string[];
  groups?: FieldGroup[];
  render?: (args: FieldRenderArgs) => ReactNode | undefined;
  onSave: (payload: Record<string, unknown>, values: FormValues) => Promise<boolean>;
  onRemove?: () => Promise<boolean>;
  removeLabel?: string;
  removeConfirm?: { title: string; description: string };
  onClose: () => void;
  saveLabel?: string;
  /** Extra buttons beside Save. */
  footer?: (busy: boolean, values: FormValues) => ReactNode;
  children?: ReactNode;
}) {
  const uid = useId();
  const confirm = useConfirm();
  const initial = useMemo(() => (raw ? valuesFrom(specs, raw) : undefined), [raw, specs]);
  const [values, setValues] = useState<FormValues>(
    () => initial ?? { ...Object.fromEntries(specs.map((c) => [c.key, emptyValue(c)])), ...(preset ?? {}) },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const needed = (spec: ColumnSpec) => (isNeeded ? isNeeded(spec, values) : !!spec.needed);
  const byKey = new Map(specs.map((s) => [s.key, s]));
  const layout: FieldGroup[] = groups ?? [{ keys: specs.map((s) => s.key) }];

  function set(key: string, value: FormValue) {
    setValues((prev) => {
      const next = { ...prev, [key]: value };
      return derive ? derive(key, next, prev) : next;
    });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !editable) return;
    const { payload, problems } = payloadFrom(specs, values, initial, needed);
    const extra = validate?.(values) ?? {};
    const all = { ...problems, ...Object.fromEntries(Object.entries(extra).filter(([k]) => !problems[k])) };
    setErrors(all);
    const first = specs.map((s) => s.key).find((k) => all[k]);
    if (first) {
      focusField(`${uid}-${first}`);
      return;
    }
    if (initial && Object.keys(payload).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    const ok = await onSave(payload, values);
    setBusy(false);
    if (ok) onClose();
  }

  async function remove() {
    if (!onRemove) return;
    if (removeConfirm) {
      const yes = await confirm({ ...removeConfirm, confirmLabel: removeLabel, destructive: true });
      if (!yes) return;
    }
    setBusy(true);
    const ok = await onRemove();
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-[18px] p-0 shadow-xl sm:max-w-3xl">
        <form onSubmit={submit} noValidate>
          <div className="grid gap-5 p-6">
            <DialogHeader className="text-left">
              <DialogTitle className="font-heading text-[26px] leading-tight whitespace-pre-line">{title}</DialogTitle>
              {description ? (
                <DialogDescription className="text-quiet">{description}</DialogDescription>
              ) : (
                <DialogDescription className="sr-only">{editable ? "Fill in the boxes, then save." : "Read only."}</DialogDescription>
              )}
            </DialogHeader>
            {children}
            {layout.map((group) => {
              const keys = group.keys.filter((k) => byKey.has(k));
              if (keys.length === 0) return null;
              return (
                <fieldset key={group.title ?? "main"} className="grid gap-4 sm:grid-cols-2">
                  {group.title && <legend className="font-heading mb-1 text-[20px] text-ink sm:col-span-2">{group.title}</legend>}
                  {keys.map((key) => {
                    const spec = byKey.get(key)!;
                    const id = `${uid}-${key}`;
                    const span = spec.type === "note" || wide.includes(key) ? "sm:col-span-2" : undefined;
                    if (fixed.includes(key)) {
                      const text = typeof values[key] === "string" ? (values[key] as string) : "";
                      return (
                        <div key={key} className={span ?? "sm:col-span-2"}>
                          <p className="mb-1 font-semibold text-ink">{spec.label}</p>
                          <p className="whitespace-pre-line text-ink">{text}</p>
                        </div>
                      );
                    }
                    const custom = render?.({
                      spec,
                      id,
                      value: values[key],
                      onChange: (v) => set(key, v),
                      error: errors[key],
                      disabled: !editable || busy,
                      needed: needed(spec),
                    });
                    if (custom !== undefined) {
                      return (
                        <div key={key} className={span ?? "sm:col-span-2"}>
                          <FieldLabel id={`${id}-label`} needed={needed(spec)}>
                            {spec.label}
                          </FieldLabel>
                          {hints?.[key] && (
                            <p id={`${id}-hint`} className="-mt-1 mb-2 text-sm text-quiet">
                              {hints[key]}
                            </p>
                          )}
                          {custom}
                          <FieldError id={`${id}-error`}>{errors[key]}</FieldError>
                        </div>
                      );
                    }
                    return (
                      <RecordField
                        key={key}
                        spec={spec}
                        id={id}
                        value={values[key]}
                        onChange={(v) => set(key, v)}
                        error={errors[key]}
                        needed={needed(spec)}
                        disabled={!editable || busy}
                        className={span}
                        hint={hints?.[key]}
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
                  {saveLabel}
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={onClose} className="h-11 rounded-[10px] px-5 text-base font-semibold">
                  Cancel
                </Button>
                {footer?.(busy, values)}
                {onRemove && (
                  <Button type="button" variant="outline" disabled={busy} onClick={() => void remove()} className="ml-auto h-11 rounded-[10px] px-5 text-base font-semibold">
                    {removeLabel}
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

// ---------------------------------------------------------------- table that becomes cards

export interface TableColumn<T> {
  label: string;
  render: (row: T) => ReactNode;
  className?: string;
}

/**
 * Rows of a list: a table on a wide screen, cards on a phone. The first
 * column is the row's name and opens it.
 */
export function RecordTable<T extends { id: number | string }>({
  rows,
  name,
  nameLabel,
  columns,
  onOpen,
  empty,
  caption,
}: {
  rows: T[];
  name: (row: T) => ReactNode;
  nameLabel: string;
  columns: TableColumn<T>[];
  onOpen: (row: T) => void;
  empty?: string;
  caption?: string;
}) {
  if (rows.length === 0) {
    return <p className="rounded-[12px] border-2 border-dashed border-line px-5 py-5 text-quiet">{empty ?? "Nothing recorded."}</p>;
  }
  const nameButton = (row: T) => (
    <button
      type="button"
      onClick={() => onOpen(row)}
      className="text-left font-semibold text-link underline underline-offset-4 outline-none hover:text-band focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {name(row)}
    </button>
  );
  return (
    <>
      <table className="hidden w-full text-left md:table">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-line text-sm text-quiet">
            <th scope="col" className="py-2 pr-3 align-bottom font-semibold">
              {nameLabel}
            </th>
            {columns.map((c) => (
              <th key={c.label} scope="col" className={cn("py-2 pr-3 align-bottom font-semibold", c.className)}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-line align-top">
              <th scope="row" className="max-w-[16rem] py-3 pr-3 font-normal">
                {nameButton(row)}
              </th>
              {columns.map((c) => (
                <td key={c.label} className={cn("py-3 pr-3 whitespace-pre-line", c.className)}>
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="grid gap-3 md:hidden">
        {rows.map((row) => (
          <li key={row.id} className="rounded-[14px] border border-line bg-white p-4">
            {nameButton(row)}
            <dl className="mt-2 grid gap-1.5">
              {columns.map((c) => {
                const content = c.render(row);
                if (content === null || content === undefined || content === "") return null;
                return (
                  <div key={c.label}>
                    <dt className="text-sm text-quiet">{c.label}</dt>
                    <dd className="whitespace-pre-line text-ink">{content}</dd>
                  </div>
                );
              })}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

/** An outline button that adds something. */
export function AddButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={onClick}
      disabled={disabled}
      className="h-auto min-h-11 rounded-[10px] py-2 text-left text-base font-semibold whitespace-normal"
    >
      <PlusIcon aria-hidden="true" /> {children}
    </Button>
  );
}
