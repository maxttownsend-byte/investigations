import { useId, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  ChoiceSelect,
  DateTimeField,
  FieldError,
  FieldLabel,
} from "@/components/fields";
import {
  dateTimeFrom,
  dateTimeProblem,
  dateTimeToInstant,
  type DateTimeValue,
} from "@/lib/datetime-value";
import { keys, useChoices, useIncidents, useLeads, useLibrary, type Access } from "@/lib/queries";
import { OfferedList } from "@/components/offered-list";
import { pastValues } from "@/lib/suggestions";
import { actorOf, openInvestigation, refFor, updateIncident } from "@/lib/mutations";
import { makeEventFolder } from "@/lib/files";
import { eligibleLeads, leadBlockReason, LEVELS, reportDays } from "@/lib/rules";
import { saveErrorMessage } from "@/lib/sp";
import type { Report } from "@/lib/model";

export interface OpenPrefill {
  report?: Report;
}

function nextNumberHint(registerNos: (number | undefined)[]): number {
  return Math.max(9, ...registerNos.map((n) => n ?? 0)) + 1;
}

export function OpenInvestigationDialog({
  open,
  onOpenChange,
  prefill,
  access,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prefill?: OpenPrefill;
  access: Access;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100%-1.5rem)] rounded-[18px] p-5 shadow-xl sm:max-w-[780px] sm:p-7">
        {open && <OpenForm key={prefill?.report?.id ?? "new"} prefill={prefill} access={access} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

type Errors = Partial<Record<"summary" | "title" | "location" | "eventAt" | "reportedAt" | "reportedBy" | "eventType" | "setting" | "liveSystem" | "level" | "lead", string>>;

function OpenForm({ prefill, access, onDone }: { prefill?: OpenPrefill; access: Access; onDone: () => void }) {
  const uid = useId();
  const fid = (name: string) => `${uid}-${name}`;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const incidents = useIncidents();
  const library = useLibrary();
  const leads = useLeads();
  const eventTypes = useChoices("incidents", "EventType");
  const report = prefill?.report;

  const [summary, setSummary] = useState(report?.description ?? "");
  const [title, setTitle] = useState(report?.title ?? "");
  const [location, setLocation] = useState("");
  const [eventAt, setEventAt] = useState<DateTimeValue>({ day: undefined, time: "" });
  const [reportedAt, setReportedAt] = useState<DateTimeValue>(dateTimeFrom(report?.createdAt));
  const [reportedBy, setReportedBy] = useState(report?.submittedBy ?? "");
  const [eventTypePicked, setEventType] = useState<string | undefined>(undefined);
  const [setting, setSetting] = useState("");
  const [liveSystem, setLiveSystem] = useState("");
  const [clientName, setClientName] = useState("");
  const [level, setLevel] = useState<string>("");
  const [leadId, setLeadId] = useState<string>("");
  const [errors, setErrors] = useState<Errors>({});
  const [progress, setProgress] = useState("");

  // A report's category becomes the event type only when it matches one exactly.
  const fromCategory =
    report?.category && eventTypes.data
      ? eventTypes.data.find((t) => t.toLowerCase() === report.category!.toLowerCase())
      : undefined;
  const eventType = eventTypePicked ?? fromCategory ?? "";

  const leadOptions = leads.data ? eligibleLeads(leads.data) : [];
  const chosenLead = leadOptions.find((l) => String(l.id) === leadId);
  const levelNo = level ? (Number(level) as 1 | 2 | 3) : undefined;
  const leadProblem = chosenLead && levelNo ? leadBlockReason(chosenLead, levelNo) : undefined;
  const nextRef = refFor(nextNumberHint((incidents.data ?? []).map((i) => i.registerNo)));

  const save = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!library.data || !chosenLead || !levelNo) throw new Error("Couldn't save: the form isn't complete.");
      const opened = await openInvestigation(
        {
          summary: summary.trim(),
          title: title.trim(),
          location: location.trim(),
          eventAt: dateTimeToInstant(eventAt)!,
          reportedAt: dateTimeToInstant(reportedAt)!,
          reportedBy: reportedBy.trim(),
          eventType,
          setting,
          liveSystem,
          clientName: clientName.trim() || undefined,
          level: levelNo,
          lead: chosenLead,
          sourceReportId: report?.id,
        },
        actorOf(access),
        library.data,
        setProgress,
      );
      // Every event gets its folder in Reporting Form Library > Investigations, named by reference.
      setProgress("Making the event folder");
      try {
        await makeEventFolder(opened.incident, (url) => updateIncident(opened.incident, { FolderLink: url }));
      } catch {
        opened.problems.push("the event folder");
      }
      return opened;
    },
    onSuccess: async ({ incident, problems }) => {
      await queryClient.invalidateQueries({ queryKey: keys.incidents });
      if (problems.length > 0) {
        toast.warning(`${incident.ref} is open, but these weren't added: ${problems.join(", ")}. Open the event to add them.`, {
          duration: 12000,
        });
      } else {
        toast.success(`${incident.ref} is open.`);
      }
      onDone();
      navigate(`/events/${incident.id}`);
    },
    onError: (error) => {
      setProgress("");
      toast.error(saveErrorMessage(error));
    },
  });

  function validate(): Errors {
    const next: Errors = {};
    if (!summary.trim()) next.summary = "Say what happened.";
    if (!title.trim()) next.title = "Give the event a short title.";
    if (!location.trim()) next.location = "Say where it happened.";
    next.eventAt = dateTimeProblem(eventAt, true, { past: true });
    next.reportedAt = dateTimeProblem(reportedAt, true, { past: true });
    const happened = dateTimeToInstant(eventAt);
    const reported = dateTimeToInstant(reportedAt);
    if (!next.reportedAt && happened && reported && reported.getTime() < happened.getTime()) {
      next.reportedAt = "It can't be reported before it happened.";
    }
    if (!reportedBy.trim()) next.reportedBy = "Say who reported it.";
    if (!eventType) next.eventType = "Choose the type of event.";
    if (!setting) next.setting = "Choose site or office.";
    if (!liveSystem) next.liveSystem = "Say whether a live system or clinical area was affected.";
    if (!levelNo) next.level = "Choose the level.";
    if (!chosenLead) next.lead = "Choose the lead investigator.";
    else if (leadProblem) next.lead = leadProblem;
    return Object.fromEntries(Object.entries(next).filter(([, v]) => v)) as Errors;
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (save.isPending) return;
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) {
      const first = Object.keys(found)[0];
      document.getElementById(fid(first))?.focus();
      return;
    }
    save.mutate();
  }

  const err = (name: keyof Errors) => ({
    invalid: !!errors[name],
    describedBy: errors[name] ? fid(`${name}-error`) : undefined,
  });

  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <DialogHeader className="text-left">
        <DialogTitle className="font-heading text-[28px] leading-tight">Open {nextRef}</DialogTitle>
        <DialogDescription className="text-quiet">
          Reference, timetable, folders, notifications and questions are set up from these answers.
        </DialogDescription>
      </DialogHeader>

      {report && (
        <p className="rounded-[10px] bg-soft px-3 py-2 text-sm text-quiet">
          From the Reporting form: {[report.category, report.severity].filter(Boolean).join(", ")}
          {report.severity ? ". The Reporting form's severity is a hint only." : ""}
        </p>
      )}

      <div>
        <FieldLabel htmlFor={fid("summary")} needed>
          What happened?
        </FieldLabel>
        <Textarea
          id={fid("summary")}
          rows={3}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          aria-invalid={!!errors.summary || undefined}
          aria-describedby={errors.summary ? fid("summary-error") : undefined}
          className="min-h-24 text-base"
        />
        <FieldError id={fid("summary-error")}>{errors.summary}</FieldError>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor={fid("title")} needed>
            Short title
          </FieldLabel>
          <Input id={fid("title")} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} aria-invalid={!!errors.title || undefined} aria-describedby={err("title").describedBy} className="h-11 text-base" />
          <FieldError id={fid("title-error")}>{errors.title}</FieldError>
        </div>
        <div>
          <FieldLabel htmlFor={fid("location")} needed>
            Where?
          </FieldLabel>
          <Input id={fid("location")} list={fid("location-offered")} autoComplete="off" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={255} aria-invalid={!!errors.location || undefined} aria-describedby={err("location").describedBy} className="h-11 text-base" />
          <OfferedList id={fid("location-offered")} values={pastValues(incidents.data, (i) => i.location)} />
          <FieldError id={fid("location-error")}>{errors.location}</FieldError>
        </div>
        <div>
          <FieldLabel htmlFor={fid("eventAt")} needed id={fid("eventAt-label")}>
            When did it happen?
          </FieldLabel>
          <DateTimeField id={fid("eventAt")} value={eventAt} onChange={setEventAt} labelledBy={fid("eventAt-label")} {...err("eventAt")} />
          <FieldError id={fid("eventAt-error")}>{errors.eventAt}</FieldError>
        </div>
        <div>
          <FieldLabel htmlFor={fid("reportedAt")} needed id={fid("reportedAt-label")}>
            When was it reported?
          </FieldLabel>
          <DateTimeField id={fid("reportedAt")} value={reportedAt} onChange={setReportedAt} labelledBy={fid("reportedAt-label")} {...err("reportedAt")} />
          <FieldError id={fid("reportedAt-error")}>{errors.reportedAt}</FieldError>
        </div>
        <div>
          <FieldLabel htmlFor={fid("reportedBy")} needed>
            Reported by
          </FieldLabel>
          <Input id={fid("reportedBy")} list={fid("reportedBy-offered")} autoComplete="off" value={reportedBy} onChange={(e) => setReportedBy(e.target.value)} maxLength={255} aria-invalid={!!errors.reportedBy || undefined} aria-describedby={err("reportedBy").describedBy} className="h-11 text-base" />
          <OfferedList id={fid("reportedBy-offered")} values={pastValues(incidents.data, (i) => i.reportedBy)} />
          <FieldError id={fid("reportedBy-error")}>{errors.reportedBy}</FieldError>
        </div>
        <div>
          <FieldLabel htmlFor={fid("eventType")} needed>
            Type of event
          </FieldLabel>
          <ChoiceSelect id={fid("eventType")} source="incidents" field="EventType" value={eventType} onChange={setEventType} {...err("eventType")} />
          <FieldError id={fid("eventType-error")}>{errors.eventType}</FieldError>
        </div>
        <div>
          <FieldLabel htmlFor={fid("setting")} needed>
            Site or office
          </FieldLabel>
          <ChoiceSelect id={fid("setting")} source="incidents" field="Setting" value={setting} onChange={setSetting} {...err("setting")} />
          <FieldError id={fid("setting-error")}>{errors.setting}</FieldError>
        </div>
        <div>
          <FieldLabel htmlFor={fid("liveSystem")} needed>
            Live gas system or clinical area affected?
          </FieldLabel>
          <ChoiceSelect id={fid("liveSystem")} source="incidents" field="LiveSystem" value={liveSystem} onChange={setLiveSystem} {...err("liveSystem")} />
          <FieldError id={fid("liveSystem-error")}>{errors.liveSystem}</FieldError>
        </div>
        <div>
          <FieldLabel htmlFor={fid("clientName")}>Client</FieldLabel>
          <Input id={fid("clientName")} list={fid("clientName-offered")} autoComplete="off" value={clientName} onChange={(e) => setClientName(e.target.value)} maxLength={255} className="h-11 text-base" />
          <OfferedList id={fid("clientName-offered")} values={pastValues(incidents.data, (i) => i.clientName)} />
        </div>
        <div>
          <FieldLabel htmlFor={fid("level")} needed>
            Level
          </FieldLabel>
          <NativeSelect
            id={fid("level")}
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            aria-invalid={!!errors.level || undefined}
            aria-describedby={err("level").describedBy}
            className="h-11 text-base"
          >
            <NativeSelectOption value="" disabled>
              Choose
            </NativeSelectOption>
            {LEVELS.map((l) => {
              const days = library.data ? reportDays(library.data, l.level) : undefined;
              return (
                <NativeSelectOption key={l.level} value={String(l.level)}>
                  {l.level} {l.name}
                  {days !== undefined ? ` (report in ${days} working days)` : ""}
                </NativeSelectOption>
              );
            })}
          </NativeSelect>
          <FieldError id={fid("level-error")}>{errors.level}</FieldError>
        </div>
        <div className="sm:col-span-2">
          <FieldLabel htmlFor={fid("lead")} needed>
            Lead investigator
          </FieldLabel>
          <NativeSelect
            id={fid("lead")}
            value={leadId}
            onChange={(e) => setLeadId(e.target.value)}
            disabled={leads.isPending}
            aria-invalid={!!errors.lead || undefined}
            aria-describedby={[errors.lead ? fid("lead-error") : "", leadProblem && !errors.lead ? fid("lead-warning") : ""].filter(Boolean).join(" ") || undefined}
            className="h-11 text-base"
          >
            <NativeSelectOption value="" disabled>
              {leads.isPending ? "Loading INV_Leads" : leadOptions.length ? "Choose" : "Nobody on INV_Leads can lead yet"}
            </NativeSelectOption>
            {leadOptions.map((l) => (
              <NativeSelectOption key={l.id} value={String(l.id)}>
                {l.name}
                {l.role ? `, ${l.role}` : ""} (up to Level {l.approvedToLevel})
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldError id={fid("lead-error")}>{errors.lead}</FieldError>
          {leadProblem && !errors.lead && (
            <p id={fid("lead-warning")} className="mt-1 text-sm font-semibold text-late">
              {leadProblem} The save will be blocked.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
        <Button type="submit" disabled={save.isPending || !library.data} className="h-11 rounded-[10px] px-5 text-base font-semibold">
          {save.isPending && <Loader2Icon className="animate-spin" aria-hidden="true" />}
          Open the investigation
        </Button>
        <Button type="button" variant="outline" onClick={onDone} disabled={save.isPending} className="h-11 rounded-[10px] px-5 text-base font-semibold">
          Cancel
        </Button>
        <p role="status" className="text-sm text-quiet">
          {save.isPending && progress ? `${progress}…` : ""}
        </p>
      </div>
    </form>
  );
}
