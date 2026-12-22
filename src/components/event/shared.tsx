import { useId, useState, type ReactNode } from "react";
import { CheckIcon, ChevronDownIcon, CircleDashedIcon, Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChoiceButtons } from "@/components/fields";
import { Tone } from "@/components/brand";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/dates";
import type { INV_IncidentsWrite } from "../../../generated/models/INV_IncidentsModel";
import type { LibraryRow } from "@/lib/model";
import type { Access } from "@/lib/queries";
import { clearAnswer, saveAnswer, updateIncident, type Actor } from "@/lib/mutations";
import {
  answerOptions,
  currentAnswer,
  isStaleLeadAnswer,
  latestAnswer,
  type EventCtx,
  type SectionId,
  type Task,
  type WorkedOut,
} from "@/lib/rules";

/** What a save changes, so only those reads are refreshed. */
export type Affects = (
  | "incident"
  | "plan"
  | "contacts"
  | "decisions"
  | "answers"
  | "people"
  | "evidence"
  | "custody"
  | "statements"
  | "timeline"
  | "analysis"
  | "causes"
  | "actions"
)[];

/** Runs a write, refreshes what it changed, and reports whether it worked. */
export type SaveFn = (label: string, job: () => Promise<unknown>, affects?: Affects) => Promise<boolean>;

export interface StageProps {
  ctx: EventCtx;
  access: Access;
  actor: Actor;
  editable: boolean;
  save: SaveFn;
  tasks: Task[];
}

export function SectionShell({
  id,
  title,
  left,
  open,
  onToggle,
  children,
  note,
  optional,
}: {
  id: SectionId;
  title: string;
  left: number;
  open: boolean;
  onToggle: (id: SectionId) => void;
  children: ReactNode;
  note?: string;
  /** A section that only applies sometimes and has nothing in it yet. */
  optional?: boolean;
}) {
  const done = left === 0 && !optional;
  return (
    <section id={`section-${id}`} aria-labelledby={`heading-${id}`} className="border-t border-line">
      <h2 id={`heading-${id}`} tabIndex={-1} className="outline-none">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`panel-${id}`}
          onClick={() => onToggle(id)}
          className="flex w-full items-center gap-4 py-5 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {done ? (
            <span className="copper grid size-8 shrink-0 place-items-center rounded-full border border-[#8D4A26] text-white">
              <CheckIcon className="size-4" strokeWidth={3} aria-hidden="true" />
            </span>
          ) : (
            <CircleDashedIcon className="size-8 shrink-0 text-quiet" strokeWidth={1.5} aria-hidden="true" />
          )}
          <span className="font-heading flex-1 text-[24px] leading-tight text-ink">{title}</span>
          <span className="font-sans text-sm font-normal text-quiet">
            {note ?? (done ? "Done" : optional ? "If it applies" : `${left} ${left === 1 ? "thing" : "things"} left`)}
          </span>
          <ChevronDownIcon className={cn("size-5 shrink-0 text-ink transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
      </h2>
      <div id={`panel-${id}`} hidden={!open} className="pb-8 sm:pl-12">
        {children}
      </div>
    </section>
  );
}

export function SubHeading({ children, source }: { children: ReactNode; source?: string }) {
  return (
    <div className="mt-8 mb-3 first:mt-0">
      <h3 className="text-[20px] leading-tight">{children}</h3>
      {source && <p className="mt-0.5 text-sm text-quiet">{source}</p>}
    </div>
  );
}

/** Wording exactly as stored in INV_Library: never trimmed or reworded. */
export function Wording({
  row,
  showKey = true,
  id,
  keyNote,
}: {
  row: LibraryRow;
  showKey?: boolean;
  id?: string;
  /** Shown after the key, for example "Levels 2 and 3". */
  keyNote?: string;
}) {
  return (
    <div className="min-w-0">
      <p id={id} className="whitespace-pre-line text-ink">
        {row.prompt}
      </p>
      {row.guidance && <p className="mt-0.5 whitespace-pre-line text-sm text-quiet">{row.guidance}</p>}
      {showKey && (
        <p className="mt-0.5 text-xs text-quiet">
          {`${row.key.replace(/^F\d\d-/, "")}${keyNote ? `. ${keyNote}` : ""}`}
        </p>
      )}
    </div>
  );
}

function answeredLine(by?: string, at?: Date) {
  if (!by && !at) return undefined;
  return [by, at ? formatDateTime(at) : undefined].filter(Boolean).join(", ");
}

/** A tick from INV_Library answered with one tap. */
export function ChoiceQuestion({
  row,
  props,
  parentRef,
  keyNote,
  comment,
}: {
  row: LibraryRow;
  props: StageProps;
  parentRef?: string;
  keyNote?: string;
  /** A box for a note beside the tick, as the paper form has (F10 compliance: "Evidence and comment"). */
  comment?: string;
}) {
  const { ctx, editable, save, actor } = props;
  const labelId = useId();
  const commentId = useId();
  const options = answerOptions(row) ?? [];
  const answer = currentAnswer(ctx, row.key, parentRef);
  const stale = latestAnswer(ctx.answers, row.key, parentRef);
  const staleShown = stale && isStaleLeadAnswer(ctx.incident, stale) ? stale : undefined;
  const [pendingValue, setPendingValue] = useState<string | undefined>(undefined);
  const [clearing, setClearing] = useState(false);
  const busy = pendingValue !== undefined || clearing;
  const shown = clearing ? undefined : (pendingValue ?? answer?.value);
  const shortKey = row.key.replace(/^F\d\d-/, "");

  async function choose(value: string) {
    if (!editable || busy || value === answer?.value) return;
    setPendingValue(value);
    await save(`Answered ${row.key}`, () => saveAnswer(ctx, row, { value }, actor, parentRef), ["answers"]);
    setPendingValue(undefined);
  }

  // Back to unanswered, for a tick given by mistake.
  async function clear() {
    if (!editable || busy || !answer?.value) return;
    setClearing(true);
    await save(`Cleared ${row.key}`, () => clearAnswer(ctx, row, actor, parentRef), ["answers"]);
    setClearing(false);
  }

  return (
    <div className="border-b border-line py-3.5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Wording row={row} id={labelId} keyNote={keyNote} />
          {staleShown && (
            <p className="mt-1 text-sm text-soon">
              Answered {staleShown.value} for the previous lead. Answer again for the lead appointed now.
            </p>
          )}
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <ChoiceButtons
            options={options}
            value={shown}
            onChange={choose}
            disabled={!editable || busy}
            label={`${shortKey}: ${row.prompt}`}
            pending={busy}
          />
          {answer?.value && !busy && (
            <p className="flex flex-wrap items-center gap-x-3 text-xs text-quiet">
              <span>{answeredLine(answer.answeredBy, answer.answeredAt)}</span>
              {editable && (
                <button
                  type="button"
                  onClick={() => void clear()}
                  aria-label={`Clear the answer to ${shortKey}`}
                  className="min-h-8 rounded-[6px] px-1 text-sm font-semibold text-link underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                >
                  Clear
                </button>
              )}
            </p>
          )}
        </div>
      </div>
      {comment && (answer?.value || answer?.text) && (
        <div className="mt-2 sm:max-w-[70%]">
          <label htmlFor={commentId} className="text-sm font-semibold text-ink">
            {comment}
          </label>
          <AutoSaveText
            id={commentId}
            value={answer?.text ?? ""}
            editable={editable}
            onSave={(text) => save(`Saved the note on ${row.key}`, () => saveAnswer(ctx, row, { text }, actor, parentRef), ["answers"])}
          />
        </div>
      )}
    </div>
  );
}

/** A free-text question from INV_Library, saved to INV_Answers when the box loses focus. */
export function TextQuestion({ row, props, parentRef }: { row: LibraryRow; props: StageProps; parentRef?: string }) {
  const { ctx, editable, save, actor } = props;
  const id = useId();
  const answer = currentAnswer(ctx, row.key, parentRef);
  return (
    <div className="border-b border-line py-4">
      <label htmlFor={id} className="block">
        <Wording row={row} />
      </label>
      <AutoSaveText
        id={id}
        multiline
        value={answer?.text ?? ""}
        editable={editable}
        onSave={(text) => save(`Saved ${row.key}`, () => saveAnswer(ctx, row, { text }, actor, parentRef), ["answers"])}
        footnote={answer ? answeredLine(answer.answeredBy, answer.answeredAt) : undefined}
      />
    </div>
  );
}

/** A text box that saves when it loses focus, and says so. */
export function AutoSaveText({
  id,
  value,
  editable,
  onSave,
  multiline,
  footnote,
  maxLength,
  describedBy,
  inputType,
  validate,
}: {
  id: string;
  value: string;
  editable: boolean;
  onSave: (value: string) => Promise<boolean>;
  multiline?: boolean;
  footnote?: string;
  maxLength?: number;
  describedBy?: string;
  inputType?: "text" | "url";
  validate?: (value: string) => string | undefined;
}) {
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const [state, setState] = useState<"idle" | "saving" | "failed">("idle");
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const shown = draft ?? value;

  async function commit() {
    if (draft === undefined || draft.trim() === value.trim()) {
      setDraft(undefined);
      setProblem(undefined);
      return;
    }
    const issue =
      validate?.(draft.trim()) ??
      (maxLength && draft.trim().length > maxLength ? `SharePoint keeps up to ${maxLength} characters here.` : undefined);
    setProblem(issue);
    if (issue) return;
    setState("saving");
    const ok = await onSave(draft.trim());
    if (ok) {
      setDraft(undefined);
      setState("idle");
    } else {
      setState("failed");
    }
  }

  const common = {
    id,
    value: shown,
    readOnly: !editable,
    "aria-invalid": problem ? true : undefined,
    "aria-describedby": [describedBy, `${id}-state`].filter(Boolean).join(" "),
    onChange: (e: { target: { value: string } }) => {
      setDraft(e.target.value);
      setProblem(undefined);
      if (state === "failed") setState("idle");
    },
    onBlur: () => void commit(),
  };

  return (
    <div className="mt-2">
      {multiline ? (
        <Textarea {...common} rows={3} className={cn("min-h-20 text-base", !editable && "bg-soft")} />
      ) : (
        <Input {...common} type={inputType ?? "text"} className={cn("h-11 text-base", !editable && "bg-soft")} />
      )}
      <p id={`${id}-state`} className="mt-1 min-h-5 text-xs text-quiet">
        {problem ? (
          <span className="font-semibold text-late">{problem}</span>
        ) : state === "saving" ? (
          <span className="inline-flex items-center gap-1">
            <Loader2Icon className="size-3 animate-spin" aria-hidden="true" /> Saving
          </span>
        ) : state === "failed" ? (
          <span className="inline-flex flex-wrap items-center gap-2 font-semibold text-late">
            Not saved.
            <Button type="button" size="xs" variant="outline" onClick={() => void commit()}>
              Try again
            </Button>
          </span>
        ) : draft !== undefined && editable ? (
          "Saves when you leave the box"
        ) : (
          footnote ?? ""
        )}
      </p>
    </div>
  );
}

/** A column on the INV_Incidents row, saved when the box loses focus. */
export function IncidentText({
  field,
  label,
  props,
  multiline = true,
  guidance,
  inputType,
  validate,
}: {
  field: keyof INV_IncidentsWrite;
  label: ReactNode;
  props: StageProps;
  multiline?: boolean;
  guidance?: string;
  inputType?: "text" | "url";
  validate?: (value: string) => string | undefined;
}) {
  const { ctx, editable, save } = props;
  const id = useId();
  const raw = (ctx.incident as unknown as Record<string, unknown>)[INCIDENT_KEYS[field as string] ?? ""];
  const value = typeof raw === "string" ? raw : "";
  return (
    <div className="py-3">
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
      </label>
      {guidance && <p className="text-sm text-quiet">{guidance}</p>}
      <AutoSaveText
        id={id}
        multiline={multiline}
        value={value}
        editable={editable}
        inputType={inputType}
        validate={validate}
        maxLength={multiline ? undefined : 255}
        onSave={(text) =>
          save(`Saved ${String(field)}`, () => updateIncident(ctx.incident, { [field]: text } as Partial<INV_IncidentsWrite>), ["incident"])
        }
      />
    </div>
  );
}

const INCIDENT_KEYS: Record<string, string> = {
  InterimControls: "interimControls",
  ActualOutcome: "actualOutcome",
  WorstCredible: "worstCredible",
  RecurrenceReason: "recurrenceReason",
  FolderLink: "folderLink",
  TaskActivity: "taskActivity",
  ImmediateAction: "immediateAction",
  ExecSummary: "execSummary",
  EventNarrative: "eventNarrative",
  Conclusions: "conclusions",
  Lessons: "lessons",
};

/** A "Worked out by the app" row: a result, never a control. */
export function WorkedOutQuestion({ row, result }: { row: LibraryRow; result: WorkedOut }) {
  return (
    <div className="flex flex-col gap-2 border-b border-line py-3.5 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <Wording row={row} />
        {row.autoRule && <p className="mt-1 text-sm text-quiet">Worked out: {row.autoRule}</p>}
        <p className="mt-0.5 text-sm text-ink">{result.why}</p>
      </div>
      <Tone tone={result.value ? "done" : "late"} className="self-start">
        {result.value ? "Yes" : "No"}
      </Tone>
    </div>
  );
}

/** A question whose answer is kept on another list: shows the stored value. */
export function KeptQuestion({ row, value }: { row: LibraryRow; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-line py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <Wording row={row} />
      <div className="text-ink sm:max-w-[55%] sm:text-right">{value}</div>
    </div>
  );
}

export function NotSet() {
  return <span className="text-quiet">Not recorded yet</span>;
}
