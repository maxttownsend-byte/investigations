// Stage 6, Report: F10 written once, checked by the people involved, saved as
// a version and signed by each role the level needs.
import { useId, useState, type FormEvent } from "react";
import { DownloadIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tone } from "@/components/brand";
import { FieldError, FieldLabel } from "@/components/fields";
import { ChoiceQuestion, IncidentText, KeptQuestion, NotSet, SubHeading, TextQuestion, type StageProps } from "@/components/event/shared";
import { AddButton } from "@/components/event/records-ui";
import { DecisionDialog, DecisionTable } from "@/components/event/analysis-sections";
import { useConfirm } from "@/hooks/use-confirm";
import { formatDateTime } from "@/lib/dates";
import type { LibraryRow } from "@/lib/model";
import { saveReportVersion, signReport } from "@/lib/mutations";
import { canRecordDecision, rolesICanSign } from "@/lib/queries";
import { buildForm, FORMS, saveFile } from "@/lib/forms/forms";
import {
  answerKind,
  groupBySection,
  hseSignBlock,
  methodsUsed,
  REPORT_FIELDS,
  reportRows,
  reportVersions,
  scopeFromF2,
  signOffState,
  type EventCtx,
} from "@/lib/rules";

const field = (key: (typeof REPORT_FIELDS)[number]["key"]) => REPORT_FIELDS.find((f) => f.key === key)!;

/** The F10 Word file, filled from what is saved now. */
export function DownloadReport({ ctx, label = "Download the report (F10)" }: { ctx: EventCtx; label?: string }) {
  const [busy, setBusy] = useState(false);
  async function run() {
    const def = FORMS.find((f) => f.code === "F10");
    if (!def || busy) return;
    setBusy(true);
    try {
      const file = await buildForm(def, ctx);
      saveFile(file.blob, file.name);
      toast.success("F10 is ready in your downloads.");
    } catch (error) {
      toast.error(error instanceof Error && error.message.startsWith("Couldn't") ? error.message : "Couldn't make the Word file. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button type="button" variant="outline" onClick={() => void run()} disabled={busy} className="h-11 rounded-[10px] font-semibold">
      {busy ? <Loader2Icon className="animate-spin" aria-hidden="true" /> : <DownloadIcon aria-hidden="true" />}
      {label}
    </Button>
  );
}

// ---------------------------------------------------------------- write the report

export function ReportSection({ props }: { props: StageProps }) {
  const { ctx } = props;
  const rows = reportRows(ctx);
  const typed = groupBySection(rows.filter((r) => answerKind(r) === "text"));
  const met = rows.filter((r) => answerKind(r) === "choice");
  const kept = (key: string) => ctx.lib.byKey.get(key);
  const scopeRow = kept("F10-Q6");
  const methodRow = kept("F10-Q7");
  const deep = ctx.level >= 2;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <DownloadReport ctx={ctx} />
        <span className="text-sm text-quiet">Everything else in F10 is filled from the earlier stages.</span>
      </div>

      <IncidentText field="ExecSummary" label={field("ExecSummary").label} guidance="One page at most." props={props} />

      {deep && (
        <>
          <SubHeading source="F10">3 Scope, method and limitations</SubHeading>
          {scopeRow && <KeptQuestion row={scopeRow} value={scopeFromF2(ctx) ?? <NotSet />} />}
          {methodRow && <KeptQuestion row={methodRow} value={methodsUsed(ctx) || <NotSet />} />}
        </>
      )}
      {typed.map((group) => (
        <div key={group.section}>
          {!(deep && group.section.startsWith("3 ")) && <SubHeading source="F10">{group.section}</SubHeading>}
          {group.rows.map((row) => (
            <TextQuestion key={row.key} row={row} props={props} />
          ))}
          {group.section.startsWith("5 ") && deep && (
            <>
              <SubHeading source="F10">6 Description of the event (facts only)</SubHeading>
              <IncidentText
                field="EventNarrative"
                label={field("EventNarrative").label}
                guidance="In plain language, with evidence references. The timeline (F7) is attached."
                props={props}
              />
            </>
          )}
        </div>
      ))}

      {met.length > 0 && (
        <>
          <SubHeading source="F10">12 Compliance check</SubHeading>
          {met.map((row) => (
            <ChoiceQuestion key={row.key} row={row} props={props} comment="Evidence and comment" />
          ))}
        </>
      )}

      <SubHeading source="F10">13 Conclusions</SubHeading>
      <IncidentText field="Conclusions" label={field("Conclusions").label} props={props} />
      <SubHeading source="F10">15 Lessons to share</SubHeading>
      <IncidentText
        field="Lessons"
        label={field("Lessons").label}
        guidance={ctx.lib.byKey.get("F11-Q4")?.guidance}
        props={props}
      />
    </div>
  );
}

// ---------------------------------------------------------------- factual accuracy check

export function AccuracySection({ props }: { props: StageProps }) {
  const { ctx, access } = props;
  const [open, setOpen] = useState(false);
  const checks = ctx.decisions
    .filter((d) => d.type === "Factual accuracy check")
    .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0));
  const canRecord = canRecordDecision(access, ctx.incident) && ctx.incident.status !== "Closed";
  return (
    <div>
      {canRecord && (
        <div className="mb-4">
          <AddButton onClick={() => setOpen(true)}>Record a factual accuracy check</AddButton>
        </div>
      )}
      <DecisionTable decisions={checks} empty="No factual accuracy check recorded yet." />
      {open && (
        <DecisionDialog
          props={props}
          type="Factual accuracy check"
          title="Factual accuracy check"
          notifiedLabel="Checked by (roles)"
          outcomeLabel="Sections shared"
          detailLabel="Comments received and how they were resolved"
          saveLabel="Record the check"
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- version and sign-off

export function SignOffSection({ props }: { props: StageProps }) {
  const { ctx, access, actor, save, editable } = props;
  const confirm = useConfirm();
  const so = signOffState(ctx);
  const versions = reportVersions(ctx);
  const [versioning, setVersioning] = useState(false);
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [blocked, setBlocked] = useState<LibraryRow[] | undefined>(undefined);
  const mine = ctx.incident.status === "Closed" ? [] : rolesICanSign(access, ctx.incident);
  const hseOpen = mine.includes("HSE Lead") ? hseSignBlock(ctx).length : 0;
  const history = ctx.decisions
    .filter((d) => d.type === "Report version" || d.type === "Sign-off")
    .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0));

  async function sign(role: string) {
    if (!so.version || so.changed || busy) return;
    if (role === "HSE Lead") {
      const open = hseSignBlock(ctx);
      if (open.length) {
        setBlocked(open);
        return;
      }
    }
    setBlocked(undefined);
    const yes = await confirm({
      title: `Sign version ${so.version.no} as ${role}?`,
      description: `This records ${actor.name}, ${role}, with today's date and time against version ${so.version.no}. A signature can't be changed or removed. If the report changes, it becomes a new version that needs new signatures.`,
      confirmLabel: "Sign",
    });
    if (!yes) return;
    setBusy(role);
    await save(`Signed version ${so.version.no} as ${role}`, () => signReport(ctx, actor, role), ["decisions", "incident", "plan"]);
    setBusy(undefined);
  }

  const status = !so.version
    ? "No version saved yet. Save the report as a version before anyone signs."
    : so.changed
      ? `The report has changed since version ${so.version.no} was saved. Save version ${so.version.no + 1}; it needs new signatures.`
      : so.complete
        ? `Version ${so.version.no} is signed off by everyone Level ${ctx.level} needs.`
        : `Version ${so.version.no}, saved ${so.version.decision.signedAt ? formatDateTime(so.version.decision.signedAt) : ""} by ${so.version.decision.signerName ?? ""}. Waiting for ${so.missing.length} ${so.missing.length === 1 ? "signature" : "signatures"}.`;

  return (
    <div>
      <p className={so.changed ? "mb-4 font-semibold text-soon" : "mb-4 text-ink"}>{status}</p>
      {editable && (!so.version || so.changed) && (
        <Button type="button" onClick={() => setVersioning(true)} className="mb-5 h-11 rounded-[10px] px-5 text-base font-semibold">
          Save the report as version {so.version ? so.version.no + 1 : 1}
        </Button>
      )}

      <table className="w-full text-left">
        <caption className="sr-only">Signatures for this level</caption>
        <thead>
          <tr className="border-b border-line text-sm text-quiet">
            <th scope="col" className="py-2 pr-3 font-semibold">
              Role
            </th>
            <th scope="col" className="py-2 pr-3 font-semibold">
              Signature
            </th>
            <th scope="col" className="py-2 font-semibold">
              <span className="sr-only">Sign</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {so.needed.map((role) => {
            const signedBy = so.signed.get(role);
            const canSign = mine.includes(role) && !signedBy;
            return (
              <tr key={role} className="border-b border-line align-top">
                <th scope="row" className="py-3 pr-3 font-semibold">
                  {role}
                </th>
                <td className="py-3 pr-3">
                  {signedBy ? (
                    <span>
                      {signedBy.signerName}
                      <span className="block text-sm text-quiet">{signedBy.signedAt ? formatDateTime(signedBy.signedAt) : ""}</span>
                    </span>
                  ) : (
                    <Tone tone="soon">Not signed yet</Tone>
                  )}
                </td>
                <td className="py-3 text-right">
                  {canSign && role === "HSE Lead" && hseOpen > 0 && (
                    <span className="mb-1 block text-sm text-soon">
                      {hseOpen} checklist {hseOpen === 1 ? "item" : "items"} to finish first
                    </span>
                  )}
                  {canSign && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!so.version || so.changed || !!busy}
                      onClick={() => void sign(role)}
                      className="h-10 rounded-[10px] font-semibold"
                    >
                      {busy === role && <Loader2Icon className="animate-spin" aria-hidden="true" />}
                      Sign as {role}
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {blocked && (
        <div role="alert" className="mt-4 rounded-[12px] bg-late-bg px-4 py-3 text-late">
          <p className="font-semibold">
            The HSE Lead can&apos;t sign while {blocked.length === 1 ? "this checklist item is" : `these ${blocked.length} checklist items are`} open:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {blocked.map((row) => (
              <li key={row.key}>
                {row.key.replace(/^F15-/, "")} {row.prompt}
              </li>
            ))}
          </ul>
        </div>
      )}

      {history.length > 0 && (
        <>
          <SubHeading source="F10 sections 18 and 19">Versions and signatures</SubHeading>
          <DecisionTable decisions={history} empty="" />
        </>
      )}
      {versions.length === 0 && <p className="mt-4 text-sm text-quiet">Signatures are recorded against a saved version.</p>}
      {versioning && <VersionDialog props={props} next={so.version ? so.version.no + 1 : 1} onClose={() => setVersioning(false)} />}
    </div>
  );
}

function VersionDialog({ props, next, onClose }: { props: StageProps; next: number; onClose: () => void }) {
  const { ctx, actor, save } = props;
  const uid = useId();
  const [change, setChange] = useState(next === 1 ? "First version" : "");
  const [circulated, setCirculated] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!change.trim()) {
      setError("Say what changed.");
      return;
    }
    setBusy(true);
    const ok = await save(
      `Saved the report as version ${next}`,
      () => saveReportVersion(ctx, actor, { change: change.trim(), circulatedTo: circulated.trim() || undefined }),
      ["decisions", "incident"],
    );
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-[18px] shadow-xl sm:max-w-lg">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">Save version {next}</DialogTitle>
            <DialogDescription className="text-quiet">
              Recorded as {actor.name}, {actor.signerRole}. Everyone who signs, signs this version. If the report changes afterwards, it needs a new
              version and new signatures.
            </DialogDescription>
          </DialogHeader>
          <div>
            <FieldLabel htmlFor={`${uid}-change`} needed>
              Change
            </FieldLabel>
            <Textarea
              id={`${uid}-change`}
              rows={3}
              value={change}
              onChange={(e) => setChange(e.target.value)}
              aria-invalid={!!error || undefined}
              aria-describedby={error ? `${uid}-change-error` : undefined}
              className="text-base"
            />
            <FieldError id={`${uid}-change-error`}>{error}</FieldError>
          </div>
          <div>
            <FieldLabel htmlFor={`${uid}-circulated`}>Circulated to (roles)</FieldLabel>
            <Input id={`${uid}-circulated`} value={circulated} maxLength={255} onChange={(e) => setCirculated(e.target.value)} className="h-11 text-base" />
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Save version {next}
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
