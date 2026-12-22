import { useId, useState } from "react";
import { CheckIcon, Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FieldLabel } from "@/components/fields";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/dates";
import { setLevel, updateIncident } from "@/lib/mutations";
import { canSetLevel } from "@/lib/queries";
import {
  answerValue,
  leadRecordFor,
  LEVELS,
  LIKELIHOODS,
  reportDays,
  riskBand,
  SEVERITIES,
  stageRows,
  suggestedLevel,
} from "@/lib/rules";
import {
  ChoiceQuestion,
  IncidentText,
  SubHeading,
  type StageProps,
} from "@/components/event/shared";

const BAND_CLASS: Record<string, string> = {
  low: "bg-risk-low",
  medium: "bg-risk-medium",
  high: "bg-risk-high",
  "very high": "bg-risk-very-high",
};

export function LevelSection({ props }: { props: StageProps }) {
  const { ctx, editable, save, access } = props;
  const incident = ctx.incident;
  const f01 = stageRows(ctx, "F01");
  const tRows = f01.filter((r) => /^F01-T\d$/.test(r.key));
  const q13 = f01.find((r) => r.key === "F01-Q13");
  const q14 = f01.find((r) => r.key === "F01-Q14");
  const q15 = f01.find((r) => r.key === "F01-Q15");
  const [pendingIndicators, setPendingIndicators] = useState<string[] | undefined>(undefined);
  const [levelTarget, setLevelTarget] = useState<1 | 2 | 3 | undefined>(undefined);
  const indicators = pendingIndicators ?? incident.indicators;
  const suggestion = suggestedLevel(indicators, answerValue(ctx, "F01-T5"));
  const mayPick = editable && pendingIndicators === undefined;

  async function toggle(indicator: string, on: boolean) {
    const order = LEVELS.flatMap((l) => l.indicators);
    const next = order.filter((i) => (i === indicator ? on : indicators.includes(i)));
    const extra = incident.indicators.filter((i) => !order.includes(i));
    setPendingIndicators(next);
    await save(
      "Saved the level indicators",
      () => updateIncident(incident, { LevelIndicators: [...next, ...extra].join("\n") }),
      ["incident"],
    );
    setPendingIndicators(undefined);
  }

  return (
    <div>
      <p className="mb-4 text-quiet">Pick everything that applies. The HSE Lead sets the level.</p>
      <div className="grid gap-3 lg:grid-cols-[1fr_1fr_1.7fr]">
        {LEVELS.map((def) => {
          const current = ctx.level === def.level;
          const days = reportDays(ctx.lib, def.level);
          return (
            <fieldset
              key={def.level}
              className={cn(
                "flex flex-col rounded-[14px] p-4",
                current ? "border-2 border-link bg-white" : "border border-line bg-white",
              )}
            >
              <legend className="sr-only">
                Level {def.level} {def.name} indicators{current ? ", the event's level" : ""}
              </legend>
              <div className="flex items-start justify-between gap-2">
                <p className="font-heading text-[20px] leading-tight" aria-hidden="true">
                  {def.level} {def.name}
                </p>
                {current && (
                  <span className="rounded-md bg-risk-low px-2 py-0.5 text-sm font-semibold text-band">Set</span>
                )}
              </div>
              {days !== undefined && <p className="mb-3 text-sm text-quiet">Report in {days} working days</p>}
              <div className={cn("grid gap-x-4 gap-y-2.5", def.level === 3 && "sm:grid-cols-2")}>
                {def.indicators.map((indicator) => {
                  const id = `ind-${def.level}-${indicator.replace(/\W+/g, "-")}`;
                  const checked = indicators.includes(indicator);
                  return (
                    <div key={indicator} className="flex items-start gap-2.5">
                      <Checkbox
                        id={id}
                        checked={checked}
                        disabled={!mayPick}
                        onCheckedChange={(v) => void toggle(indicator, v === true)}
                        className="mt-0.5 size-5"
                      />
                      <label htmlFor={id} className={cn("leading-snug", checked && "font-semibold")}>
                        {indicator}
                      </label>
                    </div>
                  );
                })}
              </div>
              {!current && canSetLevel(access) && (
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4 h-10 justify-start rounded-[10px] font-semibold"
                  onClick={() => setLevelTarget(def.level)}
                >
                  Set Level {def.level}
                </Button>
              )}
            </fieldset>
          );
        })}
      </div>
      <div className="mt-3 min-h-6" aria-live="polite">
        {pendingIndicators !== undefined && (
          <span className="inline-flex items-center gap-2 text-sm text-quiet">
            <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> Saving the indicators
          </span>
        )}
        {pendingIndicators === undefined && suggestion !== undefined && suggestion > ctx.level && (
          <p className="rounded-[10px] bg-soon-bg px-3 py-2 font-semibold text-soon">
            The indicators suggest Level {suggestion}. The event is at Level {ctx.level}.
          </p>
        )}
        {pendingIndicators === undefined && suggestion !== undefined && suggestion <= ctx.level && (
          <p className="text-sm text-quiet">The indicators suggest Level {suggestion}.</p>
        )}
      </div>

      <SubHeading>Outcome</SubHeading>
      <div className="grid gap-x-6 md:grid-cols-2">
        {q13 && <IncidentText field="ActualOutcome" label={q13.prompt} guidance={q13.guidance} props={props} />}
        {q14 && <IncidentText field="WorstCredible" label={q14.prompt} guidance={q14.guidance} props={props} />}
      </div>

      {q15 && (
        <>
          <SubHeading>{q15.prompt}</SubHeading>
          {q15.guidance && <p className="-mt-2 mb-3 text-sm text-quiet whitespace-pre-line">{q15.guidance}</p>}
          <RiskGrid props={props} />
          <IncidentText field="RecurrenceReason" label="Why that likelihood" props={props} />
        </>
      )}

      {tRows.length > 0 && (
        <>
          <SubHeading source={`F1 ${tRows[0].section ?? ""}`}>Reasons to raise the level</SubHeading>
          {tRows.map((row) => (
            <ChoiceQuestion key={row.key} row={row} props={props} />
          ))}
        </>
      )}

      <DecisionLog props={props} />

      {levelTarget !== undefined && (
        <SetLevelDialog
          props={props}
          level={levelTarget}
          suggestion={suggestion}
          onClose={() => setLevelTarget(undefined)}
        />
      )}
    </div>
  );
}

function RiskGrid({ props }: { props: StageProps }) {
  const { ctx, editable, save } = props;
  const incident = ctx.incident;
  const [pending, setPending] = useState<{ l: number; s: number } | undefined>(undefined);
  const likelihood = pending?.l ?? incident.likelihood;
  const severity = pending?.s ?? incident.severity;

  async function pick(l: number, s: number) {
    if (!editable || pending) return;
    setPending({ l, s });
    await save(
      "Saved the risk score",
      () => updateIncident(incident, { Likelihood: l, Severity: s, RiskScore: l * s }),
      ["incident"],
    );
    setPending(undefined);
  }

  const status =
    likelihood && severity
      ? `Likelihood: ${LIKELIHOODS[likelihood - 1]} (${likelihood}). Severity: ${SEVERITIES[severity - 1]} (${severity}). Risk score ${likelihood * severity}, ${riskBand(likelihood * severity)}.`
      : likelihood
        ? `Likelihood is recorded as ${LIKELIHOODS[likelihood - 1].toLowerCase()}. Severity is not recorded.`
        : severity
          ? `Severity is recorded as ${SEVERITIES[severity - 1].toLowerCase()}. Likelihood is not recorded.`
          : "Not scored yet.";

  return (
    <div className="mb-2">
      <div className="overflow-x-auto pb-1">
        <table className="border-separate border-spacing-1 sm:border-spacing-1.5">
          <caption className="caption-top pb-1 text-left text-sm text-quiet">
            Severity of worst credible outcome (1 minor to 5 catastrophic), by likelihood of recurrence (1 rare to 5 almost certain)
          </caption>
          <thead>
            <tr>
              <td />
              {SEVERITIES.map((s, i) => (
                <th
                  key={s}
                  scope="col"
                  className={cn("px-1 pb-1 text-center text-xs font-normal text-quiet sm:text-sm", severity === i + 1 && "font-bold text-ink")}
                >
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[5, 4, 3, 2, 1].map((l) => (
              <tr key={l}>
                <th
                  scope="row"
                  className={cn("pr-2 text-left text-xs font-normal whitespace-nowrap text-quiet sm:text-sm", likelihood === l && "font-bold text-ink")}
                >
                  {LIKELIHOODS[l - 1]}
                </th>
                {[1, 2, 3, 4, 5].map((s) => {
                  const score = l * s;
                  const band = riskBand(score);
                  const on = likelihood === l && severity === s;
                  return (
                    <td key={s} className="p-0">
                      <button
                        type="button"
                        disabled={!editable || pending !== undefined}
                        aria-pressed={on}
                        aria-label={`Likelihood ${LIKELIHOODS[l - 1]}, severity ${SEVERITIES[s - 1]}: score ${score}, ${band}`}
                        onClick={() => void pick(l, s)}
                        className={cn(
                          "risk-cell relative grid h-10 w-12 place-items-center rounded-[8px] font-heading text-lg text-ink sm:h-12 sm:w-[86px]",
                          BAND_CLASS[band],
                          on ? "outline-[3px] outline-offset-0 outline-ink outline-solid" : "hover:brightness-95",
                          "focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-link disabled:cursor-default",
                        )}
                      >
                        {score}
                        {on && <CheckIcon className="absolute top-1 right-1 size-3.5" strokeWidth={3} aria-hidden="true" />}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-quiet" aria-live="polite">
        {pending ? "Saving the risk score" : status}
      </p>
    </div>
  );
}

function DecisionLog({ props }: { props: StageProps }) {
  const decisions = [...props.ctx.decisions].sort(
    (a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0) || a.id - b.id,
  );
  return (
    <div className="mt-8">
      <h3 className="mb-2 text-[20px]">Decision log</h3>
      {decisions.length === 0 ? (
        <p className="text-quiet">No decisions recorded yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <Table className="text-[15px]">
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="text-quiet">Decision</TableHead>
                <TableHead scope="col" className="text-quiet">Detail</TableHead>
                <TableHead scope="col" className="text-quiet">By</TableHead>
                <TableHead scope="col" className="text-quiet">When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {decisions.map((d) => (
                <TableRow key={d.id}>
                  <TableHead scope="row" className="align-top font-normal whitespace-normal text-ink">
                    {d.type ?? d.title}
                  </TableHead>
                  <TableCell className="min-w-56 align-top whitespace-pre-line">{d.detail ?? ""}</TableCell>
                  <TableCell className="min-w-36 align-top whitespace-normal">
                    {[d.signerName, d.signerRole].filter(Boolean).join(", ")}
                  </TableCell>
                  <TableCell className="align-top whitespace-nowrap">{d.signedAt ? formatDateTime(d.signedAt) : ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

function SetLevelDialog({
  props,
  level,
  suggestion,
  onClose,
}: {
  props: StageProps;
  level: 1 | 2 | 3;
  suggestion?: number;
  onClose: () => void;
}) {
  const { ctx, save, actor } = props;
  const id = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const days = reportDays(ctx.lib, level);
  const lead = leadRecordFor(ctx.leads, ctx.incident.leadEmail);
  const leadShort = lead && lead.approvedToLevel < level;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!reason.trim()) {
      setError("Give the reason for the change.");
      document.getElementById(`${id}-reason`)?.focus();
      return;
    }
    setBusy(true);
    const ok = await save(`Set Level ${level}`, () => setLevel(ctx, level, reason.trim(), actor));
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-[18px] shadow-xl sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">Set Level {level}</DialogTitle>
            <DialogDescription className="text-quiet">
              {days !== undefined ? `Report in ${days} working days from the report date. ` : ""}
              Every deadline is worked out again. Nothing already entered is deleted.
            </DialogDescription>
          </DialogHeader>
          {suggestion !== undefined && level < suggestion && (
            <p className="rounded-[10px] bg-soon-bg px-3 py-2 font-semibold text-soon">
              Level {level} is below the suggested Level {suggestion}.
            </p>
          )}
          {leadShort && (
            <p className="rounded-[10px] bg-late-bg px-3 py-2 font-semibold text-late">
              {lead!.name} is approved to lead up to Level {lead!.approvedToLevel}. Appoint a lead approved to Level {level}.
            </p>
          )}
          <div>
            <FieldLabel htmlFor={`${id}-reason`} needed>
              Reason
            </FieldLabel>
            <Textarea
              id={`${id}-reason`}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={!!error || undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              className="text-base"
            />
            <FieldError id={`${id}-error`}>{error}</FieldError>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Set Level {level}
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
