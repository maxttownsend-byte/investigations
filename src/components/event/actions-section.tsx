// Stage 5, Actions: F9 Part A (actions), Part B (tracking), Part C (coverage),
// Part D (wider learning) and Part F (reviews by the Technical Director).
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ChoiceButtons } from "@/components/fields";
import { SubHeading, type StageProps } from "@/components/event/shared";
import { CheckRow } from "@/components/event/stage-checks";
import { AddButton, RecordDialog, RefPicker, type FieldRenderArgs } from "@/components/event/records-ui";
import { DecisionDialog, DecisionTable } from "@/components/event/analysis-sections";
import { causeRefOptions } from "@/lib/refs";
import { cn } from "@/lib/utils";
import { addDays, addMonths, dayDiff, formatDay, parseDayValue, plural, type DayKey } from "@/lib/dates";
import type { ActionRow } from "@/lib/model";
import { createAction, removeAction, updateAction } from "@/lib/mutations";
import { canRecordDecision } from "@/lib/queries";
import {
  ACTION_COLUMNS,
  DUE_DAYS,
  HIERARCHY,
  HIERARCHY_STRENGTH,
  isBlank,
  strongControl,
  type ColumnSpec,
  type FormValues,
} from "@/lib/records";
import {
  ACTION_CLOSED,
  actionDue,
  actionLate,
  allAdminOrPpe,
  byRef,
  coverageOf,
  learningRows,
  type EventCtx,
} from "@/lib/rules";

// ---------------------------------------------------------------- small pieces shared with the action log

/** Five steps: eliminate fills all five, PPE one. */
export function StrengthBar({ hierarchy }: { hierarchy?: string }) {
  const filled = HIERARCHY_STRENGTH[hierarchy ?? ""] ?? 0;
  if (!hierarchy) return <span className="text-sm text-quiet">No hierarchy of control yet</span>;
  return (
    <span className="mt-1 flex items-end gap-1.5 text-sm text-quiet">
      <span aria-hidden="true" className="flex items-end gap-[3px]">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className={cn("inline-block w-[10px] rounded-[2px]", i < filled ? "bg-[#B4673A]" : "bg-[#D5DEE3]")} style={{ height: 6 + i * 2 }} />
        ))}
      </span>
      <span>
        {hierarchy}, {strongControl(hierarchy) ? "strong" : "weak"} control
      </span>
    </span>
  );
}

/** The due date with what is left: days to go, days late, or closed. */
export function DueCell({ row, today }: { row: ActionRow; today: DayKey }) {
  const due = actionDue(row);
  if (row.status === ACTION_CLOSED) {
    return (
      <span className="flex flex-wrap items-center gap-2">
        <span className="rounded-[6px] bg-[#DCEFF9] px-2 py-0.5 text-sm font-semibold text-link">Closed</span>
        <span>{row.closedAt ? formatDay(row.closedAt) : due ? formatDay(due) : ""}</span>
      </span>
    );
  }
  if (!due) return <span className="text-quiet">No due date</span>;
  const days = dayDiff(today, due);
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span>{formatDay(due)}</span>
      <span
        className={cn(
          "rounded-[6px] px-2 py-0.5 text-sm font-semibold",
          days < 0 ? "bg-late-bg text-late" : days === 0 ? "bg-soon-bg text-soon" : "bg-soft text-ink",
        )}
      >
        {days < 0 ? `${plural(-days, "day")} late` : days === 0 ? "Today" : plural(days, "day")}
      </span>
      {row.revisedDue && <span className="text-sm text-quiet">Revised</span>}
    </span>
  );
}

// ---------------------------------------------------------------- actions (F9 Parts A to C)

export function ActionsSection({ props }: { props: StageProps }) {
  const { ctx, editable, access, actor } = props;
  const [open, setOpen] = useState<{ row?: ActionRow; causeRef?: string } | undefined>(undefined);
  const [reviewing, setReviewing] = useState(false);
  const actions = [...ctx.actions].sort(byRef);
  const coverage = coverageOf(ctx);
  const reviews = ctx.decisions.filter((d) => d.type === "Action review");
  const canReview = canRecordDecision(access, ctx.incident) && ctx.incident.status !== "Closed";
  const isTd = actor.signerRole === "Technical Director";
  const late = actions.filter((a) => actionLate(a, ctx.today)).length;
  const snapshot = `Open actions ${actions.filter((a) => a.status !== ACTION_CLOSED).length}; overdue ${late}; closed ${
    actions.filter((a) => a.status === ACTION_CLOSED).length
  }`;

  return (
    <div>
      {(editable || canReview) && (
        <div className="mb-5 flex flex-wrap gap-3">
          {editable && <AddButton onClick={() => setOpen({})}>Add an action</AddButton>}
          {canReview && (
            <Button type="button" variant="outline" onClick={() => setReviewing(true)} className="h-11 rounded-[10px] text-base font-semibold">
              {isTd ? "Record a Technical Director review" : "Record an action review"}
            </Button>
          )}
        </div>
      )}

      {(coverage.uncovered.length > 0 || coverage.unlinked.length > 0) && (
        <div className="mb-5 rounded-[12px] bg-soon-bg px-4 py-3 text-soon">
          <p className="font-semibold">Every underlying and root cause needs an action, and every action needs a cause.</p>
          <ul className="mt-2 grid gap-2">
            {coverage.uncovered.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  {c.level} cause {c.ref} has no action.
                </span>
                {editable && (
                  <button type="button" onClick={() => setOpen({ causeRef: c.ref })} className="font-semibold underline underline-offset-4">
                    Add an action for {c.ref}
                  </button>
                )}
              </li>
            ))}
            {coverage.unlinked.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>{a.ref} isn&apos;t linked to a cause in the register.</span>
                <button type="button" onClick={() => setOpen({ row: a })} className="font-semibold underline underline-offset-4">
                  Open {a.ref}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {allAdminOrPpe(ctx) && (
        <p className="mb-5 rounded-[12px] bg-soon-bg px-4 py-3 font-semibold text-soon">
          Every action is Admin or PPE. Strong controls come first: eliminate, substitute, engineer.
        </p>
      )}

      {actions.length === 0 ? (
        <p className="text-quiet">No actions yet.</p>
      ) : (
        <ActionTable actions={actions} today={ctx.today} onOpen={(row) => setOpen({ row })} />
      )}

      {reviews.length > 0 && (
        <>
          <SubHeading source="F9 Part F">Action reviews</SubHeading>
          <DecisionTable decisions={reviews} empty="" />
        </>
      )}

      {open && <ActionDialog props={props} row={open.row} causeRef={open.causeRef} onClose={() => setOpen(undefined)} />}
      {reviewing && (
        <DecisionDialog
          props={props}
          type="Action review"
          title={isTd ? "Technical Director review" : "Action review"}
          detailLabel="Decisions"
          outcomeLabel="Resource issues raised"
          autoOptions={snapshot}
          saveLabel="Record the review"
          onClose={() => setReviewing(false)}
        />
      )}
    </div>
  );
}

export function ActionTable({
  actions,
  today,
  onOpen,
  eventCell,
}: {
  actions: ActionRow[];
  today: DayKey;
  onOpen?: (row: ActionRow) => void;
  /** The action log adds the event each action belongs to. */
  eventCell?: (row: ActionRow) => ReactNode;
}) {
  const refCell = (row: ActionRow) =>
    onOpen ? (
      <button
        type="button"
        onClick={() => onOpen(row)}
        className="font-semibold text-link underline underline-offset-4 outline-none hover:text-band focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {row.ref}
      </button>
    ) : (
      <span>{row.ref}</span>
    );
  return (
    <>
      <table className="hidden w-full text-left md:table">
        <thead>
          <tr className="border-b border-line text-sm text-quiet">
            {eventCell && (
              <th scope="col" className="py-2 pr-3 font-semibold">
                Event
              </th>
            )}
            <th scope="col" className="py-2 pr-3 font-semibold">
              Ref
            </th>
            <th scope="col" className="py-2 pr-3 font-semibold">
              Action
            </th>
            <th scope="col" className="py-2 pr-3 font-semibold">
              Priority
            </th>
            <th scope="col" className="py-2 pr-3 font-semibold">
              Owner
            </th>
            <th scope="col" className="py-2 font-semibold">
              Due
            </th>
          </tr>
        </thead>
        <tbody>
          {actions.map((row) => (
            <tr key={row.id} className="border-b border-line align-top">
              {eventCell && <td className="py-3 pr-3">{eventCell(row)}</td>}
              <td className="py-3 pr-3">{refCell(row)}</td>
              <td className="py-3 pr-3">
                <span className="block whitespace-pre-line text-ink">{row.text ?? "No action text yet"}</span>
                <StrengthBar hierarchy={row.hierarchy} />
              </td>
              <td className="py-3 pr-3">{row.priority ?? ""}</td>
              <td className="py-3 pr-3">{row.owner ?? <span className="text-quiet">No owner yet</span>}</td>
              <td className="py-3">
                <DueCell row={row} today={today} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="grid gap-3 md:hidden">
        {actions.map((row) => (
          <li key={row.id} className="grid gap-1.5 rounded-[14px] border border-line bg-white p-4">
            <span className="flex flex-wrap items-center gap-x-3">
              {eventCell?.(row)}
              {refCell(row)}
              <span className="text-quiet">{row.priority}</span>
            </span>
            <span className="whitespace-pre-line text-ink">{row.text ?? "No action text yet"}</span>
            <StrengthBar hierarchy={row.hierarchy} />
            <span className="text-quiet">{row.owner ?? "No owner yet"}</span>
            <DueCell row={row} today={today} />
          </li>
        ))}
      </ul>
    </>
  );
}

const TRACKING = ["ProgressNotes", "RevisedDue", "RevisedReason", "ClosedAt", "ClosureEvidence"];

function ownerNames(ctx: EventCtx): string[] {
  const names = [...ctx.people.map((p) => p.name), ...ctx.leads.filter((l) => l.active).map((l) => l.name)];
  return [...new Set(names.map((n) => n.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function ActionDialog({
  props,
  row,
  causeRef,
  onClose,
}: {
  props: StageProps;
  row?: ActionRow;
  causeRef?: string;
  onClose: () => void;
}) {
  const { ctx, editable, save, actor } = props;
  const today = ctx.today;
  const specs: ColumnSpec[] = row ? ACTION_COLUMNS : ACTION_COLUMNS.filter((c) => !TRACKING.includes(c.key));
  const isTd = actor.signerRole === "Technical Director";
  const names = ownerNames(ctx);
  const listId = `owners-${row?.id ?? "new"}`;
  const late = row ? actionLate(row, today) : false;
  const escalatedAt = parseDayValue(row?.raw.EscalatedAt);

  const render = (args: FieldRenderArgs): ReactNode | undefined => {
    const text = typeof args.value === "string" ? args.value : "";
    switch (args.spec.key) {
      case "CauseRefs": {
        const options = causeRefOptions(ctx);
        return options.length === 0 ? (
          <p className="text-quiet">There is no cause yet. Add the causes in Stage 4 first.</p>
        ) : (
          <RefPicker
            id={args.id}
            value={text}
            onChange={args.onChange}
            options={options}
            allowOther={false}
            disabled={args.disabled}
            invalid={!!args.error}
            labelledBy={`${args.id}-label`}
            describedBy={args.error ? `${args.id}-error` : undefined}
          />
        );
      }
      case "Hierarchy":
        return (
          <div id={args.id} tabIndex={-1} className="outline-none">
            <ChoiceButtons options={[...HIERARCHY]} value={text || undefined} onChange={args.onChange} disabled={args.disabled} label={args.spec.label} />
            <p className="mt-1.5 text-sm text-quiet">Strong controls first: eliminate, substitute, engineer.</p>
          </div>
        );
      case "OwnerName":
        return (
          <>
            <Input
              id={args.id}
              list={listId}
              value={text}
              maxLength={255}
              disabled={args.disabled}
              onChange={(e) => args.onChange(e.target.value)}
              aria-labelledby={`${args.id}-label`}
              aria-invalid={!!args.error || undefined}
              aria-describedby={args.error ? `${args.id}-error` : undefined}
              className="h-11 text-base"
            />
            <datalist id={listId}>
              {names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </>
        );
      case "ResourceApproval":
        return (
          <div className="grid gap-2">
            <Input
              id={args.id}
              value={text}
              maxLength={255}
              disabled={args.disabled}
              onChange={(e) => args.onChange(e.target.value)}
              aria-labelledby={`${args.id}-label`}
              className="h-11 text-base"
            />
            {isTd && !args.disabled && (
              <Button
                type="button"
                variant="outline"
                onClick={() => args.onChange(`${actor.name}, ${formatDay(today)}`)}
                className="h-10 justify-self-start rounded-[10px] font-semibold"
              >
                Approve as Technical Director
              </Button>
            )}
          </div>
        );
      default:
        return undefined;
    }
  };

  return (
    <RecordDialog
      title={row ? `Action ${row.ref}` : "Add an action"}
      description={
        row
          ? [
              late ? "This action is late." : undefined,
              escalatedAt ? `Escalated to the Managing Director on ${formatDay(escalatedAt)}.` : undefined,
              row.checkDue ? `Effectiveness check due ${formatDay(row.checkDue)}.` : undefined,
            ]
              .filter(Boolean)
              .join(" ") || undefined
          : "Numbered A-01, A-02. The due date follows the priority: 30 days for High, 60 for Medium, 90 for Low."
      }
      specs={specs}
      raw={row?.raw}
      preset={row ? undefined : { ActionStatus: "Open", CauseRefs: causeRef ?? "" }}
      editable={editable}
      wide={["CauseRefs", "Hierarchy", "OwnerName"]}
      groups={[
        { keys: ["CauseRefs", "ActionText", "InterimOrPermanent", "ActionPriority", "Hierarchy", "DueDate", "CompletionEvidence", "ActionStatus"] },
        { title: "Owner and approval", keys: ["OwnerName", "OwnerEmail", "ManagerAgreed", "ResourceApproval"] },
        { title: "Tracking and closure", keys: TRACKING },
      ]}
      hints={{ ResourceApproval: isTd ? undefined : "The Technical Director's name and the date." }}
      isNeeded={(spec, values) => {
        if (spec.needed) return true;
        const closed = values.ActionStatus === ACTION_CLOSED;
        if (closed && (spec.key === "ClosedAt" || spec.key === "ClosureEvidence")) return true;
        return spec.key === "RevisedReason" && !isBlank(values.RevisedDue);
      }}
      derive={(key, next, prev) => {
        const out: FormValues = { ...next };
        if (key === "ActionPriority") {
          const days = DUE_DAYS[next.ActionPriority as string];
          const previousDefault = DUE_DAYS[prev.ActionPriority as string];
          const due = (prev.DueDate as string) ?? "";
          if (days && (!due || (previousDefault && due === addDays(today, previousDefault)))) out.DueDate = addDays(today, days);
        }
        if (key === "ActionStatus") {
          if (next.ActionStatus === ACTION_CLOSED && isBlank(next.ClosedAt)) out.ClosedAt = today;
          if (next.ActionStatus !== ACTION_CLOSED && prev.ActionStatus === ACTION_CLOSED) out.ClosedAt = "";
        }
        return out;
      }}
      render={render}
      onSave={(payload, values) => {
        // The effectiveness check falls due three months after closing (filled by the app).
        const closed = values.ActionStatus === ACTION_CLOSED;
        const closedAt = typeof values.ClosedAt === "string" ? values.ClosedAt : "";
        if (closed && closedAt && (!row?.checkDue || "ClosedAt" in payload)) payload.CheckDue = addMonths(closedAt as DayKey, 3);
        if (!closed && row?.checkDue && !row.checkedAt) payload.CheckDue = null;
        return save(row ? `Saved ${row.ref}` : "Added the action", () => (row ? updateAction(row.id, payload) : createAction(ctx.incident, payload)), [
          "actions",
        ]);
      }}
      footer={(busy) =>
        row && late && !escalatedAt ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void save(`Escalated ${row.ref}`, () => updateAction(row.id, { EscalatedAt: today }), ["actions"]).then((ok) => ok && onClose())}
            className="h-11 rounded-[10px] px-5 text-base font-semibold"
          >
            Escalate to the Managing Director
          </Button>
        ) : null
      }
      onRemove={
        row && row.status === "Open" && !row.raw.ProgressNotes
          ? () => save(`Removed ${row.ref}`, () => removeAction(row.id, row.status), ["actions"])
          : undefined
      }
      removeConfirm={{ title: `Remove ${row?.ref}?`, description: "It comes out of the action log. Only an action still open with no progress can be removed." }}
      onClose={onClose}
    />
  );
}

// ---------------------------------------------------------------- wider learning (F9 Part D)

export function LearningSection({ props }: { props: StageProps }) {
  const rows = learningRows(props.ctx);
  if (rows.length === 0) return <p className="text-quiet">No wider learning checks at this level.</p>;
  return (
    <div>
      {rows.map((row) => (
        <CheckRow key={row.key} row={row} props={props} />
      ))}
    </div>
  );
}
