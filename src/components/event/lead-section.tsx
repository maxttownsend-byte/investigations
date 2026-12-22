import { useId, useState, type FormEvent } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { FieldError, FieldLabel } from "@/components/fields";
import { formatDateTime } from "@/lib/dates";
import { sameEmail } from "@/lib/model";
import { acceptLead, changeLead } from "@/lib/mutations";
import { canSetLevel } from "@/lib/queries";
import {
  answerKind,
  canLeadAt,
  eligibleLeads,
  isHseLeadRole,
  leadBlockReason,
  leadRecordFor,
  stageRows,
  workedOutK,
} from "@/lib/rules";
import {
  ChoiceQuestion,
  KeptQuestion,
  NotSet,
  SubHeading,
  WorkedOutQuestion,
  type StageProps,
} from "@/components/event/shared";

export function LeadSection({ props }: { props: StageProps }) {
  const { ctx, access, actor, save } = props;
  const incident = ctx.incident;
  const rows = stageRows(ctx, "F01").filter((r) => /^F01-(Q1[678]|I\d|K\d)$/.test(r.key));
  const worked = workedOutK(ctx);
  const lead = leadRecordFor(ctx.leads, incident.leadEmail);
  const [changing, setChanging] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const accepted = ctx.decisions
    .filter(
      (d) =>
        d.type === "Lead accepted" &&
        (!incident.leadAppointedAt || !d.signedAt || d.signedAt.getTime() >= incident.leadAppointedAt.getTime()),
    )
    .sort((a, b) => (b.signedAt?.getTime() ?? 0) - (a.signedAt?.getTime() ?? 0))[0];
  const iAmLead = sameEmail(incident.leadEmail, access.me.email);
  const block = lead ? leadBlockReason(lead, ctx.level) : `${incident.leadName ?? "The lead"} is not on INV_Leads.`;

  async function accept() {
    setAccepting(true);
    await save("Recorded that the lead accepted", () => acceptLead(ctx, actor), ["decisions"]);
    setAccepting(false);
  }

  return (
    <div>
      {isHseLeadRole(lead?.role) && (
        <p className="mb-4 rounded-[10px] bg-soon-bg px-4 py-3 text-soon">
          The lead investigator and the HSE Lead who signs off are the same person. The policy doesn't say who reviews in that case.
        </p>
      )}
      {block && (
        <p className="mb-4 rounded-[10px] bg-late-bg px-4 py-3 font-semibold text-late">{block}</p>
      )}

      {rows.map((row) => {
        if (row.key === "F01-Q16") {
          return (
            <KeptQuestion
              key={row.key}
              row={row}
              value={incident.leadName ? [incident.leadName, incident.leadRole].filter(Boolean).join(", ") : <NotSet />}
            />
          );
        }
        if (row.key === "F01-Q17") {
          return (
            <KeptQuestion
              key={row.key}
              row={row}
              value={incident.leadAppointedAt ? formatDateTime(incident.leadAppointedAt) : <NotSet />}
            />
          );
        }
        if (row.key === "F01-Q18") {
          return <KeptQuestion key={row.key} row={row} value={incident.appointedBy ?? <NotSet />} />;
        }
        if (answerKind(row) === "worked") {
          const result = worked[row.key as keyof typeof worked];
          return result ? <WorkedOutQuestion key={row.key} row={row} result={result} /> : null;
        }
        return <ChoiceQuestion key={row.key} row={row} props={props} />;
      })}

      <SubHeading>Appointment</SubHeading>
      <div className="flex flex-wrap items-center gap-3">
        {accepted ? (
          <p>
            Accepted by {accepted.signerName}
            {accepted.signedAt ? ` on ${formatDateTime(accepted.signedAt)}` : ""}.
          </p>
        ) : (
          <p className="text-quiet">The lead hasn't recorded accepting the appointment.</p>
        )}
        {!accepted && iAmLead && (
          <Button type="button" variant="outline" onClick={() => void accept()} disabled={accepting} className="rounded-[10px] font-semibold">
            {accepting && <Loader2Icon className="animate-spin" aria-hidden="true" />}
            Accept the appointment
          </Button>
        )}
        {canSetLevel(access) && (
          <Button type="button" variant="outline" onClick={() => setChanging(true)} className="rounded-[10px] font-semibold">
            Change the lead
          </Button>
        )}
      </div>
      {changing && <ChangeLeadDialog props={props} onClose={() => setChanging(false)} />}
    </div>
  );
}

function ChangeLeadDialog({ props, onClose }: { props: StageProps; onClose: () => void }) {
  const { ctx, save, actor } = props;
  const id = useId();
  const options = eligibleLeads(ctx.leads).filter((l) => !sameEmail(l.email, ctx.incident.leadEmail));
  const [leadId, setLeadId] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const chosen = options.find((l) => String(l.id) === leadId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const problem = !chosen ? "Choose the new lead." : leadBlockReason(chosen, ctx.level);
    if (problem || !chosen || !canLeadAt(chosen, ctx.level)) {
      setError(problem ?? "Choose the new lead.");
      return;
    }
    setBusy(true);
    const ok = await save(`Appointed ${chosen.name} as lead`, () => changeLead(ctx, chosen, actor), ["incident"]);
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-[18px] shadow-xl sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">Change the lead investigator</DialogTitle>
            <DialogDescription className="text-quiet">
              The independence and capacity questions are asked again for the new lead. The earlier answers stay on record.
            </DialogDescription>
          </DialogHeader>
          <div>
            <FieldLabel htmlFor={`${id}-lead`} needed>
              New lead investigator
            </FieldLabel>
            <NativeSelect
              id={`${id}-lead`}
              value={leadId}
              onChange={(e) => {
                setLeadId(e.target.value);
                setError(undefined);
              }}
              aria-invalid={!!error || undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              className="h-11 text-base"
            >
              <NativeSelectOption value="" disabled>
                {options.length ? "Choose" : "Nobody else on INV_Leads can lead"}
              </NativeSelectOption>
              {options.map((l) => (
                <NativeSelectOption key={l.id} value={String(l.id)}>
                  {l.name}
                  {l.role ? `, ${l.role}` : ""} (up to Level {l.approvedToLevel})
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldError id={`${id}-error`}>{error}</FieldError>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Appoint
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
