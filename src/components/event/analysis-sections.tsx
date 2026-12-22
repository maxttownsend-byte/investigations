// Stage 4, Analysis: F7 (timeline, key times, gaps, change analysis), F8
// (work as planned and done, barriers, human factors, five whys, causes,
// individual actions, hypotheses, quality gate) and F14 briefings.
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { OfferedList } from "@/components/offered-list";
import { useSuggestions } from "@/lib/suggestions";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/hooks/use-confirm";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Tone } from "@/components/brand";
import { FieldError, FieldLabel } from "@/components/fields";
import { KeptQuestion, NotSet, SubHeading, TextQuestion, type StageProps } from "@/components/event/shared";
import { CheckRow } from "@/components/event/stage-checks";
import {
  AddButton,
  RecordDialog,
  RecordTable,
  RefPicker,
  type FieldRenderArgs,
  type RefOption,
} from "@/components/event/records-ui";
import { causeRefOptions, evidenceRefOptions } from "@/lib/refs";
import { rawText, shortText } from "@/lib/ui-helpers";
import { cn } from "@/lib/utils";
import { dateTimeFrom } from "@/lib/datetime-value";
import { formatDateTime, formatDay, formatDayShort, londonDayKey, londonTime } from "@/lib/dates";
import { choice, type AnalysisRow, type CauseRow, type DecisionRow, type LibraryRow, type TimelineRow } from "@/lib/model";
import {
  answerAll,
  clearAll,
  createAnalysisRow,
  createCause,
  createDecision,
  createTimelineRow,
  removeAnalysisRow,
  removeCause,
  removeTimelineRow,
  updateAnalysisRow,
  updateCause,
  updateTimelineRow,
} from "@/lib/mutations";
import { canRecordDecision } from "@/lib/queries";
import {
  A_BARRIER,
  A_CHANGE,
  A_HUMAN,
  A_HYPOTHESIS,
  A_INDIVIDUAL,
  A_RISK,
  A_WHYS,
  A_WORK,
  ANALYSIS_COLUMNS,
  CAUSE_COLUMNS,
  ENTRY_GAP,
  ENTRY_KEY_TIME,
  GAP_COLUMNS,
  KEY_TIME_COLUMNS,
  rootCauseProblem,
  TIMELINE_COLUMNS,
  type FormValues,
} from "@/lib/records";
import {
  actionsForCause,
  analysisOf,
  BARRIER_FAILED,
  barrierNeedsReason,
  briefingProgress,
  briefingsOf,
  briefingTarget,
  byRef,
  causesInOrder,
  CHANGE_RULE,
  contactOfType,
  directorRole,
  factorStates,
  gapsOf,
  gapSettled,
  gateRows,
  answeredNA,
  isKnownTime,
  KEY_TIME_RULE,
  keyTimeFor,
  KNOWN_FROM,
  progressText,
  promptRows,
  rowForPrompt,
  timelineEntries,
  whyText,
  type EventCtx,
  type FactorState,
} from "@/lib/rules";

// ---------------------------------------------------------------- references

/** Pickers for the reference columns of a dialog. */
export function refRender(map: Record<string, RefOption[]>) {
  return (args: FieldRenderArgs): ReactNode | undefined => {
    const options = map[args.spec.key];
    if (!options) return undefined;
    return (
      <RefPicker
        id={args.id}
        value={typeof args.value === "string" ? args.value : ""}
        onChange={args.onChange}
        options={options}
        disabled={args.disabled}
        invalid={!!args.error}
        labelledBy={`${args.id}-label`}
        describedBy={args.error ? `${args.id}-error` : undefined}
      />
    );
  };
}

function Chip({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "link" | "late" | "soon" }) {
  return (
    <span
      className={cn(
        "inline-block rounded-[6px] px-2 py-0.5 text-sm font-semibold",
        tone === "plain" && "bg-soft text-ink",
        tone === "link" && "bg-[#DCEFF9] text-link",
        tone === "late" && "bg-late-bg text-late",
        tone === "soon" && "bg-soon-bg text-soon",
      )}
    >
      {children}
    </span>
  );
}

// ---------------------------------------------------------------- timeline (F7 Parts A to C)

const CONFIDENCE_WORD: Record<string, string> = { C: "confirmed", P: "probable", U: "uncertain" };

function ConfidenceDot({ code }: { code?: string }) {
  const c = code?.charAt(0);
  if (c === "C") return <span aria-hidden="true" className="copper relative z-10 block size-4 rounded-full border border-[#8D4A26]" />;
  if (c === "P") return <span aria-hidden="true" className="relative z-10 block size-4 rounded-full border-[3px] border-[#B4673A] bg-white" />;
  return <span aria-hidden="true" className="relative z-10 block size-4 rounded-full border-2 border-dashed border-quiet bg-white" />;
}

type TimelineOpen =
  | { kind: "event"; row?: TimelineRow }
  | { kind: "gap"; row?: TimelineRow }
  | { kind: "key"; key: LibraryRow; row?: TimelineRow };

/** Times the app already holds for a key time, offered as a starting value. */
function keyPreset(ctx: EventCtx, key: string): { at?: Date; from?: string } {
  const done = (type: string, from: string) => {
    const contact = contactOfType(ctx, type);
    return contact?.doneAt ? { at: contact.doneAt, from } : {};
  };
  switch (key) {
    case "F07-P3":
      return ctx.incident.eventAt ? { at: ctx.incident.eventAt, from: "the event facts" } : {};
    case "F07-P9":
      return done("Client", "the client notification in Stage 1");
    case "F07-P10":
      return done("Directors", "the directors notification in Stage 1");
    case "F07-P11":
      return ctx.incident.instructionIssuedAt ? { at: ctx.incident.instructionIssuedAt, from: "the preservation instruction in Stage 1" } : {};
    case "F07-P12":
      return done("RIDDOR report", "the RIDDOR report in Stage 1");
    default:
      return {};
  }
}

export function TimelineSection({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const [open, setOpen] = useState<TimelineOpen | undefined>(undefined);
  const entries = timelineEntries(ctx);
  const gaps = gapsOf(ctx);
  const keys = promptRows(ctx, KEY_TIME_RULE);
  const toAdd = keys.filter((k) => !keyTimeFor(ctx, k.key) && !answeredNA(ctx, k.key));
  const ruledOut = keys.filter((k) => !keyTimeFor(ctx, k.key) && answeredNA(ctx, k.key));
  const keyOf = (row: TimelineRow) => (row.type === ENTRY_KEY_TIME ? ctx.lib.rows.find((r) => r.key === row.ref) : undefined);

  function openRow(row: TimelineRow) {
    const key = keyOf(row);
    if (key) setOpen({ kind: "key", key, row });
    else setOpen({ kind: row.type === ENTRY_GAP ? "gap" : "event", row });
  }

  return (
    <div>
      {editable && (
        <div className="mb-5 flex flex-wrap gap-3">
          <AddButton onClick={() => setOpen({ kind: "event" })}>Add an entry</AddButton>
          <AddButton onClick={() => setOpen({ kind: "gap" })}>Record a gap</AddButton>
        </div>
      )}
      {entries.length === 0 ? (
        <p className="text-quiet">Nothing is on the timeline yet. Start with the key times below.</p>
      ) : (
        <>
          <ol aria-label="Timeline, earliest first">
            {entries.map((row, i) => {
              const key = keyOf(row);
              const code = choice(row.raw.Confidence);
              const approx = choice(row.raw.ExactOrApprox) === "Approx";
              const sub = [
                key ? undefined : row.ref,
                row.sourceRefs ? `Source ${row.sourceRefs}` : "No source yet",
                code ? CONFIDENCE_WORD[code.charAt(0)] : undefined,
                approx ? "approximate" : undefined,
              ]
                .filter(Boolean)
                .join(", ");
              const deviation = rawText(row.raw, "Deviation");
              const who = rawText(row.raw, "WhoInvolved");
              // A key time already recorded elsewhere: shown, never typed again. It changes where it was recorded.
              const known = isKnownTime(row) ? String(row.raw[KNOWN_FROM]) : undefined;
              return (
                <li key={row.id} className="grid grid-cols-[3.4rem_1rem_minmax(0,1fr)] gap-x-3 pb-6 last:pb-0">
                  <div className="text-right">
                    {row.happenedAt ? (
                      <>
                        <p className="font-heading text-[19px] leading-tight text-ink">{londonTime(row.happenedAt)}</p>
                        <p className="text-sm text-quiet">{formatDayShort(londonDayKey(row.happenedAt))}</p>
                      </>
                    ) : (
                      <p className="text-sm text-quiet">No time</p>
                    )}
                  </div>
                  <div className="relative flex justify-center pt-1.5">
                    {i < entries.length - 1 && <span aria-hidden="true" className="absolute top-6 -bottom-6 w-px bg-line" />}
                    <ConfidenceDot code={code} />
                  </div>
                  <div className="min-w-0">
                    {known ? (
                      <p className="font-semibold text-ink">{key?.prompt ?? row.what}</p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openRow(row)}
                        className="text-left font-semibold whitespace-pre-line text-ink underline-offset-4 outline-none hover:text-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {key?.prompt ?? row.what ?? "No description yet"}
                      </button>
                    )}
                    <p className="text-sm text-quiet">
                      {known ? `Already recorded: ${known}` : sub}
                      {who ? `. ${who}` : ""}
                    </p>
                    {deviation && <p className="mt-0.5 text-sm whitespace-pre-line text-soon">Different from the plan or normal: {deviation}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="mt-4 text-sm text-quiet">A solid dot is confirmed, a ring is probable and a dashed ring is uncertain.</p>
        </>
      )}

      {gaps.length > 0 && (
        <>
          <SubHeading source="F7 Part C">Gaps and conflicts</SubHeading>
          <ul className="grid gap-2">
            {gaps.map((gap) => {
              const resolved = rawText(gap.raw, "ResolvedAt");
              const how = rawText(gap.raw, "HowToResolve");
              return (
                <li key={gap.id}>
                  <button
                    type="button"
                    onClick={() => openRow(gap)}
                    className="flex w-full flex-col gap-1 rounded-[12px] border border-line bg-white px-4 py-3 text-left outline-none hover:border-control-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="font-semibold text-ink">
                      {gap.ref}: <span className="font-normal whitespace-pre-line">{gap.what ?? "No description yet"}</span>
                    </span>
                    <span className="flex flex-wrap gap-2">
                      {resolved ? (
                        <Tone tone="done">Resolved: {resolved}</Tone>
                      ) : how ? (
                        <Tone tone="info">How to resolve: {shortText(how, 60)}</Tone>
                      ) : (
                        <Tone tone="soon">Say how it will be resolved</Tone>
                      )}
                      {!gapSettled(gap) && <span className="sr-only">Not settled</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {(toAdd.length > 0 || ruledOut.length > 0) && (
        <>
          <SubHeading source="F7 Part A">{toAdd.length ? "Key times to add" : "Key times"}</SubHeading>
          {toAdd.length > 0 && editable && (
            <p className="mb-3 text-sm text-quiet">Add the ones that happened. Rule out the ones that didn't: F7 shows them as N/A.</p>
          )}
          <RuleOut
            props={props}
            open={toAdd}
            ruledOut={ruledOut}
            outLabel="Didn't happen"
            allLabel="None of the rest happened"
            outHeading="Didn't happen"
            confirmTitle={(n) => `Mark ${n} key times as didn't happen?`}
            onAdd={(k) => setOpen({ kind: "key", key: k })}
            listLabel="Key times from F7 Part A"
          />
        </>
      )}
      {open && <TimelineDialog props={props} open={open} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

function TimelineDialog({ props, open, onClose }: { props: StageProps; open: TimelineOpen; onClose: () => void }) {
  const { ctx, editable, save } = props;
  const row = open.row;
  const remove = row ? () => save(`Removed ${row.ref}`, () => removeTimelineRow(row.id), ["timeline"]) : undefined;

  if (open.kind === "key") {
    const preset = row ? {} : keyPreset(ctx, open.key.key);
    return (
      <RecordDialog
        title={open.key.prompt}
        description="A key time on F7 Part A. It shows on the timeline in time order."
        specs={KEY_TIME_COLUMNS}
        raw={row?.raw}
        preset={preset.at ? { HappenedAt: dateTimeFrom(preset.at) } : undefined}
        hints={preset.from ? { HappenedAt: `Filled from ${preset.from}. Check it before saving.` } : undefined}
        editable={editable}
        render={refRender({ SourceRefs: evidenceRefOptions(ctx) })}
        onSave={(payload) =>
          save(
            row ? `Saved ${open.key.prompt}` : `Added ${open.key.prompt}`,
            () =>
              row
                ? updateTimelineRow(row.id, payload)
                : createTimelineRow(ctx.incident, "key", { ...payload, WhatHappened: open.key.prompt }, open.key.key),
            ["timeline"],
          )
        }
        onRemove={remove}
        removeConfirm={{ title: `Remove the time for "${open.key.prompt}"?`, description: "It comes off the timeline. Nothing else changes." }}
        onClose={onClose}
      />
    );
  }

  if (open.kind === "gap") {
    const specs = GAP_COLUMNS.filter((c) => !c.from || ctx.level >= c.from);
    return (
      <RecordDialog
        title={row ? `Gap or conflict ${row.ref}` : "Record a gap or conflict"}
        description="Numbered G-01, G-02. Don't fill a gap with an assumption: record it and what would close it."
        specs={specs}
        raw={row?.raw}
        editable={editable}
        render={refRender({ SourceRefs: evidenceRefOptions(ctx, true) })}
        onSave={(payload) =>
          save(row ? `Saved ${row.ref}` : "Recorded the gap", () => (row ? updateTimelineRow(row.id, payload) : createTimelineRow(ctx.incident, "gap", payload)), [
            "timeline",
          ])
        }
        onRemove={remove}
        removeConfirm={{ title: `Remove ${row?.ref}?`, description: "It comes out of the gaps and conflicts log. Nothing else changes." }}
        onClose={onClose}
      />
    );
  }

  return (
    <RecordDialog
      title={row ? `Timeline ${row.ref}` : "Add a timeline entry"}
      description="Numbered T-001, T-002 as they are added; the timeline shows them in time order. Record the source for every entry."
      specs={TIMELINE_COLUMNS}
      raw={row?.raw}
      editable={editable}
      render={refRender({ SourceRefs: evidenceRefOptions(ctx) })}
      onSave={(payload) =>
        save(row ? `Saved ${row.ref}` : "Added the timeline entry", () => (row ? updateTimelineRow(row.id, payload) : createTimelineRow(ctx.incident, "event", payload)), [
          "timeline",
        ])
      }
      onRemove={remove}
      removeConfirm={{ title: `Remove ${row?.ref}?`, description: "It comes off the timeline. Nothing else changes." }}
      onClose={onClose}
    />
  );
}

// ---------------------------------------------------------------- analysis rows (F7 Part D, F8 Parts B to I)

type AnalysisOpen = { type: string; row?: AnalysisRow; prompt?: string };

/** The reference pickers each analysis table uses. */
function analysisPickers(ctx: EventCtx, type: string): Record<string, RefOption[]> {
  const evidence = evidenceRefOptions(ctx, true);
  if (type === A_HYPOTHESIS || type === A_CHANGE) return { EvidenceRefs: evidence };
  if (type === A_INDIVIDUAL || type === A_RISK) return {};
  return { EvidenceRefs: evidence, CauseRef: causeRefOptions(ctx) };
}

const ANALYSIS_TITLE: Record<string, string> = {
  [A_CHANGE]: "Factor",
  [A_WORK]: "Work step",
  [A_BARRIER]: "Barrier",
  [A_HUMAN]: "Human factor",
  [A_WHYS]: "Five whys",
  [A_INDIVIDUAL]: "Individual action",
  [A_HYPOTHESIS]: "Idea considered",
  [A_RISK]: "Risk to the investigation",
};

export function AnalysisDialog({
  props,
  open,
  onClose,
}: {
  props: StageProps;
  open: AnalysisOpen;
  onClose: () => void;
}) {
  const { ctx, editable, save } = props;
  const { type, prompt } = open;
  // A row opened from a prompt may be created by now: find it fresh.
  const row = open.row ?? (prompt ? rowForPrompt(analysisOf(ctx, type), prompt) : undefined);
  const specs = ANALYSIS_COLUMNS[type];
  const name = prompt ?? (type === A_WORK && row ? `${row.ref} ${row.factor ?? ""}`.trim() : row?.factor) ?? ANALYSIS_TITLE[type];
  // Barrier and human factor rows are the form's own rows: they stay.
  const removable = !!row && !(prompt && (type === A_BARRIER || type === A_HUMAN));
  return (
    <RecordDialog
      title={row || prompt ? name : `Add a row: ${ANALYSIS_TITLE[type].toLowerCase()}`}
      description={type === A_WORK && !row ? "Numbered W-01, W-02 as they are added." : undefined}
      specs={specs}
      raw={row?.raw}
      preset={prompt ? { FactorText: prompt } : undefined}
      fixed={prompt ? ["FactorText"] : []}
      editable={editable}
      isNeeded={(spec, values) =>
        spec.needed || (type === A_BARRIER && spec.key === "Reason" && BARRIER_FAILED.includes((values.Finding as string) ?? ""))
      }
      render={refRender(analysisPickers(ctx, type))}
      onSave={(payload) =>
        save(
          row ? `Saved ${shortText(name, 40)}` : `Added ${shortText(name, 40)}`,
          () =>
            row
              ? updateAnalysisRow(row.id, payload)
              : createAnalysisRow(ctx.incident, type, prompt ? { ...payload, FactorText: prompt } : payload),
          ["analysis"],
        )
      }
      onRemove={removable ? () => save(`Removed ${shortText(name, 40)}`, () => removeAnalysisRow(row!.id), ["analysis"]) : undefined}
      removeConfirm={{ title: `Remove "${shortText(name, 50)}"?`, description: "The row comes out of the analysis. Nothing else changes." }}
      onClose={onClose}
    />
  );
}

/** F7 Part D: what was different on the day. */
export function ChangeSection({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const [open, setOpen] = useState<AnalysisOpen | undefined>(undefined);
  const prompts = promptRows(ctx, CHANGE_RULE);
  const rows = analysisOf(ctx, A_CHANGE);
  const toAdd = prompts.filter((p) => !rowForPrompt(rows, p.prompt) && !answeredNA(ctx, p.key));
  const noChange = prompts.filter((p) => !rowForPrompt(rows, p.prompt) && answeredNA(ctx, p.key));
  const promptOf = (row: AnalysisRow) => prompts.find((p) => p.prompt.trim() === (row.factor ?? "").trim())?.prompt;
  return (
    <div>
      <RecordTable
        rows={rows}
        nameLabel="Factor"
        name={(r) => r.factor ?? r.ref}
        caption="What was different on the day"
        columns={[
          { label: "Normal or planned", render: (r) => rawText(r.raw, "AsPlanned") },
          { label: "On the day", render: (r) => rawText(r.raw, "AsDone") },
          { label: "Difference", render: (r) => rawText(r.raw, "Difference") },
          { label: "Relevance to the event (evidence ref)", render: (r) => r.evidenceRefs ?? "" },
        ]}
        onOpen={(row) => setOpen({ type: A_CHANGE, row, prompt: promptOf(row) })}
        empty="Nothing recorded. Add a factor that was different on the day."
      />
      {editable && (
        <div className="mt-4">
          <AddButton onClick={() => setOpen({ type: A_CHANGE })}>Add a row</AddButton>
        </div>
      )}
      {(toAdd.length > 0 || noChange.length > 0) && (
        <div className="mt-4">
          {toAdd.length > 0 && editable && (
            <p className="mb-3 text-sm text-quiet">Add what was different. Mark the rest as no change: F7 shows them as "No change".</p>
          )}
          <RuleOut
            props={props}
            open={toAdd}
            ruledOut={noChange}
            outLabel="No change"
            allLabel="Nothing else was different"
            outHeading="No change on the day"
            confirmTitle={(n) => `Mark ${n} factors as no change on the day?`}
            onAdd={(p) => setOpen({ type: A_CHANGE, prompt: p.prompt })}
            listLabel="Factors from F7 Part D"
          />
        </div>
      )}
      {open && <AnalysisDialog props={props} open={open} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

/**
 * Library prompts still to answer, each one tap to rule out ("didn't happen",
 * "no change"), one tap for all the rest, and Undo for any ruled out by mistake.
 */
function RuleOut({
  props,
  open,
  ruledOut,
  outLabel,
  allLabel,
  outHeading,
  confirmTitle,
  onAdd,
  listLabel,
}: {
  props: StageProps;
  open: LibraryRow[];
  ruledOut: LibraryRow[];
  outLabel: string;
  allLabel: string;
  outHeading: string;
  confirmTitle: (count: number) => string;
  onAdd: (row: LibraryRow) => void;
  listLabel: string;
}) {
  const { ctx, editable, save, actor } = props;
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);

  async function out(rows: LibraryRow[]) {
    if (busy || rows.length === 0) return;
    setBusy(true);
    await save(`${outLabel}: ${rows.map((r) => r.prompt).join("; ")}`, () => answerAll(ctx, rows, "N/A", actor), ["answers"]);
    setBusy(false);
  }

  async function all() {
    const sure = await confirm({ title: confirmTitle(open.length), description: open.map((r) => r.prompt).join("; "), confirmLabel: allLabel });
    if (sure) await out(open);
  }

  async function undo(row: LibraryRow) {
    if (busy) return;
    setBusy(true);
    await save(`Undone: ${row.prompt}`, () => clearAll(ctx, [row], actor), ["answers"]);
    setBusy(false);
  }

  return (
    <>
      {open.length > 0 &&
        (editable ? (
          <>
            <ul className="grid gap-2" aria-label={listLabel}>
              {open.map((row) => (
                <li key={row.key} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <AddButton onClick={() => onAdd(row)}>{row.prompt}</AddButton>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void out([row])}
                    aria-label={`${outLabel}: ${row.prompt}`}
                    className="h-9 rounded-[10px] px-2 font-semibold text-link underline underline-offset-4"
                  >
                    {outLabel}
                  </Button>
                </li>
              ))}
            </ul>
            {open.length > 1 && (
              <Button type="button" variant="outline" disabled={busy} onClick={() => void all()} className="mt-3 h-10 rounded-[10px] font-semibold">
                {allLabel}
              </Button>
            )}
          </>
        ) : (
          <p className="text-quiet">{open.map((r) => r.prompt).join("; ")}</p>
        ))}
      {ruledOut.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-semibold text-ink">{outHeading}</p>
          <ul className="mt-1.5 flex flex-wrap gap-2">
            {ruledOut.map((row) => (
              <li key={row.key} className="inline-flex items-center gap-2 rounded-full bg-soft px-3 py-1 text-sm text-ink">
                {row.prompt}
                {editable && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void undo(row)}
                    aria-label={`Undo ${outLabel.toLowerCase()}: ${row.prompt}`}
                    className="font-semibold text-link underline underline-offset-4"
                  >
                    Undo
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** F8 Part B: work as planned compared with work as done. */
export function WorkDoneSection({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const [open, setOpen] = useState<AnalysisOpen | undefined>(undefined);
  const rows = [...analysisOf(ctx, A_WORK)].sort(byRef);
  return (
    <div>
      <RecordTable
        rows={rows}
        nameLabel="Step"
        name={(r) => `${r.ref} ${r.factor ?? ""}`.trim()}
        caption="Work as planned and as done"
        columns={[
          { label: "As planned or permitted (source)", render: (r) => rawText(r.raw, "AsPlanned") },
          { label: "As actually done (source)", render: (r) => rawText(r.raw, "AsDone") },
          { label: "Difference", render: (r) => rawText(r.raw, "Difference") },
          { label: "Why it made sense to the people at the time", render: (r) => r.reason ?? "" },
        ]}
        onOpen={(row) => setOpen({ type: A_WORK, row })}
        empty="No step compared yet. Add each step of the task as planned and as done."
      />
      {editable && (
        <div className="mt-4">
          <AddButton onClick={() => setOpen({ type: A_WORK })}>Add a row</AddButton>
        </div>
      )}
      {open && <AnalysisDialog props={props} open={open} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

// ---------------------------------------------------------------- barriers and human factors (F8 Parts C and D)

const FINDINGS: Record<string, readonly string[]> = {
  [A_BARRIER]: ANALYSIS_COLUMNS[A_BARRIER].find((c) => c.key === "Finding")!.choices!,
  [A_HUMAN]: ANALYSIS_COLUMNS[A_HUMAN].find((c) => c.key === "Finding")!.choices!,
};

function FindingSelect({
  props,
  type,
  state,
  onNeedsReason,
}: {
  props: StageProps;
  type: string;
  state: FactorState;
  onNeedsReason: (state: FactorState) => void;
}) {
  const { ctx, editable, save } = props;
  const [pending, setPending] = useState<string | undefined>(undefined);
  const value = pending ?? state.row?.finding ?? "";

  async function choose(finding: string) {
    if (!finding || finding === state.row?.finding) return;
    setPending(finding);
    const ok = await save(
      `${shortText(state.prompt, 40)}: ${finding}`,
      () =>
        state.row
          ? updateAnalysisRow(state.row.id, { Finding: { Value: finding } })
          : createAnalysisRow(ctx.incident, type, { FactorText: state.prompt, Finding: { Value: finding } }),
      ["analysis"],
    );
    setPending(undefined);
    if (ok && type === A_BARRIER && BARRIER_FAILED.includes(finding) && !state.row?.reason?.trim()) onNeedsReason(state);
  }

  return (
    <div className="flex items-center gap-2">
      <NativeSelect
        aria-label={`${type === A_BARRIER ? "Status" : "Contributed?"}: ${state.prompt}`}
        value={value}
        disabled={!editable || pending !== undefined}
        onChange={(e) => void choose(e.target.value)}
        className="h-11 min-w-[11rem] text-base"
      >
        {!value && <NativeSelectOption value="">Choose</NativeSelectOption>}
        {FINDINGS[type].map((f) => (
          <NativeSelectOption key={f} value={f}>
            {f}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {pending !== undefined && <Loader2Icon className="size-4 animate-spin text-quiet" aria-label="Saving" />}
    </div>
  );
}

function FactorTable({
  props,
  type,
  onOpen,
}: {
  props: StageProps;
  type: string;
  onOpen: (open: AnalysisOpen) => void;
}) {
  const { ctx } = props;
  const prompts = new Set(promptRows(ctx, type === A_BARRIER ? "Kept in INV_Analysis (Barrier row)" : "Kept in INV_Analysis (Human factor row)").map((p) => p.prompt));
  const states = factorStates(ctx, type);
  const isBarrier = type === A_BARRIER;
  const open = (state: FactorState) => onOpen({ type, row: state.row, prompt: prompts.has(state.prompt) ? state.prompt : undefined });
  const finding = (state: FactorState) => (
    <FindingSelect props={props} type={type} state={state} onNeedsReason={(s) => open(s)} />
  );
  const nameButton = (state: FactorState) => (
    <button
      type="button"
      onClick={() => open(state)}
      className="text-left font-semibold text-link underline underline-offset-4 outline-none hover:text-band focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {state.prompt}
    </button>
  );
  const reasonCell = (state: FactorState) =>
    barrierNeedsReason(state.row) ? (
      <button type="button" onClick={() => open(state)} className="text-left font-semibold text-late underline underline-offset-4">
        Say why
      </button>
    ) : (
      state.row?.reason ?? ""
    );
  const columns = isBarrier
    ? [
        { label: "Type", render: (s: FactorState) => choice(s.row?.raw.BarrierType) ?? "" },
        { label: "What it should have done", render: (s: FactorState) => (s.row ? rawText(s.row.raw, "AsPlanned") : "") },
        { label: "Status", render: finding },
        { label: "Why it failed, was missing or bypassed", render: reasonCell },
      ]
    : [
        { label: "Contributed?", render: finding },
        { label: "What the evidence shows", render: (s: FactorState) => (s.row ? rawText(s.row.raw, "AsDone") : "") },
        { label: "Evidence ref", render: (s: FactorState) => s.row?.evidenceRefs ?? "" },
        { label: "Cause ref", render: (s: FactorState) => s.row?.causeRef ?? "" },
      ];
  return (
    <>
      <table className="hidden w-full text-left md:table">
        <caption className="sr-only">{isBarrier ? "Barriers" : "Human factors"}</caption>
        <thead>
          <tr className="border-b border-line text-sm text-quiet">
            <th scope="col" className="py-2 pr-3 align-bottom font-semibold">
              {isBarrier ? "Barrier (control)" : "Factor"}
            </th>
            {columns.map((c) => (
              <th key={c.label} scope="col" className="py-2 pr-3 align-bottom font-semibold">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {states.map((state) => (
            <tr key={state.prompt} className="border-b border-line align-top">
              <th scope="row" className="max-w-[15rem] py-3 pr-3 font-normal">
                {nameButton(state)}
              </th>
              {columns.map((c) => (
                <td key={c.label} className="py-3 pr-3 whitespace-pre-line">
                  {c.render(state)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="grid gap-3 md:hidden">
        {states.map((state) => (
          <li key={state.prompt} className="grid gap-2 rounded-[14px] border border-line bg-white p-4">
            {nameButton(state)}
            {finding(state)}
            {isBarrier ? (
              <p className="whitespace-pre-line text-ink">{reasonCell(state)}</p>
            ) : (
              state.row && rawText(state.row.raw, "AsDone") && <p className="whitespace-pre-line text-ink">{rawText(state.row.raw, "AsDone")}</p>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function BarriersSection({ props }: { props: StageProps }) {
  const { editable } = props;
  const [open, setOpen] = useState<AnalysisOpen | undefined>(undefined);
  return (
    <div>
      <SubHeading source="F8 Part C">Barriers</SubHeading>
      <p className="mb-3 text-quiet">Mark each control: Worked, Failed, Missing, Bypassed or Not applicable. Then say why.</p>
      <FactorTable props={props} type={A_BARRIER} onOpen={setOpen} />
      {editable && (
        <div className="mt-4">
          <AddButton onClick={() => setOpen({ type: A_BARRIER })}>Add a row</AddButton>
        </div>
      )}
      <SubHeading source="F8 Part D">Human factors</SubHeading>
      <FactorTable props={props} type={A_HUMAN} onOpen={setOpen} />
      {editable && (
        <div className="mt-4">
          <AddButton onClick={() => setOpen({ type: A_HUMAN })}>Add a row</AddButton>
        </div>
      )}
      {open && <AnalysisDialog props={props} open={open} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

// ---------------------------------------------------------------- five whys (F8 Part E)

const WHY_STEP = ["", "ml-3 sm:ml-[34px]", "ml-6 sm:ml-[68px]", "ml-9 sm:ml-[102px]", "ml-12 sm:ml-[136px]"];

/** "Why 2: why did that happen?" shown as "Why did that happen?" */
function whyQuestion(step: number): string {
  const label = ANALYSIS_COLUMNS[A_WHYS].find((c) => c.key === `WhyStep${step}`)?.label ?? "";
  const question = label.replace(/^Why \d: /, "");
  return question.charAt(0).toUpperCase() + question.slice(1);
}

export function WhysSection({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const [open, setOpen] = useState<AnalysisOpen | undefined>(undefined);
  const [causeFrom, setCauseFrom] = useState<AnalysisRow | undefined>(undefined);
  const chains = analysisOf(ctx, A_WHYS);
  return (
    <div>
      {editable && (
        <div className="mb-4">
          <AddButton onClick={() => setOpen({ type: A_WHYS })}>{chains.length ? "Add another chain" : "Add a chain"}</AddButton>
        </div>
      )}
      {chains.length === 0 && <p className="text-quiet">No chain yet. One chain for each significant cause.</p>}
      <div className="grid gap-8">
        {chains.map((chain) => {
          const steps = [1, 2, 3, 4, 5].filter((n) => whyText(chain, n));
          return (
            <div key={chain.id}>
              <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <button
                  type="button"
                  onClick={() => setOpen({ type: A_WHYS, row: chain })}
                  className="font-semibold text-link underline underline-offset-4 outline-none hover:text-band focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {chain.ref}
                </button>
                {chain.evidenceRefs && <Chip>Evidence {chain.evidenceRefs}</Chip>}
                {chain.causeRef && <Chip tone="link">Cause {chain.causeRef}</Chip>}
              </div>
              <ol className="grid gap-2">
                {steps.map((n) => (
                  <li key={n} className={cn("rounded-[12px] px-4 py-3", WHY_STEP[n - 1], n === 5 ? "copper-tint" : "bg-soft")}>
                    <p className="text-sm text-quiet">{whyQuestion(n)}</p>
                    <p className="whitespace-pre-line text-ink">{whyText(chain, n)}</p>
                  </li>
                ))}
              </ol>
              {editable && whyText(chain, 5) && !chain.causeRef && (
                <Button type="button" variant="outline" onClick={() => setCauseFrom(chain)} className="mt-3 h-11 rounded-[10px] font-semibold">
                  Add the root as a cause
                </Button>
              )}
            </div>
          );
        })}
      </div>
      {open && <AnalysisDialog props={props} open={open} onClose={() => setOpen(undefined)} />}
      {causeFrom && (
        <CauseDialog
          props={props}
          fromChain={causeFrom}
          preset={{ CauseLevel: "Root", CauseStatement: whyText(causeFrom, 5), EvidenceRefs: causeFrom.evidenceRefs ?? "" }}
          onClose={() => setCauseFrom(undefined)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- causes (F8 Part F)

const CAUSE_BAR: Record<string, string> = {
  Immediate: "border-[#A9CBE0]",
  Underlying: "border-[#1A9BD7]",
  Root: "border-[#B4673A]",
};

export function CausesSection({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const [open, setOpen] = useState<{ row?: CauseRow } | undefined>(undefined);
  const causes = causesInOrder(ctx);
  return (
    <div>
      {editable && (
        <div className="mb-4">
          <AddButton onClick={() => setOpen({})}>Add a cause</AddButton>
        </div>
      )}
      {causes.length === 0 ? (
        <p className="text-quiet">No cause yet. Every event needs an immediate, an underlying and a root cause, each with evidence.</p>
      ) : (
        <ol aria-label="Cause register" className="grid">
          {causes.map((c, i) => {
            const prev = causes[i - 1];
            const deeper = prev && (prev.level ?? "") !== (c.level ?? "");
            const actions = actionsForCause(ctx, c.ref);
            const personOnly = rootCauseProblem(c.level, c.statement ?? "");
            return (
              <li key={c.id}>
                {deeper && <p className="py-2 pl-6 text-sm text-quiet">because</p>}
                {prev && !deeper && <div className="h-3" aria-hidden="true" />}
                <button
                  type="button"
                  onClick={() => setOpen({ row: c })}
                  className={cn(
                    "block w-full max-w-[46rem] border-l-4 py-1 pl-5 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    CAUSE_BAR[c.level ?? ""] ?? "border-line",
                  )}
                >
                  <span className="block font-semibold text-ink">
                    {c.level ?? "Cause"} cause, {c.ref}
                  </span>
                  <span className="block whitespace-pre-line text-ink">{c.statement}</span>
                  <span className="mt-1.5 flex flex-wrap gap-2">
                    {c.evidenceRefs ? <Chip>Evidence {c.evidenceRefs}</Chip> : <Chip tone="late">No evidence yet</Chip>}
                    {actions.map((a) => (
                      <Chip key={a.id} tone="link">
                        Action {a.ref}
                      </Chip>
                    ))}
                    {(c.level === "Underlying" || c.level === "Root") && actions.length === 0 && <Chip tone="soon">No action yet</Chip>}
                    {c.parent && <Chip>Leads up to {c.parent}</Chip>}
                  </span>
                  {personOnly && <span className="mt-1 block text-sm font-semibold text-late">{personOnly}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {open && <CauseDialog props={props} row={open.row} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

export function CauseDialog({
  props,
  row,
  preset,
  fromChain,
  onClose,
}: {
  props: StageProps;
  row?: CauseRow;
  preset?: FormValues;
  /** The five-whys chain the cause comes from: its cause ref is set too. */
  fromChain?: AnalysisRow;
  onClose: () => void;
}) {
  const { ctx, editable, save } = props;
  const parents = causesInOrder(ctx).filter((c) => c.ref !== row?.ref);
  const render = (args: FieldRenderArgs) => {
    if (args.spec.key === "ParentCause") {
      return (
        <NativeSelect
          id={args.id}
          aria-labelledby={`${args.id}-label`}
          value={typeof args.value === "string" ? args.value : ""}
          disabled={args.disabled}
          onChange={(e) => args.onChange(e.target.value)}
          className="h-11 w-full text-base"
        >
          <NativeSelectOption value="">None</NativeSelectOption>
          {parents.map((c) => (
            <NativeSelectOption key={c.ref} value={c.ref}>
              {`${c.ref} ${c.level ?? ""}: ${shortText(c.statement, 50) ?? ""}`}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      );
    }
    return refRender({ EvidenceRefs: evidenceRefOptions(ctx, true) })(args);
  };
  return (
    <RecordDialog
      title={row ? `${row.level ?? "Cause"} cause, ${row.ref}` : "Add a cause"}
      description={
        row
          ? "Every cause needs an evidence reference."
          : "Numbered C-01, C-02. Each cause must be supported by evidence and be something the Company can change."
      }
      specs={CAUSE_COLUMNS}
      raw={row?.raw}
      preset={preset}
      editable={editable}
      render={render}
      validate={(values): Record<string, string> => {
        const problem = rootCauseProblem(values.CauseLevel as string, (values.CauseStatement as string) ?? "");
        return problem ? { CauseStatement: problem } : {};
      }}
      onSave={(payload) =>
        save(
          row ? `Saved ${row.ref}` : "Added the cause",
          async () => {
            if (row) return updateCause(row.id, payload);
            const ref = await createCause(ctx.incident, payload);
            if (fromChain) await updateAnalysisRow(fromChain.id, { CauseRef: ref });
            return ref;
          },
          fromChain ? ["causes", "analysis"] : ["causes"],
        )
      }
      onRemove={row ? () => save(`Removed ${row.ref}`, () => removeCause(ctx, row.id, row.ref), ["causes"]) : undefined}
      removeConfirm={{ title: `Remove ${row?.ref}?`, description: "It comes out of the cause register. An action linked to it must be changed first." }}
      onClose={onClose}
    />
  );
}

// ---------------------------------------------------------------- individual actions and hypotheses (F8 Parts G and I)

export function IndividualSection({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const [open, setOpen] = useState<AnalysisOpen | undefined>(undefined);
  return (
    <div>
      <SubHeading source="F8 Part G">Individual actions, by role</SubHeading>
      <p className="mb-3 text-quiet">
        Record the role, never the name. The HSE Lead refers conduct concerns; no conclusion about conduct goes in these papers beyond the facts.
      </p>
      <RecordTable
        rows={analysisOf(ctx, A_INDIVIDUAL)}
        nameLabel="Role (not name) and action"
        name={(r) => r.factor ?? r.ref}
        caption="Individual actions"
        columns={[
          { label: "Intended outcome?", render: (r) => rawText(r.raw, "AsPlanned") },
          { label: "Knew the risk?", render: (r) => rawText(r.raw, "AsDone") },
          { label: "Would peers have done the same?", render: (r) => rawText(r.raw, "Difference") },
          { label: "Type", render: (r) => r.finding ?? "" },
          { label: "System factors", render: (r) => r.reason ?? "" },
        ]}
        onOpen={(row) => setOpen({ type: A_INDIVIDUAL, row })}
      />
      {editable && (
        <div className="mt-4">
          <AddButton onClick={() => setOpen({ type: A_INDIVIDUAL })}>Add a row</AddButton>
        </div>
      )}
      <SubHeading source="F8 Part I">Ideas considered and rejected</SubHeading>
      <RecordTable
        rows={analysisOf(ctx, A_HYPOTHESIS)}
        nameLabel="Hypothesis"
        name={(r) => r.factor ?? r.ref}
        caption="Hypotheses considered and rejected"
        columns={[
          { label: "Why considered", render: (r) => r.reason ?? "" },
          { label: "Evidence against (refs)", render: (r) => r.evidenceRefs ?? "" },
          { label: "Rejected by and date", render: (r) => rawText(r.raw, "ActionOwner") },
          { label: "Revisit if (trigger)", render: (r) => rawText(r.raw, "AsDone") },
        ]}
        onOpen={(row) => setOpen({ type: A_HYPOTHESIS, row })}
      />
      {editable && (
        <div className="mt-4">
          <AddButton onClick={() => setOpen({ type: A_HYPOTHESIS })}>Add a row</AddButton>
        </div>
      )}
      {open && <AnalysisDialog props={props} open={open} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

/** F2 section 9: risks to the investigation, kept as INV_Analysis rows. */
export function RisksList({ props }: { props: StageProps }) {
  const { ctx, editable } = props;
  const [open, setOpen] = useState<AnalysisOpen | undefined>(undefined);
  return (
    <div>
      <SubHeading source="F2">9 Assumptions, constraints and risks to the investigation</SubHeading>
      <RecordTable
        rows={analysisOf(ctx, A_RISK)}
        nameLabel="Risk or issue"
        name={(r) => r.factor ?? r.ref}
        caption="Risks to the investigation"
        columns={[
          { label: "Effect on the investigation", render: (r) => rawText(r.raw, "Difference") },
          { label: "Action or support needed", render: (r) => r.reason ?? "" },
          { label: "Owner and due date", render: (r) => rawText(r.raw, "ActionOwner") },
        ]}
        onOpen={(row) => setOpen({ type: A_RISK, row })}
        empty="None recorded. Add a risk or constraint that could affect the investigation, if there is one."
      />
      {editable && (
        <div className="mt-4">
          <AddButton onClick={() => setOpen({ type: A_RISK })}>Add a risk</AddButton>
        </div>
      )}
      {open && <AnalysisDialog props={props} open={open} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

// ---------------------------------------------------------------- decisions

export function DecisionTable({ decisions, empty }: { decisions: DecisionRow[]; empty: string }) {
  if (decisions.length === 0) return <p className="text-quiet">{empty}</p>;
  return (
    <table className="w-full text-left">
      <thead>
        <tr className="border-b border-line text-sm text-quiet">
          <th scope="col" className="py-2 pr-3 font-semibold">
            Decision
          </th>
          <th scope="col" className="py-2 pr-3 font-semibold">
            Detail
          </th>
          <th scope="col" className="hidden py-2 pr-3 font-semibold sm:table-cell">
            By
          </th>
          <th scope="col" className="py-2 font-semibold">
            When
          </th>
        </tr>
      </thead>
      <tbody>
        {decisions.map((d) => (
          <tr key={d.id} className="border-b border-line align-top">
            <td className="py-3 pr-3">{d.title || d.type}</td>
            <td className="py-3 pr-3 whitespace-pre-line">
              {[d.detail, d.outcome].filter(Boolean).join("\n")}
              <span className="mt-1 block text-sm text-quiet sm:hidden">{[d.signerName, d.signerRole].filter(Boolean).join(", ")}</span>
            </td>
            <td className="hidden py-3 pr-3 sm:table-cell">{[d.signerName, d.signerRole].filter(Boolean).join(", ")}</td>
            <td className="py-3">{d.signedAt ? formatDateTime(d.signedAt) : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Records an INV_Decisions row as the signed-in person. Decisions are never changed afterwards. */
export function DecisionDialog({
  props,
  type,
  title,
  detailLabel = "Detail and reason",
  optionsLabel,
  outcomeLabel,
  notifiedLabel,
  notifiedPreset,
  decisionTitle,
  autoDetail,
  autoOptions,
  saveLabel = "Record it",
  onClose,
}: {
  props: StageProps;
  type: string;
  title: string;
  detailLabel?: string;
  optionsLabel?: string;
  outcomeLabel?: string;
  notifiedLabel?: string;
  notifiedPreset?: string;
  decisionTitle?: string;
  /** Write the detail from the other boxes instead of asking for it. */
  autoDetail?: (notified: string) => string;
  /** Kept with the decision as it stood, such as the action counts at a review. */
  autoOptions?: string;
  saveLabel?: string;
  onClose: () => void;
}) {
  const { ctx, save, actor } = props;
  const uid = useId();
  const [detail, setDetail] = useState("");
  const [options, setOptions] = useState("");
  const [outcome, setOutcome] = useState("");
  const [notified, setNotified] = useState(notifiedPreset ?? "");
  const suggest = useSuggestions();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (!autoDetail && !detail.trim()) next.detail = "Fill this in.";
    if (notifiedLabel && !notified.trim()) next.notified = "Fill this in.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    const ok = await save(
      `Recorded ${decisionTitle ?? type}`,
      () =>
        createDecision(ctx.incident, actor, {
          type,
          title: decisionTitle,
          detail: autoDetail ? autoDetail(notified.trim()) : detail.trim(),
          options: autoOptions ?? (options.trim() || undefined),
          outcome: outcome.trim() || undefined,
          notifiedTo: notified.trim() || undefined,
        }),
      ["decisions"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-[18px] shadow-xl sm:max-w-lg">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">{title}</DialogTitle>
            <DialogDescription className="text-quiet">
              Recorded as {actor.name}, {actor.signerRole}, with today&apos;s date and time. It can&apos;t be changed once recorded; to correct it,
              record a new one.
            </DialogDescription>
          </DialogHeader>
          {notifiedLabel && (
            <div>
              <FieldLabel htmlFor={`${uid}-notified`} needed>
                {notifiedLabel}
              </FieldLabel>
              <Input
                id={`${uid}-notified`}
                list={`${uid}-notified-offered`}
                autoComplete="off"
                value={notified}
                maxLength={255}
                onChange={(e) => setNotified(e.target.value)}
                aria-invalid={!!errors.notified || undefined}
                aria-describedby={errors.notified ? `${uid}-notified-error` : undefined}
                className="h-11 text-base"
              />
              <OfferedList id={`${uid}-notified-offered`} values={suggest("NotifiedTo")} />
              <FieldError id={`${uid}-notified-error`}>{errors.notified}</FieldError>
            </div>
          )}
          {!autoDetail && (
            <div>
              <FieldLabel htmlFor={`${uid}-detail`} needed>
                {detailLabel}
              </FieldLabel>
              <Textarea
                id={`${uid}-detail`}
                rows={4}
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
                aria-invalid={!!errors.detail || undefined}
                aria-describedby={errors.detail ? `${uid}-detail-error` : undefined}
                className="text-base"
              />
              <FieldError id={`${uid}-detail-error`}>{errors.detail}</FieldError>
            </div>
          )}
          {optionsLabel && (
            <div>
              <FieldLabel htmlFor={`${uid}-options`}>{optionsLabel}</FieldLabel>
              <Textarea id={`${uid}-options`} rows={3} value={options} onChange={(e) => setOptions(e.target.value)} className="text-base" />
            </div>
          )}
          {outcomeLabel && (
            <div>
              <FieldLabel htmlFor={`${uid}-outcome`}>{outcomeLabel}</FieldLabel>
              <Input id={`${uid}-outcome`} value={outcome} maxLength={255} onChange={(e) => setOutcome(e.target.value)} className="h-11 text-base" />
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              {saveLabel}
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

// ---------------------------------------------------------------- quality gate (F8 Part J)

export function GateSection({ props }: { props: StageProps }) {
  const { ctx, access } = props;
  const [reviewing, setReviewing] = useState(false);
  const reviews = ctx.decisions
    .filter((d) => d.type === "Analysis reviewed")
    .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0));
  const canReview = access.role === "hse" && ctx.incident.status !== "Closed";
  return (
    <div>
      {canReview && (
        <Button type="button" variant="outline" onClick={() => setReviewing(true)} className="mb-3 h-11 rounded-[10px] font-semibold">
          Mark as reviewed
        </Button>
      )}
      {gateRows(ctx).map((row) => (
        <CheckRow key={row.key} row={row} props={props} />
      ))}
      <div className="mt-6">
        <DecisionTable decisions={reviews} empty="The HSE Lead hasn't reviewed the analysis yet." />
      </div>
      {reviewing && (
        <DecisionDialog
          props={props}
          type="Analysis reviewed"
          title="Review the analysis"
          saveLabel="Mark as reviewed"
          onClose={() => setReviewing(false)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- briefings (F14)

function directorsLine(ctx: EventCtx): string {
  return ctx.leads
    .filter((l) => l.active && ["Managing Director", "Technical Director"].includes(directorRole(l.role) ?? ""))
    .map((l) => `${l.name}, ${directorRole(l.role)}`)
    .join("; ");
}

/** F14 rows, all of them: at Level 2 the "Add a briefing" button shows them. */
function briefingRows(ctx: EventCtx): LibraryRow[] {
  return ctx.lib.rows.filter((r) => r.formNo === "F14" && r.appliesTo === "Briefing");
}

export function BriefingSection({ props }: { props: StageProps }) {
  const { ctx, access } = props;
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState(false);
  const briefings = briefingsOf(ctx);
  const target = briefingTarget(ctx);
  const canRecord = canRecordDecision(access, ctx.incident) && ctx.incident.status !== "Closed";
  const requested = ctx.decisions.filter((d) => d.type === "Decision requested");
  const next = briefings.length + 1;
  return (
    <div>
      {ctx.level === 3 && target && (
        <p className="mb-3 text-quiet">Level 3: the first briefing to the Managing Director and Technical Director is due within 5 working days, by {formatDay(target)}.</p>
      )}
      {canRecord && (
        <div className="mb-5 flex flex-wrap gap-3">
          <AddButton onClick={() => setAdding(true)}>{briefings.length ? "Add another briefing" : "Add a briefing"}</AddButton>
          <AddButton onClick={() => setAsking(true)}>Record a decision requested</AddButton>
        </div>
      )}
      {briefings.length === 0 && <p className="text-quiet">No briefing recorded yet.</p>}
      <div className="grid gap-8">
        {briefings.map((b) => (
          <BriefingCard key={b.id} props={props} briefing={b} />
        ))}
      </div>
      {requested.length > 0 && (
        <>
          <SubHeading source="F14 section 6">Decisions requested</SubHeading>
          <DecisionTable decisions={requested} empty="" />
        </>
      )}
      {adding && (
        <DecisionDialog
          props={props}
          type="Briefing"
          decisionTitle={`Briefing ${next}`}
          title={`Briefing ${next}`}
          notifiedLabel="Briefed to (names, roles)"
          notifiedPreset={directorsLine(ctx)}
          autoDetail={(to) => `Interim briefing and situation report ${next} (F14) to ${to}.`}
          saveLabel="Record the briefing"
          onClose={() => setAdding(false)}
        />
      )}
      {asking && (
        <DecisionDialog
          props={props}
          type="Decision requested"
          title="Record a decision requested"
          detailLabel="Decision needed"
          optionsLabel="Options"
          outcomeLabel="Recommended"
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}

function BriefingCard({ props, briefing }: { props: StageProps; briefing: DecisionRow }) {
  const { ctx } = props;
  const rows = briefingRows(ctx);
  const progress = briefingProgress(ctx);
  const kept = (row: LibraryRow): ReactNode => {
    switch (row.key) {
      case "F14-Q1":
        return `${briefing.title}${briefing.signedAt ? `, ${formatDateTime(briefing.signedAt)}` : ""}`;
      case "F14-Q2":
        return `By ${[briefing.signerName, briefing.signerRole].filter(Boolean).join(", ")}. To ${briefing.notifiedTo ?? "not recorded"}.`;
      case "F14-Q3":
        return ctx.incident.summary ?? <NotSet />;
      case "F14-Q6":
        return ctx.incident.interimControls ?? <NotSet />;
      default: {
        const p = progress[row.key];
        return p ? progressText(p) : <NotSet />;
      }
    }
  };
  let section = "";
  return (
    <article aria-labelledby={`briefing-${briefing.id}`} className="rounded-[18px] border border-line p-5">
      <h3 id={`briefing-${briefing.id}`} className="text-[22px] leading-tight">
        {briefing.title}
      </h3>
      <p className="text-quiet">
        {briefing.signedAt ? formatDateTime(briefing.signedAt) : ""}. To {briefing.notifiedTo}
      </p>
      {rows.map((row) => {
        const heading = row.section !== section ? row.section : undefined;
        section = row.section ?? "";
        const isText = !row.autoRule;
        return (
          <div key={row.key}>
            {heading && <h4 className="mt-6 mb-1 text-[18px]">{heading}</h4>}
            {isText ? <TextQuestion row={row} props={props} parentRef={briefing.title} /> : <KeptQuestion row={row} value={kept(row)} />}
          </div>
        );
      })}
      <p className="mt-4 text-sm text-quiet">
        Notifications, risks to the investigation and decisions requested are filled into the F14 form from the event&apos;s lists.
      </p>
    </article>
  );
}

/** At Level 2 a briefing is only given if the Technical Director asks. */
export function AddBriefingPrompt({ props, onAdded }: { props: StageProps; onAdded: () => void }) {
  const { ctx, access } = props;
  const [adding, setAdding] = useState(false);
  if (!canRecordDecision(access, ctx.incident) || ctx.incident.status === "Closed") return null;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-3 border-b border-line pb-5">
      <Button type="button" variant="outline" onClick={() => setAdding(true)} className="h-10 rounded-[10px] font-semibold">
        Add a briefing
      </Button>
      <span className="text-sm text-quiet">Only if the Technical Director asks.</span>
      {adding && (
        <DecisionDialog
          props={props}
          type="Briefing"
          decisionTitle="Briefing 1"
          title="Briefing 1"
          notifiedLabel="Briefed to (names, roles)"
          notifiedPreset={directorsLine(ctx)}
          autoDetail={(to) => `Interim briefing and situation report 1 (F14) to ${to}.`}
          saveLabel="Record the briefing"
          onClose={() => {
            setAdding(false);
            onAdded();
          }}
        />
      )}
    </div>
  );
}
