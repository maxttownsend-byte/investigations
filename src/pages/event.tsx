import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { retryRead } from "@/lib/recover";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { CameraIcon, ChevronLeftIcon, ExternalLinkIcon, FileTextIcon, Loader2Icon, SquareIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ConnectorErrorState } from "@/components/states";
import { LiveStatus } from "@/components/live-status";
import { LevelPill } from "@/components/brand";
import { Gauge } from "@/components/gauge";
import { StagePipe } from "@/components/pipe";
import { SectionShell, type Affects, type SaveFn, type StageProps } from "@/components/event/shared";
import { LevelSection } from "@/components/event/level-section";
import { LeadSection } from "@/components/event/lead-section";
import { StatutorySection } from "@/components/event/statutory-section";
import { AuthoritySection } from "@/components/event/authority-section";
import { ChecksSection, InterimSection, ScopeSection } from "@/components/event/scope-sections";
import { PreservationSection } from "@/components/event/preservation-section";
import { CustodySection, EvidenceSection } from "@/components/event/evidence-section";
import { PeopleSection } from "@/components/event/statements-section";
import { StageChecks } from "@/components/event/stage-checks";
import {
  AddBriefingPrompt,
  BarriersSection,
  BriefingSection,
  CausesSection,
  ChangeSection,
  GateSection,
  IndividualSection,
  TimelineSection,
  WhysSection,
  WorkDoneSection,
} from "@/components/event/analysis-sections";
import { ActionsSection, LearningSection } from "@/components/event/actions-section";
import { AccuracySection, ReportSection, SignOffSection } from "@/components/event/report-sections";
import { EffectSection, LessonsSection, MasterSection, TimescalesSection, ToldSection } from "@/components/event/close-sections";
import { Notifications } from "@/components/event/statutory-section";
import { Timetable } from "@/components/event/timetable";
import { EditFactsDialog } from "@/components/event/edit-facts";
import { FormsCard, FormsDialog } from "@/components/event/forms-dialog";
import { PhotosDialog } from "@/components/event/photos-dialog";
import { useShellAccess } from "@/lib/shell-access";
import {
  canEditEvent,
  canSeeEvent,
  canSeeStatements,
  keys,
  useEventLists,
  useIncidents,
  useLeads,
  useLibrary,
} from "@/lib/queries";
import { actorOf, ensureEventSetup, setStage, settleMilestones, updateIncident } from "@/lib/mutations";
import { makeEventFolder } from "@/lib/files";
import { eventFolderUrl, isEventFolder } from "@/lib/event-folder";
import { knownValues, SuggestContext } from "@/lib/suggestions";
import { saveErrorMessage } from "@/lib/sp";
import { formatDateTime, formatDay, todayKey } from "@/lib/dates";
import type { Incident } from "@/lib/model";
import {
  analysisOf,
  appliesAtLevel,
  briefingsShown,
  BUILT_STAGES,
  checklistCount,
  checksLeft,
  deepAnalysis,
  makeCtx,
  milestoneNo,
  milestonesToSettle,
  progressOf,
  reportClock,
  stageOneChecks,
  STAGES,
  type EventCtx,
  type SectionId,
  whysNeeded,
} from "@/lib/rules";
import { A_CHANGE, A_HYPOTHESIS, A_INDIVIDUAL, A_WHYS } from "@/lib/records";

const PHASE_FOR_STAGE: Record<number, number> = { 2: 2, 3: 2, 4: 3, 5: 3, 6: 4, 7: 4, 8: 4 };

const SECTION_TITLES: Record<SectionId, string> = {
  level: "Level",
  lead: "Lead investigator",
  interim: "Interim controls",
  statutory: "RIDDOR and notifications",
  authority: "Enforcing authority",
  scope: "Scope",
  preservation: "Preservation",
  checks: "Stage 1 checks",
  evidence: "Evidence log",
  custody: "Chain of custody",
  checks2: "Stage checks",
  people: "People and statements",
  checks3: "Stage checks",
  briefing: "Interim briefing",
  timeline: "Timeline",
  change: "What was different on the day",
  workdone: "Work as planned and as done",
  barriers: "Barriers and human factors",
  whys: "Five whys",
  causes: "Causes",
  individual: "Individual actions and ideas ruled out",
  gate: "Quality checks before actions",
  checks4: "Stage checks",
  actions: "Actions",
  learning: "Wider learning",
  checks5: "Stage checks",
  report: "Write the report",
  accuracy: "Factual accuracy check",
  checks6: "Stage checks",
  signoff: "Version and sign-off",
  told: "People to tell first",
  lessons: "Lessons",
  contacts: "Contacts and notifications",
  checks7: "Stage checks",
  effect: "Did the actions work?",
  timescales: "Timescales",
  master: "Master checklist",
};

const SECTION_STAGE: Record<SectionId, number> = {
  level: 1,
  lead: 1,
  interim: 1,
  statutory: 1,
  authority: 1,
  scope: 1,
  preservation: 1,
  checks: 1,
  evidence: 2,
  custody: 2,
  checks2: 2,
  people: 3,
  checks3: 3,
  briefing: 4,
  timeline: 4,
  change: 4,
  workdone: 4,
  barriers: 4,
  whys: 4,
  causes: 4,
  individual: 4,
  gate: 4,
  checks4: 4,
  actions: 5,
  learning: 5,
  checks5: 5,
  report: 6,
  accuracy: 6,
  checks6: 6,
  signoff: 6,
  told: 7,
  lessons: 7,
  contacts: 7,
  checks7: 7,
  effect: 8,
  timescales: 8,
  master: 8,
};

function sectionOrder(ctx: EventCtx, stage = 1): SectionId[] {
  if (stage === 2) return ["evidence", "custody", "checks2"];
  if (stage === 3) return ["people", "checks3"];
  if (stage === 4) {
    // Policy E8: barriers, human factors, individual actions and hypotheses at Levels 2 and 3.
    const order: SectionId[] = [];
    if (briefingsShown(ctx)) order.push("briefing");
    order.push("timeline", "change", "workdone");
    if (deepAnalysis(ctx.level)) order.push("barriers");
    order.push("whys", "causes");
    if (deepAnalysis(ctx.level)) order.push("individual");
    order.push("gate", "checks4");
    return order;
  }
  if (stage === 5) return ["actions", "learning", "checks5"];
  if (stage === 6) return ctx.level >= 2 ? ["report", "accuracy", "checks6", "signoff"] : ["report", "checks6", "signoff"];
  if (stage === 7) return ["told", "lessons", "contacts", "checks7"];
  if (stage === 8) return ["effect", "timescales", "master"];
  const order: SectionId[] = ["level", "lead", "interim", "statutory"];
  if (ctx.incident.authorityContact === "Yes") order.push("authority");
  order.push("scope", "preservation", "checks");
  return order;
}

/** A section that only applies sometimes, with nothing in it yet. */
function optionalSection(ctx: EventCtx, id: SectionId): boolean {
  switch (id) {
    case "custody":
      return ctx.custody.length === 0;
    case "change":
      return analysisOf(ctx, A_CHANGE).length === 0;
    case "individual":
      return analysisOf(ctx, A_INDIVIDUAL).length === 0 && analysisOf(ctx, A_HYPOTHESIS).length === 0;
    case "whys":
      return !whysNeeded(ctx.level) && analysisOf(ctx, A_WHYS).length === 0;
    default:
      return false;
  }
}

function missingSetup(ctx: EventCtx): string[] {
  const out: string[] = [];
  if (!ctx.decisions.some((d) => d.type === "Level set")) out.push("the Level set decision");
  const have = new Set(ctx.plan.filter((p) => p.kind === "Milestone").map((p) => p.milestoneNo));
  const milestones = ctx.lib.milestones.filter((m) => appliesAtLevel(m, ctx.level) && !have.has(milestoneNo(m))).length;
  if (milestones) out.push(`${milestones} ${milestones === 1 ? "milestone" : "milestones"}`);
  const types = ["Client", "Insurer", "Employee representatives", "All staff lessons", ...(ctx.level === 3 ? ["Directors", "Board"] : [])];
  const contacts = types.filter((t) => !ctx.contacts.some((c) => c.type === t)).length;
  if (contacts) out.push(`${contacts} notification ${contacts === 1 ? "row" : "rows"}`);
  return out;
}

export function EventPage() {
  const access = useShellAccess();
  const params = useParams();
  const eventId = Number(params.id);
  const validId = Number.isInteger(eventId) && eventId > 0;
  const incidents = useIncidents();
  const library = useLibrary();
  const leads = useLeads();
  const forThis = incidents.data?.find((i) => i.id === eventId);
  const listsMap = useEventLists(validId ? [eventId] : [], {
    // Statements are read only once the event shows this person may see them.
    canReadStatements: () => (forThis ? canSeeEvent(access, forThis) && canSeeStatements(access, forThis) : undefined),
  });
  const lists = listsMap.get(eventId);

  if (!validId) return <Missing text="That event link isn't valid." />;
  const failed = incidents.error ?? library.error ?? leads.error;
  if (failed) {
    return (
      <ConnectorErrorState
        error={failed}
        connector="SharePoint"
        action={
          <Button
            onClick={() =>
              retryRead(failed, () => {
                void incidents.refetch();
                void library.refetch();
                void leads.refetch();
              })
            }
          >
            Try again
          </Button>
        }
      />
    );
  }
  if (!incidents.data || !library.data || !leads.data) return <EventSkeleton />;
  const incident = incidents.data.find((i) => i.id === eventId);
  if (!incident) return <Missing text="That event isn't in INV_Incidents." />;
  if (!canSeeEvent(access, incident)) return <Missing text="This event belongs to another lead investigator." />;
  return (
    <EventView
      key={incident.id}
      incident={incident}
      ctx={lists?.lists ? makeCtx(incident, library.data, leads.data, lists.lists) : undefined}
      listsError={lists?.error}
      retryLists={() => retryRead(lists?.error, () => lists?.refetch())}
    />
  );
}

function Missing({ text }: { text: string }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-20 text-center">
      <h1 className="text-[30px]">Event not available</h1>
      <p className="text-quiet">{text}</p>
      <Button asChild className="rounded-[10px]">
        <Link to="/">Back to all events</Link>
      </Button>
    </div>
  );
}

function EventSkeleton() {
  return (
    <div role="status" aria-label="Loading the event">
      <div className="bg-band">
        <div className="mx-auto max-w-[1280px] space-y-4 px-4 py-10 sm:px-8">
          <Skeleton className="h-6 w-40 bg-white/20" />
          <Skeleton className="h-12 w-2/3 bg-white/20" />
          <Skeleton className="h-5 w-1/2 bg-white/20" />
          <Skeleton className="mt-8 h-16 w-full bg-white/20" />
        </div>
      </div>
      <div className="mx-auto max-w-[1280px] space-y-4 px-4 py-10 sm:px-8">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    </div>
  );
}

function EventView({
  incident,
  ctx,
  listsError,
  retryLists,
}: {
  incident: Incident;
  ctx?: EventCtx;
  listsError?: unknown;
  retryLists: () => void;
}) {
  const access = useShellAccess();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const actor = useMemo(() => actorOf(access), [access]);
  const editable = canEditEvent(access, incident) && incident.status !== "Closed";
  const [chosen, setChosen] = useState<number | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [showForms, setShowForms] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const [saved, setSaved] = useState({ count: 0, label: "" });
  const [openSections, setOpenSections] = useState<Set<SectionId> | undefined>(undefined);
  const [repairing, setRepairing] = useState(false);

  const progress = progressOf(incident, ctx);
  // Every built stage's tasks: each section picks out its own by id.
  const tasks = Object.values(progress.byStage).flat();

  const save: SaveFn = useCallback(
    async (label: string, job: () => Promise<unknown>, affects?: Affects) => {
      let ok = true;
      try {
        await job();
      } catch (error) {
        ok = false;
        toast.error(saveErrorMessage(error));
      }
      const lists: Affects = affects ?? [
        "incident",
        "plan",
        "contacts",
        "decisions",
        "answers",
        "people",
        "evidence",
        "custody",
        "statements",
        "timeline",
        "analysis",
        "causes",
        "actions",
      ];
      await Promise.all(
        lists.map((list) =>
          list === "incident"
            ? queryClient.invalidateQueries({ queryKey: keys.incidents })
            : queryClient.invalidateQueries({ queryKey: keys.eventList(incident.id, list) }),
        ),
      );
      // The action log reads every event's actions.
      if (lists.includes("actions")) void queryClient.invalidateQueries({ queryKey: keys.actions });
      if (ok) setSaved((s) => ({ count: s.count + 1, label }));
      return ok;
    },
    [queryClient, incident.id],
  );

  // The stage on show: the one a link names, else the stage the event is in.
  const askedSection = searchParams.get("section") as SectionId | null;
  const askedStage = askedSection && SECTION_TITLES[askedSection] ? SECTION_STAGE[askedSection] : undefined;
  const selected = chosen ?? askedStage ?? Math.min(progress.current, BUILT_STAGES);
  const stageTasksShown = progress.byStage[selected] ?? [];

  // Only the next unfinished section of a stage starts open; a card's link can name one.
  const [openedStages, setOpenedStages] = useState<Set<number>>(() => new Set());
  if (ctx && openSections !== undefined && selected <= BUILT_STAGES && !openedStages.has(selected)) {
    const first = sectionOrder(ctx, selected).find((id) => (progress.byStage[selected] ?? []).some((t) => t.section === id));
    setOpenedStages((prev) => new Set([...prev, selected]));
    if (first) setOpenSections((prev) => new Set([...(prev ?? []), first]));
  }
  if (ctx && openSections === undefined) {
    const first = sectionOrder(ctx, selected).find((id) => stageTasksShown.some((t) => t.section === id));
    const start = askedSection && SECTION_TITLES[askedSection] ? askedSection : first;
    setOpenSections(new Set(start ? [start] : []));
    setOpenedStages(new Set([selected]));
    // Hold the stage on show, so finishing a stage doesn't move the page.
    setChosen(selected);
  }

  const goTo = useCallback((section: SectionId) => {
    setChosen(SECTION_STAGE[section]);
    setOpenSections((prev) => new Set([...(prev ?? []), section]));
    requestAnimationFrame(() => {
      document.getElementById(`section-${section}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      document.getElementById(`heading-${section}`)?.focus({ preventScroll: true });
    });
  }, []);

  const scrolledTo = useRef(false);
  useEffect(() => {
    const asked = searchParams.get("section");
    if (!ctx || scrolledTo.current || !asked) return;
    scrolledTo.current = true;
    requestAnimationFrame(() => document.getElementById(`section-${asked}`)?.scrollIntoView({ block: "start" }));
  }, [ctx, searchParams]);

  // The register's Stage column is filled by the app.
  const stageTried = useRef<number | undefined>(undefined);
  const wantedStage = progress.current;
  useEffect(() => {
    if (!ctx || !editable || incident.status !== "Open") return;
    if (incident.stage === wantedStage || stageTried.current === wantedStage) return;
    stageTried.current = wantedStage;
    void save(`Moved ${incident.ref} to stage ${wantedStage}`, () => setStage(incident, wantedStage), ["incident"]);
  }, [ctx, editable, incident, wantedStage, save]);

  // Milestones the records show are done are filled in by the app, with the day
  // the records give, so nobody records a date the app already knows.
  const settleTried = useRef<Set<number>>(new Set());
  const settleKey = ctx && editable ? milestonesToSettle(ctx).map((m) => `${m.plan.id}:${m.day}`).join(",") : "";
  useEffect(() => {
    if (!ctx || !editable || !settleKey) return;
    const fresh = milestonesToSettle(ctx).filter((m) => !settleTried.current.has(m.plan.id));
    if (fresh.length === 0) return;
    for (const m of fresh) settleTried.current.add(m.plan.id);
    void save(`Filled in ${fresh.map((m) => m.plan.title).join(", ")}`, () => settleMilestones(fresh), ["plan"]);
  }, [ctx, editable, settleKey, save]);

  // Every event has its folder in Reporting Form Library > Investigations. Opening the event
  // makes it; an older event gets it the first time its lead opens it here.
  const folderTried = useRef(false);
  const folderReady = isEventFolder(incident.folderLink, incident.ref);
  useEffect(() => {
    if (!ctx || !editable || folderReady || folderTried.current) return;
    folderTried.current = true;
    void save(
      `Made the folder for ${incident.ref}`,
      () => makeEventFolder(incident, (url) => updateIncident(incident, { FolderLink: url })),
      ["incident"],
    );
  }, [ctx, editable, folderReady, incident, save]);

  const toggle = (id: SectionId) =>
    setOpenSections((prev) => {
      const next = new Set(prev ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const clock = reportClock(incident, todayKey());
  const notes = STAGES.map((_, i) => {
    const stage = i + 1;
    if (progress.done[i]) return "Done";
    if (stage > BUILT_STAGES) return "Not built yet";
    return ctx ? `${(progress.byStage[stage] ?? []).length} left` : "Loading";
  });
  const missing = ctx ? missingSetup(ctx) : [];
  const stageProps: StageProps | undefined = ctx ? { ctx, access, actor, editable, save, tasks } : undefined;
  const suggest = useMemo(() => (ctx ? (key: string) => knownValues(ctx, actor, key) : () => []), [ctx, actor]);
  const facts = [
    { label: undefined, value: [incident.location, incident.clientName].filter(Boolean).join(", ") || undefined },
    { label: "Happened", value: incident.eventAt ? formatDateTime(incident.eventAt) : undefined },
    { label: "Lead", value: incident.leadName },
    { label: "Report due", value: incident.reportDue ? formatDay(incident.reportDue) : undefined },
  ].filter((f) => f.value);

  async function repair() {
    if (!ctx) return;
    setRepairing(true);
    let problems: string[] = [];
    await save("Added the missing set-up rows", async () => {
      problems = await ensureEventSetup(incident, ctx.lib, actor);
      if (problems.length) throw new Error(`Couldn't add ${problems.join(", ")}.`);
    });
    setRepairing(false);
  }

  return (
    <SuggestContext.Provider value={suggest}>
    <div>
      <LiveStatus>{saved.count > 0 ? `${saved.label}. Save ${saved.count} completed.` : ""}</LiveStatus>
      <div className="bg-band text-white">
        <div className="mx-auto w-full max-w-[1280px] px-4 pt-6 pb-8 sm:px-8 sm:pt-8">
          <Link to="/" className="inline-flex items-center gap-1 rounded-[6px] font-semibold text-white outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            <ChevronLeftIcon className="size-5" aria-hidden="true" /> All events
          </Link>
          <div className="mt-4 flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <LevelPill level={incident.level} />
                <span className="text-lg text-band-quiet">{incident.ref}</span>
              </div>
              <h1 className="mt-2 text-[34px] leading-[1.1] sm:text-[46px]">{incident.title ?? incident.ref}</h1>
              {incident.summary && <p className="mt-2 max-w-3xl text-[17px] whitespace-pre-line text-band-quiet">{incident.summary}</p>}
              <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-[17px]">
                {facts.map((f) => (
                  <div key={f.label ?? "where"} className="flex gap-1.5">
                    {f.label ? <dt className="text-band-quiet">{f.label}</dt> : <dt className="sr-only">Where</dt>}
                    <dd className="font-semibold">{f.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-5 flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!ctx}
                  onClick={() => setShowForms(true)}
                  className="h-10 rounded-[10px] border-white bg-transparent font-semibold text-white hover:bg-white/10 hover:text-white disabled:opacity-60"
                >
                  <FileTextIcon aria-hidden="true" />
                  Forms
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!ctx}
                  onClick={() => setShowPhotos(true)}
                  className="h-10 rounded-[10px] border-white bg-transparent font-semibold text-white hover:bg-white/10 hover:text-white disabled:opacity-60"
                >
                  <CameraIcon aria-hidden="true" />
                  Photos
                </Button>
                {folderReady && (
                  <Button
                    asChild
                    variant="outline"
                    className="h-10 rounded-[10px] border-white bg-transparent font-semibold text-white hover:bg-white/10 hover:text-white"
                  >
                    <a href={eventFolderUrl(incident.ref)} target="_blank" rel="noreferrer noopener">
                      Folder <ExternalLinkIcon aria-hidden="true" />
                      <span className="sr-only">(opens the event&apos;s folder in a new tab)</span>
                    </a>
                  </Button>
                )}
                {editable && ctx && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditing(true)}
                    className="h-10 rounded-[10px] border-white bg-transparent font-semibold text-white hover:bg-white/10 hover:text-white"
                  >
                    Edit event facts
                  </Button>
                )}
              </div>
            </div>
            <Gauge clock={clock} due={incident.reportDue} tone="band" size="lg" className="self-center md:self-start" />
          </div>
          <div className="mt-8">
            <StagePipe done={progress.done} current={progress.current} selected={selected} notes={notes} onSelect={setChosen} />
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
        {listsError !== undefined && !ctx ? (
          <ConnectorErrorState error={listsError} connector="SharePoint" action={<Button onClick={retryLists}>Try again</Button>} />
        ) : !ctx || !stageProps ? (
          <div role="status" aria-label="Loading Stage 1" className="space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : selected > BUILT_STAGES ? (
          <NotBuilt stage={selected} onBack={() => setChosen(Math.min(progress.current, BUILT_STAGES))} />
        ) : (
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_330px]">
            <div className="min-w-0">
              {selected === 1 && editable && missing.length > 0 && (
                <div className="mb-6 flex flex-wrap items-center gap-3 rounded-[12px] bg-late-bg px-4 py-3 text-late">
                  <p className="font-semibold">This event is missing {missing.join(", ")}.</p>
                  <Button type="button" variant="outline" disabled={repairing} onClick={() => void repair()} className="rounded-[10px] border-late font-semibold text-late">
                    {repairing && <Loader2Icon className="animate-spin" aria-hidden="true" />}
                    Add the missing rows
                  </Button>
                </div>
              )}
              <h2 className="sr-only">
                Stage {selected}: {STAGES[selected - 1]}
              </h2>
              {selected === 4 && ctx.level === 2 && !briefingsShown(ctx) && (
                <AddBriefingPrompt props={stageProps} onAdded={() => setOpenSections((prev) => new Set([...(prev ?? []), "briefing"]))} />
              )}
              {sectionOrder(ctx, selected).map((id) => {
                const checks = id === "checks" ? stageOneChecks(ctx) : undefined;
                const checkStage = { checks2: 2, checks3: 3, checks4: 4, checks5: 5, checks6: 6, checks7: 7 }[id as string];
                const left =
                  id === "checks"
                    ? checks!.filter((c) => !c.done).length
                    : checkStage
                      ? checksLeft(ctx, checkStage)
                      : (progress.byStage[SECTION_STAGE[id]] ?? []).filter((t) => t.section === id).length;
                const optional = optionalSection(ctx, id);
                const master = id === "master" ? checklistCount(ctx) : undefined;
                const note = checks
                  ? `${checks.filter((c) => c.done).length} of ${checks.length} done`
                  : master
                    ? `${master.done} of ${master.total} done`
                    : id === "custody" && !optional
                      ? `${ctx.custody.length} ${ctx.custody.length === 1 ? "handover" : "handovers"}`
                      : undefined;
                return (
                  <SectionShell
                    key={id}
                    id={id}
                    title={SECTION_TITLES[id]}
                    left={left}
                    open={openSections?.has(id) ?? false}
                    onToggle={toggle}
                    note={note}
                    optional={optional}
                  >
                    {id === "level" && <LevelSection props={stageProps} />}
                    {id === "lead" && <LeadSection props={stageProps} />}
                    {id === "interim" && <InterimSection props={stageProps} />}
                    {id === "statutory" && <StatutorySection props={stageProps} />}
                    {id === "authority" && <AuthoritySection props={stageProps} />}
                    {id === "scope" && <ScopeSection props={stageProps} />}
                    {id === "preservation" && <PreservationSection props={stageProps} />}
                    {id === "checks" && <ChecksSection props={stageProps} />}
                    {id === "evidence" && <EvidenceSection props={stageProps} onAddPhotos={() => setShowPhotos(true)} />}
                    {id === "custody" && <CustodySection props={stageProps} />}
                    {id === "checks2" && <StageChecks props={stageProps} stage={2} />}
                    {id === "people" && <PeopleSection props={stageProps} />}
                    {id === "checks3" && <StageChecks props={stageProps} stage={3} />}
                    {id === "briefing" && <BriefingSection props={stageProps} />}
                    {id === "timeline" && <TimelineSection props={stageProps} />}
                    {id === "change" && <ChangeSection props={stageProps} />}
                    {id === "workdone" && <WorkDoneSection props={stageProps} />}
                    {id === "barriers" && <BarriersSection props={stageProps} />}
                    {id === "whys" && <WhysSection props={stageProps} />}
                    {id === "causes" && <CausesSection props={stageProps} />}
                    {id === "individual" && <IndividualSection props={stageProps} />}
                    {id === "gate" && <GateSection props={stageProps} />}
                    {id === "checks4" && <StageChecks props={stageProps} stage={4} />}
                    {id === "actions" && <ActionsSection props={stageProps} />}
                    {id === "learning" && <LearningSection props={stageProps} />}
                    {id === "checks5" && <StageChecks props={stageProps} stage={5} />}
                    {id === "report" && <ReportSection props={stageProps} />}
                    {id === "accuracy" && <AccuracySection props={stageProps} />}
                    {id === "checks6" && <StageChecks props={stageProps} stage={6} />}
                    {id === "signoff" && <SignOffSection props={stageProps} />}
                    {id === "told" && <ToldSection props={stageProps} />}
                    {id === "lessons" && <LessonsSection props={stageProps} />}
                    {id === "contacts" && <Notifications props={stageProps} stageOneNotes={false} />}
                    {id === "checks7" && <StageChecks props={stageProps} stage={7} />}
                    {id === "effect" && <EffectSection props={stageProps} />}
                    {id === "timescales" && <TimescalesSection props={stageProps} />}
                    {id === "master" && <MasterSection props={stageProps} />}
                  </SectionShell>
                );
              })}
              {!editable && (
                <p className="mt-6 text-sm text-quiet">
                  {access.role === "director"
                    ? "Directors can read this event, except statements, and record decisions."
                    : "Only the HSE Lead and this event's lead investigator can change it."}
                </p>
              )}
            </div>
            <div className="min-w-0">
              <aside aria-labelledby="left-heading" className="rounded-[18px] bg-soft p-5 lg:sticky lg:top-4">
                <h2 id="left-heading" className="text-[21px] leading-tight">
                  {stageTasksShown.length === 0
                    ? "This stage is done"
                    : `${stageTasksShown.length} ${stageTasksShown.length === 1 ? "thing" : "things"} left in this stage`}
                </h2>
                {stageTasksShown.length > 0 && (
                  <ul className="mt-3 divide-y divide-line border-t border-line">
                    {stageTasksShown.map((task) => (
                      <li key={task.id}>
                        <button
                          type="button"
                          onClick={() => goTo(task.section)}
                          className="flex w-full items-start gap-2.5 py-2.5 text-left font-semibold text-link underline underline-offset-4 outline-none hover:text-band focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          <SquareIcon className="mt-0.5 size-5 shrink-0 text-quiet" aria-hidden="true" />
                          {task.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {stageTasksShown.length === 0 && selected < BUILT_STAGES ? (
                  <Button
                    type="button"
                    onClick={() => {
                      setChosen(selected + 1);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="mt-4 h-11 rounded-[10px] px-5 text-base font-semibold"
                  >
                    Go to {STAGES[selected].toLowerCase()}
                  </Button>
                ) : selected < 8 ? (
                  <p className="mt-4 text-sm text-quiet">
                    Next: Stage {selected + 1} {STAGES[selected]}
                    {selected + 1 > BUILT_STAGES ? ", not built yet." : "."}
                  </p>
                ) : null}
                {ctx && <FormsCard ctx={ctx} onOpen={() => setShowForms(true)} />}
              </aside>
              <Timetable props={stageProps} />
            </div>
          </div>
        )}
      </div>
      {editing && stageProps && <EditFactsDialog props={stageProps} onClose={() => setEditing(false)} />}
      {showForms && ctx && <FormsDialog ctx={ctx} canSave={editable} onClose={() => setShowForms(false)} />}
      {showPhotos && stageProps && <PhotosDialog props={stageProps} onClose={() => setShowPhotos(false)} />}
    </div>
    </SuggestContext.Provider>
  );
}

function NotBuilt({ stage, onBack }: { stage: number; onBack: () => void }) {
  return (
    <div className="mx-auto max-w-xl rounded-[18px] border-2 border-dashed border-line px-6 py-12 text-center">
      <h2 className="text-[28px]">
        Stage {stage}: {STAGES[stage - 1]}
      </h2>
      <p className="mt-2 text-quiet">Not built yet. It comes in Phase {PHASE_FOR_STAGE[stage]}.</p>
      <Button type="button" variant="outline" onClick={onBack} className="mt-6 rounded-[10px] font-semibold">
        Back to the stage in progress
      </Button>
    </div>
  );
}
