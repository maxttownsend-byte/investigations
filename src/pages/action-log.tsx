// The action log: every corrective action from every event, soonest first.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ConnectorErrorState } from "@/components/states";
import { ActionTable } from "@/components/event/actions-section";
import { useShellAccess } from "@/lib/shell-access";
import { retryRead } from "@/lib/recover";
import { canSeeEvent, useAllActions, useIncidents } from "@/lib/queries";
import { todayKey } from "@/lib/dates";
import type { ActionRow, Incident } from "@/lib/model";
import { ACTION_CLOSED, actionDue, actionLate } from "@/lib/rules";
import { cn } from "@/lib/utils";

type Filter = "open" | "late" | "closed" | "all";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "late", label: "Late" },
  { id: "closed", label: "Closed" },
];

/** Open actions by the date that counts, soonest first; closed ones after, latest closed first. */
function soonestFirst(a: ActionRow, b: ActionRow): number {
  const aClosed = a.status === ACTION_CLOSED;
  const bClosed = b.status === ACTION_CLOSED;
  if (aClosed !== bClosed) return aClosed ? 1 : -1;
  if (aClosed) return (b.closedAt ?? "").localeCompare(a.closedAt ?? "");
  const ad = actionDue(a) ?? "9999-12-31";
  const bd = actionDue(b) ?? "9999-12-31";
  return ad.localeCompare(bd) || (a.incidentRef ?? "").localeCompare(b.incidentRef ?? "") || a.ref.localeCompare(b.ref);
}

export function ActionLogPage() {
  const access = useShellAccess();
  const incidents = useIncidents();
  const actions = useAllActions();
  const [filter, setFilter] = useState<Filter>("all");
  const today = todayKey();

  useEffect(() => {
    document.title = "Action log, Investigations";
    return () => {
      document.title = "Investigations";
    };
  }, []);

  const byId = useMemo(() => new Map((incidents.data ?? []).map((i) => [i.id, i])), [incidents.data]);
  const visible = useMemo(
    () =>
      (actions.data ?? []).filter((a) => {
        const incident = a.incidentId !== undefined ? byId.get(a.incidentId) : undefined;
        return !!incident && canSeeEvent(access, incident);
      }),
    [actions.data, byId, access],
  );
  const open = visible.filter((a) => a.status !== ACTION_CLOSED);
  const late = visible.filter((a) => actionLate(a, today));
  const shown = visible
    .filter((a) =>
      filter === "all" ? true : filter === "open" ? a.status !== ACTION_CLOSED : filter === "late" ? actionLate(a, today) : a.status === ACTION_CLOSED,
    )
    .sort(soonestFirst);

  const failed = incidents.error ?? actions.error;
  const headline = `${open.length} ${open.length === 1 ? "action" : "actions"} open, ${late.length === 0 ? "none" : late.length} late`;

  return (
    <div>
      <div className="bg-band text-white">
        <div className="mx-auto w-full max-w-[1280px] px-4 py-10 sm:px-8">
          <h1 className="text-[34px] leading-[1.1] sm:text-[46px]">{incidents.data && actions.data ? headline : "Action log"}</h1>
          <p className="mt-2 text-[17px] text-band-quiet">Every corrective action from every event. Late ones go to the Managing Director.</p>
        </div>
      </div>
      <div className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
        {failed ? (
          <ConnectorErrorState
            error={failed}
            connector="SharePoint"
            action={
              <Button
                onClick={() =>
                  retryRead(failed, () => {
                    void incidents.refetch();
                    void actions.refetch();
                  })
                }
              >
                Try again
              </Button>
            }
          />
        ) : !incidents.data || !actions.data ? (
          <div role="status" aria-label="Loading the action log" className="space-y-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : (
          <>
            <div role="group" aria-label="Show" className="mb-6 flex flex-wrap gap-2">
              {FILTERS.map((f) => {
                const count = f.id === "all" ? visible.length : f.id === "open" ? open.length : f.id === "late" ? late.length : visible.length - open.length;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={filter === f.id}
                    onClick={() => setFilter(f.id)}
                    className={cn(
                      "min-h-10 rounded-[10px] border px-4 font-semibold outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      filter === f.id ? "border-link bg-link text-white" : "border-control-border bg-white text-ink hover:bg-soft",
                    )}
                  >
                    {f.label} ({count})
                  </button>
                );
              })}
            </div>
            {shown.length === 0 ? (
              <p className="text-quiet">
                {visible.length === 0 ? "No actions yet. Actions are added in Stage 5 of an event." : "No actions match this filter."}
              </p>
            ) : (
              <ActionTable
                actions={shown}
                today={today}
                eventCell={(row) => <EventLink incident={row.incidentId !== undefined ? byId.get(row.incidentId) : undefined} />}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function EventLink({ incident }: { incident?: Incident }) {
  if (!incident) return null;
  return (
    <Link
      to={`/events/${incident.id}?section=actions`}
      title={incident.title}
      className="font-semibold text-link underline underline-offset-4 outline-none hover:text-band focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {incident.ref}
    </Link>
  );
}
