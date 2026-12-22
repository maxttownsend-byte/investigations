import { useMemo, useState } from "react";
import { retryRead } from "@/lib/recover";
import { Link } from "react-router-dom";
import { ChevronRightIcon, PlusIcon, SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConnectorErrorState } from "@/components/states";
import { DeadlineWhen, DueChip, LevelPill } from "@/components/brand";
import { Gauge } from "@/components/gauge";
import { MiniPipe } from "@/components/pipe";
import { OpenInvestigationDialog, type OpenPrefill } from "@/components/open-investigation";
import { useShellAccess } from "@/lib/shell-access";
import {
  canSeeEvent,
  canSeeStatements,
  useEventLists,
  useIncidents,
  useLeads,
  useLibrary,
  useReports,
  type Access,
  type EventListsState,
} from "@/lib/queries";
import { dayDiff, formatDateTime, formatDay, londonDayKey, todayKey } from "@/lib/dates";
import type { Incident, Report } from "@/lib/model";
import {
  BUILT_STAGES,
  eventDeadlines,
  makeCtx,
  progressOf,
  reportClock,
  sortDeadlines,
  STAGES,
  type Deadline,
  type Library,
  type Progress,
} from "@/lib/rules";
import type { Lead } from "@/lib/model";
import { cn } from "@/lib/utils";

const FILTERS = ["All", "Open", "Signed off", "Closed"] as const;
type Filter = (typeof FILTERS)[number];

function headline(late: number, today: number): string {
  const latePart =
    late === 0 ? "No deadlines have passed" : `${late} ${late === 1 ? "deadline has" : "deadlines have"} passed`;
  const todayPart = today === 0 ? "none is today" : `${today} ${today === 1 ? "is" : "are"} today`;
  return `${latePart} and ${todayPart}`;
}

function byNewest(a: Incident, b: Incident) {
  return (b.registerNo ?? 0) - (a.registerNo ?? 0) || b.id - a.id;
}

export function HomePage() {
  const access = useShellAccess();
  const incidents = useIncidents();
  const library = useLibrary();
  const leads = useLeads();
  const reports = useReports();
  const [openDialog, setOpenDialog] = useState(false);
  const [prefill, setPrefill] = useState<OpenPrefill | undefined>(undefined);

  const visible = useMemo(
    () => (incidents.data ?? []).filter((i) => canSeeEvent(access, i)).sort(byNewest),
    [incidents.data, access],
  );
  const active = visible
    .filter((i) => i.status !== "Closed")
    .sort((a, b) => Number(a.status === "Signed off") - Number(b.status === "Signed off") || byNewest(a, b));
  const listsMap = useEventLists(
    active.map((i) => i.id),
    {
      skip: ["custody"],
      canReadStatements: (id) => {
        const incident = active.find((i) => i.id === id);
        return incident ? canSeeStatements(access, incident) : false;
      },
    },
  );
  const canOpen = access.role === "hse";

  function startOpen(report?: Report) {
    setPrefill(report ? { report } : undefined);
    setOpenDialog(true);
  }

  const failed = incidents.error ?? library.error;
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
              })
            }
          >
            Try again
          </Button>
        }
      />
    );
  }

  const ready = !!incidents.data && !!library.data && !!leads.data;
  const deadlines: Deadline[] = [];
  let pendingLists = 0;
  const failedRefs: string[] = [];
  if (ready) {
    for (const incident of active) {
      const state = listsMap.get(incident.id);
      if (state?.lists) deadlines.push(...eventDeadlines(incident, library.data!, state.lists));
      else if (state?.error) failedRefs.push(incident.ref);
      else pendingLists += 1;
    }
  }
  const sorted = sortDeadlines(deadlines);
  const lateCount = sorted.filter((d) => d.late).length;
  const todayCount = sorted.filter((d) => d.today).length;

  return (
    <div>
      <section aria-labelledby="headline" className="bg-band text-white">
        <div className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8 sm:py-10">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            {ready && pendingLists === 0 ? (
              <h1 id="headline" className="text-[34px] leading-[1.08] sm:text-[48px]">
                {headline(lateCount, todayCount)}
              </h1>
            ) : (
              <h1 id="headline" className="text-[34px] leading-[1.08] sm:text-[48px]">
                <span className="sr-only">Checking the deadlines</span>
                <Skeleton aria-hidden="true" className="h-12 w-[min(36rem,80vw)] bg-white/20" />
              </h1>
            )}
            {canOpen && (
              <Button
                type="button"
                onClick={() => startOpen()}
                className="h-12 self-start rounded-[10px] bg-white px-5 text-[17px] font-semibold text-band hover:bg-white/90 sm:self-auto"
              >
                <PlusIcon aria-hidden="true" /> Open an investigation
              </Button>
            )}
          </div>
          {failedRefs.length > 0 && (
            <p className="mt-3 rounded-[10px] bg-white px-3 py-2 font-semibold text-late">
              Couldn't load the timetable for {failedRefs.join(", ")}, so the count above leaves them out.
            </p>
          )}
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {!ready &&
              [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72 rounded-[18px] bg-white/20" aria-hidden="true" />)}
            {ready && active.length === 0 && (
              <p className="rounded-[18px] bg-white/10 p-6 text-band-quiet sm:col-span-2 xl:col-span-4">
                No open events.
              </p>
            )}
            {ready &&
              active.map((incident) => (
                <EventCard
                  key={incident.id}
                  incident={incident}
                  lib={library.data!}
                  leads={leads.data!}
                  state={listsMap.get(incident.id)}
                />
              ))}
          </div>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-[1280px] gap-10 px-4 py-10 sm:px-8 lg:grid-cols-2 lg:gap-12">
        <DeadlinesPanel deadlines={sorted} loading={!ready || pendingLists > 0} />
        <NewReports reports={reports} incidents={incidents.data ?? []} canOpen={canOpen} onOpen={startOpen} />
      </div>

      <div className="mx-auto w-full max-w-[1280px] px-4 pb-16 sm:px-8">
        <Register
          incidents={visible}
          lib={library.data}
          leads={leads.data}
          listsMap={listsMap}
          loading={!ready}
        />
      </div>

      <OpenInvestigationDialog open={openDialog} onOpenChange={setOpenDialog} prefill={prefill} access={access as Access} />
    </div>
  );
}

function progressFor(incident: Incident, lib: Library | undefined, leads: Lead[] | undefined, state?: EventListsState): Progress {
  const ctx = lib && leads && state?.lists ? makeCtx(incident, lib, leads, state.lists) : undefined;
  return progressOf(incident, ctx);
}

function EventCard({
  incident,
  lib,
  leads,
  state,
}: {
  incident: Incident;
  lib: Library;
  leads: Lead[];
  state?: EventListsState;
}) {
  const progress = progressFor(incident, lib, leads, state);
  const clock = reportClock(incident, todayKey());
  const next = progress.tasks[0];
  const stage = progress.current;
  const href = next ? `/events/${incident.id}?section=${next.section}` : `/events/${incident.id}`;
  const nextLabel = state?.error
    ? "Couldn't load this event's records"
    : !state?.lists && incident.status === "Open"
      ? "Checking"
      : next
        ? next.label
        : stage > BUILT_STAGES && stage <= 8 && incident.status === "Open"
          ? `${STAGES[stage - 1]}: not built yet`
          : incident.status === "Signed off"
            ? "Feedback and close"
            : "Open the event";
  return (
    <article className="flex flex-col rounded-[18px] bg-white p-5 text-ink" aria-labelledby={`card-${incident.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <LevelPill level={incident.level} />
            <span className="text-quiet">{incident.ref}</span>
          </div>
          <h2 id={`card-${incident.id}`} className="mt-2 text-[23px] leading-[1.15]">
            {incident.title ?? incident.ref}
          </h2>
          {incident.location && <p className="mt-1 text-quiet">{incident.location}</p>}
        </div>
        <Gauge clock={clock} due={incident.reportDue} tone="card" />
      </div>
      <MiniPipe done={progress.done} current={progress.current} className="mt-auto pt-6" />
      <Link
        to={href}
        className="mt-3 flex items-center justify-between gap-3 rounded-[12px] bg-soft px-4 py-3 outline-none hover:bg-[#E6EEF2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="min-w-0">
          <span className="block text-sm text-quiet">Next in stage {stage}</span>
          <span className="block font-semibold leading-snug">{nextLabel}</span>
          <span className="sr-only">, {incident.ref}</span>
        </span>
        <ChevronRightIcon className="size-5 shrink-0" aria-hidden="true" />
      </Link>
    </article>
  );
}

function DeadlinesPanel({ deadlines, loading }: { deadlines: Deadline[]; loading: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? deadlines : deadlines.slice(0, 6);
  return (
    <section aria-labelledby="deadlines-heading">
      <div className="flex items-baseline justify-between gap-4 border-b border-line pb-3">
        <h2 id="deadlines-heading" className="text-[28px] leading-tight">
          Deadlines
        </h2>
        {deadlines.length > 6 && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll((a) => !a)}
            className="font-semibold text-link underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {all ? "Show fewer" : `Show all ${deadlines.length}`}
          </button>
        )}
      </div>
      {loading ? (
        <div role="status" aria-label="Loading the deadlines" className="space-y-3 pt-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : deadlines.length === 0 ? (
        <p className="pt-4 text-quiet">No open deadlines.</p>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((d) => (
            <li key={d.id} className="grid grid-cols-[84px_minmax(0,1fr)_auto] items-start gap-4 py-4">
              <DeadlineWhen days={d.days} day={d.day} />
              <div className="min-w-0">
                <Link
                  to={`/events/${d.incidentId}`}
                  className="font-semibold text-ink underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {d.label}
                </Link>
                <p className="text-quiet">
                  {d.ref}
                  {d.eventTitle ? `, ${d.eventTitle}` : ""}
                  {d.at ? ` · due ${formatDateTime(d.at)}` : ""}
                </p>
              </div>
              <LevelPill level={d.level} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NewReports({
  reports,
  incidents,
  canOpen,
  onOpen,
}: {
  reports: ReturnType<typeof useReports>;
  incidents: Incident[];
  canOpen: boolean;
  onOpen: (report: Report) => void;
}) {
  const linked = new Set(incidents.map((i) => i.sourceReportId).filter((n): n is number => n !== undefined));
  const fresh = (reports.data ?? [])
    .filter((r) => !linked.has(r.id) && (!r.status || r.status === "Not started"))
    .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0) || b.id - a.id);
  return (
    <section aria-labelledby="reports-heading">
      <div className="flex items-baseline justify-between gap-4 border-b border-line pb-3">
        <h2 id="reports-heading" className="text-[28px] leading-tight">
          New reports
        </h2>
        <span className="text-quiet">From the Reporting form</span>
      </div>
      {reports.isPending ? (
        <div role="status" aria-label="Loading new reports" className="space-y-3 pt-4">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : reports.isError ? (
        <ConnectorErrorState error={reports.error} connector="SharePoint" action={<Button onClick={() => retryRead(reports.error, () => void reports.refetch())}>Try again</Button>} className="py-8" />
      ) : fresh.length === 0 ? (
        <p className="pt-4 text-quiet">No new reports.</p>
      ) : (
        <ul className="divide-y divide-line">
          {fresh.map((r) => (
            <li key={r.id} className="flex items-start gap-4 py-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{r.title ?? "Untitled report"}</p>
                {r.description && <p className="line-clamp-3 whitespace-pre-line text-quiet">{r.description}</p>}
                <p className="text-quiet">
                  {[r.category, r.severity].filter(Boolean).join(", ")}
                  {r.category || r.severity ? ". " : ""}
                  {[r.submittedBy, r.createdAt ? formatDateTime(r.createdAt) : undefined].filter(Boolean).join(", ")}
                </p>
              </div>
              {canOpen && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpen(r)}
                  className="h-10 shrink-0 rounded-[10px] font-semibold"
                  aria-label={`Open an investigation from the report ${r.title ?? "with no title"}`}
                >
                  Open
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Register({
  incidents,
  lib,
  leads,
  listsMap,
  loading,
}: {
  incidents: Incident[];
  lib?: Library;
  leads?: Lead[];
  listsMap: Map<number, EventListsState>;
  loading: boolean;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const today = todayKey();
  const q = query.trim().toLowerCase();
  const rows = incidents.filter((i) => {
    if (filter !== "All" && i.status !== filter) return false;
    if (!q) return true;
    return [i.ref, i.title, i.location, i.eventType, i.leadName, i.summary, i.clientName]
      .filter(Boolean)
      .some((v) => v!.toLowerCase().includes(q));
  });

  return (
    <section aria-labelledby="register-heading">
      <div className="flex flex-col gap-4 border-b border-line pb-4 md:flex-row md:items-center md:justify-between">
        <h2 id="register-heading" className="text-[28px] leading-tight">
          Incident register
        </h2>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative">
            <label htmlFor="register-search" className="sr-only">
              Search the register
            </label>
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-quiet" aria-hidden="true" />
            <Input
              id="register-search"
              type="search"
              placeholder="Search the register"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-11 w-full rounded-[10px] pl-9 text-base sm:w-64"
            />
          </div>
          <div role="group" aria-label="Show events" className="inline-flex overflow-hidden rounded-[10px] border border-control-border">
            {FILTERS.map((f, i) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "px-4 py-2.5 font-semibold outline-none focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink",
                  i > 0 && "border-l border-control-border",
                  filter === f ? "bg-link text-white" : "bg-white text-ink hover:bg-soft",
                )}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {loading ? "" : `${rows.length} ${rows.length === 1 ? "event" : "events"} shown`}
      </p>
      {loading ? (
        <div role="status" aria-label="Loading the register" className="space-y-3 pt-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="py-6 text-quiet">{incidents.length === 0 ? "No events in the register yet." : "No events match."}</p>
      ) : (
        <>
          <Table className="hidden text-[16px] md:table">
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="text-quiet">Reference</TableHead>
                <TableHead scope="col" className="text-quiet">Event</TableHead>
                <TableHead scope="col" className="text-quiet">Level</TableHead>
                <TableHead scope="col" className="text-quiet">Progress</TableHead>
                <TableHead scope="col" className="text-quiet">Report due</TableHead>
                <TableHead scope="col" className="text-quiet">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((i) => {
                const progress = progressFor(i, lib, leads, listsMap.get(i.id));
                const open = i.status === "Open" && !i.signedOffAt;
                return (
                  <TableRow key={i.id} className="align-top">
                    <TableHead scope="row" className="py-4 font-normal">
                      <Link to={`/events/${i.id}`} className="font-semibold text-link underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                        {i.ref}
                      </Link>
                    </TableHead>
                    <TableCell className="py-4 whitespace-normal">
                      <p className="font-semibold">{i.title ?? ""}</p>
                      <p className="text-quiet">
                        {[i.eventType, i.eventAt ? formatDay(londonDayKey(i.eventAt)) : undefined].filter(Boolean).join(", ")}
                      </p>
                    </TableCell>
                    <TableCell className="py-4">
                      <LevelPill level={i.level} />
                    </TableCell>
                    <TableCell className="w-56 py-4">
                      <MiniPipe done={progress.done} current={progress.current} />
                      <p className="mt-1 text-quiet">{STAGES[progress.current - 1]}</p>
                    </TableCell>
                    <TableCell className="py-4 whitespace-nowrap">
                      {i.reportDue ? formatDay(i.reportDue) : <span className="text-quiet">Not set</span>}
                      {open && i.reportDue && <DueChip days={dayDiff(today, i.reportDue)} className="ml-2" />}
                    </TableCell>
                    <TableCell className="py-4">{i.status ?? ""}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <ul className="divide-y divide-line md:hidden">
            {rows.map((i) => {
              const progress = progressFor(i, lib, leads, listsMap.get(i.id));
              const open = i.status === "Open" && !i.signedOffAt;
              return (
                <li key={i.id} className="py-4">
                  <div className="flex items-center justify-between gap-3">
                    <Link to={`/events/${i.id}`} className="font-semibold text-link underline underline-offset-4">
                      {i.ref}
                    </Link>
                    <LevelPill level={i.level} />
                  </div>
                  <p className="mt-1 font-semibold">{i.title ?? ""}</p>
                  <p className="text-quiet">
                    {[i.eventType, i.eventAt ? formatDay(londonDayKey(i.eventAt)) : undefined, i.status].filter(Boolean).join(" · ")}
                  </p>
                  <MiniPipe done={progress.done} current={progress.current} className="mt-3" />
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-quiet">
                    <span>{STAGES[progress.current - 1]}</span>
                    <span aria-hidden="true">·</span>
                    <span>Report due {i.reportDue ? formatDay(i.reportDue) : "not set"}</span>
                    {open && i.reportDue && <DueChip days={dayDiff(today, i.reportDue)} />}
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
