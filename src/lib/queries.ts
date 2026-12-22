// Server data for the app, owned by TanStack Query. Nothing is kept in the
// browser beyond this session's in-memory cache.
import { useQueries, useQuery } from "@tanstack/react-query";
import { getUser } from "@microsoft/managed-apps/auth";
import {
  INV_ActionsService,
  INV_AnalysisService,
  INV_AnswersService,
  INV_CausesService,
  INV_ContactsService,
  INV_CustodyService,
  INV_DecisionsService,
  INV_EvidenceService,
  INV_IncidentsService,
  INV_LeadsService,
  INV_LibraryService,
  INV_PeopleService,
  INV_PlanService,
  INV_StatementsService,
  INV_TimelineService,
  Office365UsersService,
  ReportingformService,
} from "../../generated";
import { logConnectorFailure } from "@/lib/connector-safety";
import {
  parseActionRow,
  parseAnalysisRow,
  parseAnswerRow,
  parseCauseRow,
  parseContactRow,
  parseCustodyRow,
  parseDecisionRow,
  parseEvidenceRow,
  parseIncident,
  parseLead,
  parseLibraryRow,
  parsePersonRow,
  parsePlanRow,
  parseReport,
  parseStatementRow,
  parseTimelineRow,
  sameEmail,
  text,
  type Incident,
  type Lead,
} from "@/lib/model";
import { readAll } from "@/lib/sp";
import { parseChoicePayload } from "@/lib/choices";
import { buildLibrary, directorRole, isHseLeadRole, type EventLists } from "@/lib/rules";

export const keys = {
  me: ["me"] as const,
  leads: ["sp", "INV_Leads"] as const,
  library: ["sp", "INV_Library"] as const,
  incidents: ["sp", "INV_Incidents"] as const,
  reports: ["sp", "Reporting form"] as const,
  actions: ["sp", "INV_Actions"] as const,
  event: (id: number) => ["sp", "event", id] as const,
  eventList: (id: number, list: EventListName) => ["sp", "event", id, list] as const,
  choices: (source: ChoiceSource, field: string) => ["sp", "choices", source, field] as const,
};

// ---------------------------------------------------------------- who is signed in

export interface Me {
  name: string;
  email?: string;
}

async function loadMe(): Promise<Me> {
  const result = await Office365UsersService.MyProfile_V2();
  if (!result.success) {
    logConnectorFailure("Office365UsersService.MyProfile_V2", "action", result.error);
    throw result.error;
  }
  const profile = result.data;
  const email = text(profile?.mail) ?? text(profile?.userPrincipalName);
  let name = text(profile?.displayName);
  if (!name) {
    try {
      name = text((await getUser()).fullName);
    } catch {
      name = undefined;
    }
  }
  return { name: name ?? email ?? "Signed-in user", email };
}

export function useMe() {
  return useQuery({ queryKey: keys.me, queryFn: loadMe, staleTime: Infinity });
}

// ---------------------------------------------------------------- shared lists

export function useLeads() {
  return useQuery({
    queryKey: keys.leads,
    queryFn: async () =>
      (await readAll("INV_Leads", "INV_LeadsService.getAll", (o) => INV_LeadsService.getAll(o))).map(parseLead),
    staleTime: 5 * 60 * 1000,
  });
}

export function useLibrary() {
  return useQuery({
    queryKey: keys.library,
    queryFn: async () =>
      buildLibrary(
        (await readAll("INV_Library", "INV_LibraryService.getAll", (o) => INV_LibraryService.getAll(o))).map(
          parseLibraryRow,
        ),
      ),
    staleTime: 60 * 60 * 1000,
  });
}

export async function readIncidents(): Promise<Incident[]> {
  const rows = await readAll("INV_Incidents", "INV_IncidentsService.getAll", (o) => INV_IncidentsService.getAll(o));
  return rows.map(parseIncident);
}

export function useIncidents() {
  return useQuery({ queryKey: keys.incidents, queryFn: readIncidents, staleTime: 60 * 1000 });
}

export function useReports() {
  return useQuery({
    queryKey: keys.reports,
    queryFn: async () =>
      (await readAll("Reporting form", "ReportingformService.getAll", (o) => ReportingformService.getAll(o))).map(
        parseReport,
      ),
    staleTime: 60 * 1000,
  });
}

// ---------------------------------------------------------------- one event's rows

export type EventListName = keyof EventLists;
export const EVENT_LISTS: EventListName[] = [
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

async function fetchEventList(id: number, list: EventListName): Promise<EventLists[EventListName]> {
  if (!Number.isInteger(id) || id <= 0) throw new Error("Invalid event ID.");
  const filter = `IncidentID eq ${id}`;
  switch (list) {
    case "plan":
      return (await readAll("INV_Plan", "INV_PlanService.getAll", (o) => INV_PlanService.getAll(o), filter)).map(parsePlanRow);
    case "contacts":
      return (await readAll("INV_Contacts", "INV_ContactsService.getAll", (o) => INV_ContactsService.getAll(o), filter)).map(
        parseContactRow,
      );
    case "decisions":
      return (await readAll("INV_Decisions", "INV_DecisionsService.getAll", (o) => INV_DecisionsService.getAll(o), filter)).map(
        parseDecisionRow,
      );
    case "answers":
      return (await readAll("INV_Answers", "INV_AnswersService.getAll", (o) => INV_AnswersService.getAll(o), filter)).map(
        parseAnswerRow,
      );
    case "people":
      return (await readAll("INV_People", "INV_PeopleService.getAll", (o) => INV_PeopleService.getAll(o), filter)).map(
        parsePersonRow,
      );
    case "evidence":
      return (await readAll("INV_Evidence", "INV_EvidenceService.getAll", (o) => INV_EvidenceService.getAll(o), filter)).map(
        parseEvidenceRow,
      );
    case "custody":
      return (await readAll("INV_Custody", "INV_CustodyService.getAll", (o) => INV_CustodyService.getAll(o), filter)).map(
        parseCustodyRow,
      );
    case "statements":
      return (
        await readAll("INV_Statements", "INV_StatementsService.getAll", (o) => INV_StatementsService.getAll(o), filter)
      ).map(parseStatementRow);
    case "timeline":
      return (await readAll("INV_Timeline", "INV_TimelineService.getAll", (o) => INV_TimelineService.getAll(o), filter)).map(
        parseTimelineRow,
      );
    case "analysis":
      return (await readAll("INV_Analysis", "INV_AnalysisService.getAll", (o) => INV_AnalysisService.getAll(o), filter)).map(
        parseAnalysisRow,
      );
    case "causes":
      return (await readAll("INV_Causes", "INV_CausesService.getAll", (o) => INV_CausesService.getAll(o), filter)).map(
        parseCauseRow,
      );
    case "actions":
      return (await readAll("INV_Actions", "INV_ActionsService.getAll", (o) => INV_ActionsService.getAll(o), filter)).map(
        parseActionRow,
      );
  }
}

/** Every action from every event, for the action log. */
export function useAllActions() {
  return useQuery({
    queryKey: keys.actions,
    queryFn: async () =>
      (await readAll("INV_Actions", "INV_ActionsService.getAll", (o) => INV_ActionsService.getAll(o))).map(parseActionRow),
    staleTime: 30 * 1000,
  });
}

export interface EventListsState {
  lists?: EventLists;
  pending: boolean;
  error?: unknown;
  refetch: () => void;
}

export interface EventListOptions {
  /** Lists this screen doesn't need; they read as empty. */
  skip?: EventListName[];
  /**
   * Whether the signed-in person may read this event's statements. Statements
   * are never read for anyone else; undefined waits until it is known.
   */
  canReadStatements?: (id: number) => boolean | undefined;
}

/** Each event's child rows, read with `IncidentID eq <id>`. */
export function useEventLists(ids: number[], options: EventListOptions = {}): Map<number, EventListsState> {
  const wanted = EVENT_LISTS.filter((list) => !options.skip?.includes(list));
  const results = useQueries({
    queries: ids.flatMap((id) =>
      wanted.map((list) => {
        if (list !== "statements") {
          return {
            queryKey: keys.eventList(id, list) as readonly unknown[],
            queryFn: () => fetchEventList(id, list),
            staleTime: 30 * 1000,
          };
        }
        const allowed = options.canReadStatements?.(id);
        return {
          queryKey: (allowed === false ? [...keys.eventList(id, list), "restricted"] : keys.eventList(id, list)) as readonly unknown[],
          queryFn: () => (allowed ? fetchEventList(id, list) : Promise.resolve(null)),
          enabled: allowed !== undefined,
          staleTime: 30 * 1000,
        };
      }),
    ),
  });
  const map = new Map<number, EventListsState>();
  ids.forEach((id, index) => {
    const slice = results.slice(index * wanted.length, (index + 1) * wanted.length);
    const error = slice.find((r) => r.isError)?.error;
    const ready = slice.every((r) => r.data !== undefined);
    const lists = ready
      ? (Object.fromEntries(
          EVENT_LISTS.map((list) => {
            const at = wanted.indexOf(list);
            return [list, at === -1 ? [] : slice[at].data];
          }),
        ) as unknown as EventLists)
      : undefined;
    map.set(id, {
      lists,
      pending: !ready && !error,
      error,
      refetch: () => slice.forEach((r) => void r.refetch()),
    });
  });
  return map;
}

// ---------------------------------------------------------------- Choice options

export type ChoiceSource = "incidents" | "contacts" | "people";

async function fetchChoices(source: ChoiceSource, field: string): Promise<string[]> {
  const call =
    source === "incidents"
      ? INV_IncidentsService.getReferencedEntity("", field)
      : source === "contacts"
        ? INV_ContactsService.getReferencedEntity("", field)
        : INV_PeopleService.getReferencedEntity("", field);
  const result = await call;
  if (!result.success) {
    const service = source === "incidents" ? "INV_IncidentsService" : source === "contacts" ? "INV_ContactsService" : "INV_PeopleService";
    logConnectorFailure(`${service}.getReferencedEntity`, "table", result.error);
    throw result.error;
  }
  return parseChoicePayload(result.data);
}

/** A Choice column's configured options, read from SharePoint. */
export function useChoices(source: ChoiceSource, field: string) {
  return useQuery({
    queryKey: keys.choices(source, field),
    queryFn: () => fetchChoices(source, field),
    staleTime: Infinity,
  });
}

// ---------------------------------------------------------------- access

export type Role = "hse" | "lead" | "director";

export interface Access {
  me: Me;
  role: Role;
  record: Lead;
  /** The INV_Decisions SignerRole this person signs as. */
  signerRole: string;
}

export type AccessState =
  | { status: "loading" }
  | { status: "error"; error: unknown; source: "profile" | "leads"; retry: () => void }
  | { status: "none"; me: Me }
  | { status: "ok"; access: Access };

export function resolveAccess(me: Me, leads: Lead[]): Access | undefined {
  const rows = leads.filter((l) => l.active && sameEmail(l.email, me.email));
  const hse = rows.find((l) => isHseLeadRole(l.role));
  if (hse) return { me, role: "hse", record: hse, signerRole: "HSE Lead" };
  const director = rows.find((l) => directorRole(l.role));
  if (director) return { me, role: "director", record: director, signerRole: directorRole(director.role)! };
  const lead = rows.find((l) => l.approvedToLevel >= 1);
  if (lead) return { me, role: "lead", record: lead, signerRole: "Lead investigator" };
  return undefined;
}

export function useAccess(): AccessState {
  const me = useMe();
  const leads = useLeads();
  if (me.isError) return { status: "error", error: me.error, source: "profile", retry: () => window.location.reload() };
  if (leads.isError) return { status: "error", error: leads.error, source: "leads", retry: () => window.location.reload() };
  if (!me.data || !leads.data) return { status: "loading" };
  const access = resolveAccess(me.data, leads.data);
  return access ? { status: "ok", access } : { status: "none", me: me.data };
}

export function canSeeEvent(access: Access, incident: Incident): boolean {
  if (access.role === "lead") return sameEmail(incident.leadEmail, access.me.email);
  return true;
}

export function canEditEvent(access: Access, incident: Incident): boolean {
  if (access.role === "hse") return true;
  if (access.role === "lead") return sameEmail(incident.leadEmail, access.me.email);
  return false;
}

/** Statements are only for the HSE Lead and the event's own lead investigator. */
export function canSeeStatements(access: Access, incident: Incident): boolean {
  if (access.role === "hse") return true;
  if (access.role === "lead") return sameEmail(incident.leadEmail, access.me.email);
  return false;
}

export function canRecordDecision(access: Access, incident: Incident): boolean {
  return access.role === "director" || canEditEvent(access, incident);
}

/** The roles this person may sign the report as: only their own (spec, Sign-off and close 4). */
export function rolesICanSign(access: Access, incident: Incident): string[] {
  const roles: string[] = [];
  if (sameEmail(incident.leadEmail, access.me.email)) roles.push("Lead investigator");
  if (access.role === "hse") roles.push("HSE Lead");
  if (access.role === "director") roles.push(access.signerRole);
  return roles;
}

export function canSetLevel(access: Access): boolean {
  return access.role === "hse";
}
