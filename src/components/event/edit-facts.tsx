import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  ChoiceSelect,
  DateTimeField,
  FieldError,
} from "@/components/fields";
import {
  dateTimeFrom,
  dateTimeProblem,
  dateTimeToInstant,
  type DateTimeValue,
} from "@/lib/datetime-value";
import type { INV_IncidentsWrite } from "../../../generated/models/INV_IncidentsModel";
import { toSharePointInstant } from "@/lib/dates";
import type { LibraryRow } from "@/lib/model";
import { saveFacts } from "@/lib/mutations";
import { stageRows } from "@/lib/rules";
import { Wording, type StageProps } from "@/components/event/shared";
import { OfferedList } from "@/components/offered-list";
import { useIncidents } from "@/lib/queries";
import { pastValues } from "@/lib/suggestions";

function Question({ row, fallback, labelId, children }: { row?: LibraryRow; fallback: string; labelId: string; children: ReactNode }) {
  return (
    <div role="group" aria-labelledby={labelId} className="grid gap-2 border-t border-line pt-4">
      {row ? <Wording row={row} id={labelId} /> : <p id={labelId} className="font-semibold">{fallback}</p>}
      {children}
    </div>
  );
}

function Sub({ htmlFor, children, id }: { htmlFor: string; children: ReactNode; id?: string }) {
  return (
    <label htmlFor={htmlFor} id={id} className="block text-sm font-semibold text-ink">
      {children}
    </label>
  );
}

export function EditFactsDialog({ props, onClose }: { props: StageProps; onClose: () => void }) {
  const { ctx, save } = props;
  const inc = ctx.incident;
  const incidents = useIncidents();
  const uid = useId();
  const f01 = stageRows(ctx, "F01");
  const q = (key: string) => f01.find((r) => r.key === key);
  const [title, setTitle] = useState(inc.title ?? "");
  const [summary, setSummary] = useState(inc.summary ?? "");
  const [location, setLocation] = useState(inc.location ?? "");
  const [projectNo, setProjectNo] = useState(inc.projectNo ?? "");
  const [clientName, setClientName] = useState(inc.clientName ?? "");
  const [eventType, setEventType] = useState(inc.eventType ?? "");
  const [eventAt, setEventAt] = useState<DateTimeValue>(dateTimeFrom(inc.eventAt));
  const [reportedAt, setReportedAt] = useState<DateTimeValue>(dateTimeFrom(inc.reportedAt));
  const [reportedBy, setReportedBy] = useState(inc.reportedBy ?? "");
  const [setting, setSetting] = useState(inc.setting ?? "");
  const [liveSystem, setLiveSystem] = useState(inc.liveSystem ?? "");
  const [taskActivity, setTaskActivity] = useState(inc.taskActivity ?? "");
  const [immediateAction, setImmediateAction] = useState(inc.immediateAction ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = "Give the event a short title.";
    if (!summary.trim()) next.summary = "Say what happened.";
    if (!location.trim()) next.location = "Say where it happened.";
    const eventProblem = dateTimeProblem(eventAt, true, { past: true });
    if (eventProblem) next.eventAt = eventProblem;
    const reportedProblem = dateTimeProblem(reportedAt, true, { past: true });
    if (reportedProblem) next.reportedAt = reportedProblem;
    if (!reportedBy.trim()) next.reportedBy = "Say who reported it.";
    const happened = dateTimeToInstant(eventAt);
    const reported = dateTimeToInstant(reportedAt);
    if (!next.reportedAt && happened && reported && reported.getTime() < happened.getTime()) {
      next.reportedAt = "It can't be reported before it happened.";
    }
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }
    const changed: Partial<INV_IncidentsWrite> = {};
    const text = (value: string, old: string | undefined, key: keyof INV_IncidentsWrite) => {
      const v = value.trim();
      if (v !== (old ?? "")) (changed as Record<string, unknown>)[key] = v === "" ? null : v;
    };
    text(title, inc.title, "EventTitle");
    text(summary, inc.summary, "Summary");
    text(location, inc.location, "EventLocation");
    text(projectNo, inc.projectNo, "ProjectNo");
    text(clientName, inc.clientName, "ClientName");
    text(reportedBy, inc.reportedBy, "ReportedBy");
    text(taskActivity, inc.taskActivity, "TaskActivity");
    text(immediateAction, inc.immediateAction, "ImmediateAction");
    if (eventType && eventType !== inc.eventType) changed.EventType = { Value: eventType };
    if (setting && setting !== inc.setting) changed.Setting = { Value: setting };
    if (liveSystem && liveSystem !== inc.liveSystem) changed.LiveSystem = { Value: liveSystem };
    if (happened && happened.getTime() !== inc.eventAt?.getTime()) changed.EventDateTime = toSharePointInstant(happened);
    if (reported && reported.getTime() !== inc.reportedAt?.getTime()) changed.ReportedDateTime = toSharePointInstant(reported);
    if (Object.keys(changed).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    const ok = await save("Saved the event facts", () => saveFacts(ctx, changed, { reportedAt: reported, eventAt: happened }));
    setBusy(false);
    if (ok) onClose();
  }

  const invalid = (name: string) => ({
    "aria-invalid": !!errors[name] || undefined,
    "aria-describedby": errors[name] ? `${uid}-${name}-error` : undefined,
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-[calc(100%-1.5rem)] rounded-[18px] shadow-xl sm:max-w-2xl">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader className="text-left">
            <DialogTitle className="font-heading text-[26px]">Edit event facts</DialogTitle>
            <DialogDescription className="text-quiet">
              F1 section 1. A new report time moves every deadline counted from it.
            </DialogDescription>
          </DialogHeader>

          <Question row={q("F01-Q1")} fallback="Incident register reference" labelId={`${uid}-q1`}>
            <p className="font-semibold">{inc.ref}</p>
          </Question>

          <div>
            <Sub htmlFor={`${uid}-title`}>Short title</Sub>
            <Input id={`${uid}-title`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} className="mt-1 h-11 text-base" {...invalid("title")} />
            <FieldError id={`${uid}-title-error`}>{errors.title}</FieldError>
          </div>

          <Question row={q("F01-Q2")} fallback="Date and time of event" labelId={`${uid}-q2`}>
            <DateTimeField id={`${uid}-eventAt`} value={eventAt} onChange={setEventAt} invalid={!!errors.eventAt} describedBy={errors.eventAt ? `${uid}-eventAt-error` : undefined} labelledBy={`${uid}-q2`} />
            <FieldError id={`${uid}-eventAt-error`}>{errors.eventAt}</FieldError>
          </Question>

          <Question row={q("F01-Q3")} fallback="Site / location / project number / client" labelId={`${uid}-q3`}>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Sub htmlFor={`${uid}-location`}>Site, office, area or location</Sub>
                <Input id={`${uid}-location`} list={`${uid}-location-offered`} autoComplete="off" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={255} className="mt-1 h-11 text-base" {...invalid("location")} />
                <OfferedList id={`${uid}-location-offered`} values={pastValues(incidents.data, (i) => i.location)} />
                <FieldError id={`${uid}-location-error`}>{errors.location}</FieldError>
              </div>
              <div>
                <Sub htmlFor={`${uid}-project`}>Project / job number</Sub>
                <Input id={`${uid}-project`} list={`${uid}-project-offered`} autoComplete="off" value={projectNo} onChange={(e) => setProjectNo(e.target.value)} maxLength={255} className="mt-1 h-11 text-base" />
                <OfferedList id={`${uid}-project-offered`} values={pastValues(incidents.data, (i) => i.projectNo)} />
              </div>
              <div>
                <Sub htmlFor={`${uid}-client`}>Client</Sub>
                <Input id={`${uid}-client`} list={`${uid}-client-offered`} autoComplete="off" value={clientName} onChange={(e) => setClientName(e.target.value)} maxLength={255} className="mt-1 h-11 text-base" />
                <OfferedList id={`${uid}-client-offered`} values={pastValues(incidents.data, (i) => i.clientName)} />
              </div>
            </div>
          </Question>

          <Question row={q("F01-Q4")} fallback="Type of event" labelId={`${uid}-q4`}>
            <ChoiceSelect id={`${uid}-eventType`} source="incidents" field="EventType" value={eventType} onChange={setEventType} labelledBy={`${uid}-q4`} />
          </Question>

          <Question row={q("F01-Q5")} fallback="Date and time reported, and by whom" labelId={`${uid}-q5`}>
            <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
              <div>
                <DateTimeField id={`${uid}-reportedAt`} value={reportedAt} onChange={setReportedAt} invalid={!!errors.reportedAt} describedBy={errors.reportedAt ? `${uid}-reportedAt-error` : undefined} labelledBy={`${uid}-q5`} />
                <FieldError id={`${uid}-reportedAt-error`}>{errors.reportedAt}</FieldError>
              </div>
              <div>
                <Sub htmlFor={`${uid}-reportedBy`}>Reported by</Sub>
                <Input id={`${uid}-reportedBy`} list={`${uid}-reportedBy-offered`} autoComplete="off" value={reportedBy} onChange={(e) => setReportedBy(e.target.value)} maxLength={255} className="mt-1 h-11 text-base" {...invalid("reportedBy")} />
                <OfferedList id={`${uid}-reportedBy-offered`} values={pastValues(incidents.data, (i) => i.reportedBy)} />
                <FieldError id={`${uid}-reportedBy-error`}>{errors.reportedBy}</FieldError>
              </div>
            </div>
          </Question>

          <Question row={q("F01-Q6")} fallback="Brief description (3 lines)" labelId={`${uid}-q6`}>
            <Textarea id={`${uid}-summary`} aria-labelledby={`${uid}-q6`} rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} className="text-base" {...invalid("summary")} />
            <FieldError id={`${uid}-summary-error`}>{errors.summary}</FieldError>
          </Question>

          <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
            <div>
              <Sub htmlFor={`${uid}-setting`}>Site or office event</Sub>
              <div className="mt-1">
                <ChoiceSelect id={`${uid}-setting`} source="incidents" field="Setting" value={setting} onChange={setSetting} />
              </div>
            </div>
            <div>
              <Sub htmlFor={`${uid}-live`}>Live medical gas system or clinical area affected?</Sub>
              <div className="mt-1">
                <ChoiceSelect id={`${uid}-live`} source="incidents" field="LiveSystem" value={liveSystem} onChange={setLiveSystem} />
              </div>
            </div>
            <div>
              <Sub htmlFor={`${uid}-activity`}>Activity being carried out</Sub>
              <Textarea id={`${uid}-activity`} rows={2} value={taskActivity} onChange={(e) => setTaskActivity(e.target.value)} className="mt-1 text-base" />
            </div>
            <div>
              <Sub htmlFor={`${uid}-immediate`}>Immediate action taken</Sub>
              <Textarea id={`${uid}-immediate`} rows={2} value={immediateAction} onChange={(e) => setImmediateAction(e.target.value)} className="mt-1 text-base" />
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <Button type="submit" disabled={busy} className="h-11 rounded-[10px] px-5 text-base font-semibold">
              {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
              Save the facts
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
