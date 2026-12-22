import { useId, useState, type FormEvent } from "react";
import { ExternalLinkIcon, Loader2Icon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChoiceButtons, FieldError, FieldLabel } from "@/components/fields";
import { Tone } from "@/components/brand";
import { formatDateTime, formatDay } from "@/lib/dates";
import type { LibraryRow } from "@/lib/model";
import { createDecision, updateIncident } from "@/lib/mutations";
import { makeEventFolder } from "@/lib/files";
import { displayPath, eventFolderPath, eventFolderUrl, FILE_SECTIONS, isEventFolder } from "@/lib/event-folder";
import { safeUrl } from "@/lib/safe-url";
import { PeopleGroupList } from "@/components/event/statements-section";
import { canRecordDecision } from "@/lib/queries";
import {
  answerKind,
  effectiveDue,
  groupBySection,
  stageOneChecks,
  stageOneDecisionTypes,
  stageRows,
} from "@/lib/rules";
import {
  ChoiceQuestion,
  IncidentText,
  KeptQuestion,
  SubHeading,
  TextQuestion,
  Wording,
  type StageProps,
} from "@/components/event/shared";
import { RisksList } from "@/components/event/analysis-sections";

export function InterimSection({ props }: { props: StageProps }) {
  const rows = stageRows(props.ctx, "F01").filter((r) => /^F01-C\d$/.test(r.key));
  return (
    <div>
      <IncidentText field="InterimControls" label="Interim controls in place (what, who, when)" props={props} />
      {rows.length > 0 && <SubHeading source="F1">{rows[0].section}</SubHeading>}
      {rows.map((row) => (
        <ChoiceQuestion key={row.key} row={row} props={props} />
      ))}
    </div>
  );
}

function QuestionByKind({ row, props }: { row: LibraryRow; props: StageProps }) {
  const kind = answerKind(row);
  if (kind === "choice") return <ChoiceQuestion row={row} props={props} />;
  if (kind === "text") return <TextQuestion row={row} props={props} />;
  if (row.key === "F02-Q13") return <SupportDecisions row={row} props={props} />;
  if (row.key === "F02-Q20") return <MilestonesKept row={row} props={props} />;
  return <KeptQuestion row={row} value={<span className="text-quiet">{row.autoRule}</span>} />;
}

/** The event's folder: the app makes it, so nobody pastes a link. */
function EventFolder({ props }: { props: StageProps }) {
  const { ctx, editable, save } = props;
  const ref = ctx.incident.ref;
  const made = isEventFolder(ctx.incident.folderLink, ref);
  const [busy, setBusy] = useState(false);
  async function make() {
    setBusy(true);
    await save(
      `Made the folder for ${ref}`,
      () => makeEventFolder(ctx.incident, (url) => updateIncident(ctx.incident, { FolderLink: url })),
      ["incident"],
    );
    setBusy(false);
  }
  return (
    <div className="mb-2">
      <p className="font-semibold text-ink">{displayPath(eventFolderPath(ref))}</p>
      {made ? (
        <>
          <p className="mt-1 text-sm text-quiet">
            Made by the app, with the {FILE_SECTIONS.length} file sections from F1 section 9. Photos and forms saved from the
            app go in it.
          </p>
          <a
            href={safeUrl(eventFolderUrl(ref))}
            target="_blank"
            rel="noreferrer noopener"
            className="mt-2 inline-flex items-center gap-1 font-semibold text-link underline underline-offset-4"
          >
            Open the folder <ExternalLinkIcon className="size-4" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-quiet">
            Not made yet. The app makes it, with the {FILE_SECTIONS.length} file sections from F1 section 9, and keeps its link.
          </p>
          {editable && (
            <Button type="button" onClick={() => void make()} disabled={busy} className="mt-3 h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Make the event folder
            </Button>
          )}
        </>
      )}
    </div>
  );
}

export function ScopeSection({ props }: { props: StageProps }) {
  const { ctx } = props;
  const groups = groupBySection(stageRows(ctx, "F02"));
  return (
    <div>
      <SubHeading>Investigation folder</SubHeading>
      <EventFolder props={props} />
      {groups.map((group, index) => (
        <div key={group.section}>
          <SubHeading source="F2">{group.section}</SubHeading>
          {group.rows.map((row) => (
            <QuestionByKind key={row.key} row={row} props={props} />
          ))}
          {index === 0 && (
            <>
              <PeopleGroupList
                props={props}
                heading="2 Boundaries and interfaces"
                groups={["Outside party", "Client", "Subcontractor"]}
                addAs="Outside party"
                empty="No client, subcontractor or outside party has been added."
              />
              <PeopleGroupList
                props={props}
                heading="3 Investigation team"
                groups={["Investigation team"]}
                addAs="Investigation team"
                empty="No one has been added to the investigation team."
              />
            </>
          )}
        </div>
      ))}
      <RisksList props={props} />
    </div>
  );
}

function MilestonesKept({ row, props }: { row: LibraryRow; props: StageProps }) {
  const milestones = props.ctx.plan
    .filter((p) => p.kind === "Milestone")
    .sort((a, b) => (a.milestoneNo ?? 0) - (b.milestoneNo ?? 0));
  return (
    <KeptQuestion
      row={row}
      value={
        milestones.length === 0 ? (
          <span className="text-quiet">No milestones yet</span>
        ) : (
          <ul className="space-y-0.5 text-sm">
            {milestones.map((m) => {
              const due = effectiveDue(m);
              return (
                <li key={m.id}>
                  {m.title}: {m.actualDate ? `done ${formatDay(m.actualDate)}` : due ? formatDay(due) : "dated later"}
                </li>
              );
            })}
          </ul>
        )
      }
    />
  );
}

function SupportDecisions({ row, props }: { row: LibraryRow; props: StageProps }) {
  const { ctx, access } = props;
  const [open, setOpen] = useState(false);
  const decisions = ctx.decisions
    .filter((d) => stageOneDecisionTypes().includes(d.type ?? ""))
    .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0));
  return (
    <div className="border-b border-line py-4">
      <Wording row={row} />
      {decisions.length === 0 ? (
        <p className="mt-2 text-quiet">No external support or legal advice decision recorded.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {decisions.map((d) => (
            <li key={d.id} className="rounded-[12px] bg-soft px-3 py-2">
              <p className="font-semibold">
                {d.type}
                {d.outcome ? `: ${d.outcome}` : ""}
              </p>
              {d.detail && <p className="whitespace-pre-line">{d.detail}</p>}
              <p className="text-sm text-quiet">
                {[d.signerName, d.signerRole].filter(Boolean).join(", ")}
                {d.signedAt ? `, ${formatDateTime(d.signedAt)}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
      {canRecordDecision(access, ctx.incident) && (
        <Button type="button" variant="outline" className="mt-3 rounded-[10px] font-semibold" onClick={() => setOpen(true)}>
          <PlusIcon aria-hidden="true" /> Record a decision
        </Button>
      )}
      {open && <SupportDecisionDialog row={row} props={props} onClose={() => setOpen(false)} />}
    </div>
  );
}

function SupportDecisionDialog({ row, props, onClose }: { row: LibraryRow; props: StageProps; onClose: () => void }) {
  const { ctx, save, actor } = props;
  const uid = useId();
  const [type, setType] = useState<string | undefined>(undefined);
  const [detail, setDetail] = useState("");
  const [outcome, setOutcome] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (!type) next.type = "Choose the kind of decision.";
    if (!detail.trim()) next.detail = "Give the decision and the reason.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    const ok = await save(`Recorded the ${type} decision`, () =>
      createDecision(ctx.incident, actor, { type: type!, detail: detail.trim(), outcome: outcome.trim() || undefined }),
      ["decisions"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-[18px] shadow-xl sm:max-w-lg">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">Record a decision</DialogTitle>
            <DialogDescription className="text-quiet">
              Recorded as {actor.name}, {actor.signerRole}. A decision can't be changed once recorded. To correct one, record a new decision that says which one it replaces.
            </DialogDescription>
          </DialogHeader>
          <div>
            <p className="mb-1.5 font-semibold">Kind of decision</p>
            <ChoiceButtons options={stageOneDecisionTypes()} value={type} onChange={setType} label="Kind of decision" />
            <FieldError id={`${uid}-type-error`}>{errors.type}</FieldError>
          </div>
          <div>
            <label htmlFor={`${uid}-detail`} className="mb-1.5 block">
              <Wording row={row} showKey={false} />
            </label>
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
          <div>
            <FieldLabel htmlFor={`${uid}-outcome`}>Outcome</FieldLabel>
            <Input id={`${uid}-outcome`} value={outcome} onChange={(e) => setOutcome(e.target.value)} maxLength={255} className="h-11 text-base" />
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Record the decision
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

export function ChecksSection({ props }: { props: StageProps }) {
  const checks = stageOneChecks(props.ctx);
  return (
    <div>
      <p className="mb-2 text-sm text-quiet">F15 Stage 1, worked out from the lists.</p>
      {checks.map((check) => (
        <div key={check.row.key} className="flex flex-col gap-2 border-b border-line py-3.5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <Wording row={check.row} />
            {check.row.autoRule && <p className="mt-1 text-sm text-quiet">Worked out: {check.row.autoRule}</p>}
            {!check.done && check.missing.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-sm text-ink">
                {check.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
          </div>
          <Tone tone={check.done ? "done" : "quiet"} className="self-start">
            {check.done ? "Done" : "Not yet"}
          </Tone>
        </div>
      ))}
    </div>
  );
}
