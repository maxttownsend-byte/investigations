// Every write the app makes. Each one goes through the generated SharePoint
// client and is checked against what SharePoint stored.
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
  INV_PeopleService,
  INV_PlanService,
  INV_StatementsService,
  INV_TimelineService,
} from "../../generated";
import type { INV_EvidenceWrite } from "../../generated/models/INV_EvidenceModel";
import type { INV_CustodyWrite } from "../../generated/models/INV_CustodyModel";
import type { INV_StatementsWrite } from "../../generated/models/INV_StatementsModel";
import { logConnectorFailure } from "@/lib/connector-safety";
import { categoryCode, causeRefsOf, DUE_DAYS, ENTRY_GAP, ENTRY_KEY_TIME, ENTRY_EVENT, nextRef } from "@/lib/records";
import type { INV_IncidentsWrite } from "../../generated/models/INV_IncidentsModel";
import type { INV_ContactsWrite } from "../../generated/models/INV_ContactsModel";
import type { INV_PeopleWrite } from "../../generated/models/INV_PeopleModel";
import {
  addDays,
  formatDay,
  londonDayKey,
  parseInstant,
  todayKey,
  toSharePointInstant,
  type DayKey,
} from "@/lib/dates";
import {
  num,
  parseAnalysisCount,
  parseContactRow,
  parseDecisionRow,
  parseIncident,
  parsePlanRow,
  text,
  type ActionRow,
  type ContactRow,
  type CustodyRow,
  type EvidenceRow,
  type Incident,
  type Lead,
  type LibraryRow,
  type PersonRow,
  type PlanRow,
  type StatementRow,
} from "@/lib/model";
import { createChecked, readAll, runLimited, updateChecked } from "@/lib/sp";
import {
  ACTION_CLOSED,
  appliesAtLevel,
  closeBlock,
  contactRef,
  currentAnswer,
  hseSignBlock,
  reportFingerprint,
  reportVersions,
  REOPEN_RESULTS,
  retentionFor,
  signOffState,
  isStaleLeadAnswer,
  latestAnswer,
  personRemovalBlock,
  milestoneNo,
  milestoneTarget,
  openingContacts,
  reportDueFor,
  riddorContacts,
  riddorDueFor,
  type ContactSeed,
  type EventCtx,
  type Library,
} from "@/lib/rules";
import type { Access } from "@/lib/queries";

/** Clears a SharePoint column (the connector needs an explicit null). */
const CLEAR = null as unknown as undefined;

const cut = (value: string, max = 255) => (value.length > max ? value.slice(0, max) : value);

export interface Actor {
  name: string;
  signerRole: string;
}

export function actorOf(access: Access): Actor {
  return { name: access.me.name, signerRole: access.signerRole };
}

function stamp(): string {
  return toSharePointInstant(new Date());
}

// ---------------------------------------------------------------- opening an event

export function refFor(registerNo: number): string {
  return `INC-${String(registerNo).padStart(3, "0")}`;
}

/** The next register number: never reused, and INC-010 is the first in the app. */
export async function nextRegisterNo(): Promise<number> {
  const rows = await readAll("INV_Incidents", "INV_IncidentsService.getAll", (o) => INV_IncidentsService.getAll(o));
  let max = 9;
  for (const row of rows) {
    const n = num(row.RegisterNo);
    if (n !== undefined && n > max) max = n;
    const fromTitle = /^INC-(\d+)$/.exec(row.Title ?? "");
    if (fromTitle && Number(fromTitle[1]) > max) max = Number(fromTitle[1]);
  }
  return max + 1;
}

export interface OpenInput {
  summary: string;
  title: string;
  location: string;
  eventAt: Date;
  reportedAt: Date;
  reportedBy: string;
  eventType: string;
  setting: string;
  liveSystem: string;
  clientName?: string;
  projectNo?: string;
  level: 1 | 2 | 3;
  lead: Lead;
  sourceReportId?: number;
}

export interface SetupResult {
  incident: Incident;
  problems: string[];
}

export async function openInvestigation(
  input: OpenInput,
  actor: Actor,
  lib: Library,
  onProgress: (message: string) => void,
): Promise<SetupResult> {
  onProgress("Choosing the reference");
  const registerNo = await nextRegisterNo();
  const ref = refFor(registerNo);
  const reportDue = reportDueFor(lib, input.level, input.reportedAt);
  onProgress(`Saving ${ref}`);
  const record: Omit<INV_IncidentsWrite, "ID"> = {
    Title: ref,
    RegisterNo: registerNo,
    EventDateTime: toSharePointInstant(input.eventAt),
    ReportedDateTime: toSharePointInstant(input.reportedAt),
    ReportedBy: input.reportedBy,
    Setting: { Value: input.setting },
    EventTitle: input.title,
    EventLocation: input.location,
    EventType: { Value: input.eventType },
    Summary: input.summary,
    LiveSystem: { Value: input.liveSystem },
    EventLevel: input.level,
    Stage: 1,
    EventStatus: { Value: "Open" },
    LeadName: input.lead.name,
    ...(input.lead.email ? { LeadEmail: input.lead.email } : {}),
    ...(input.lead.role ? { LeadRole: input.lead.role } : {}),
    LeadAppointed: stamp(),
    AppointedBy: `${actor.name}, ${actor.signerRole}`,
    RiddorDecision: { Value: "Not decided" },
    ...(reportDue ? { ReportDue: reportDue } : {}),
    ...(input.clientName ? { ClientName: input.clientName } : {}),
    ...(input.projectNo ? { ProjectNo: input.projectNo } : {}),
    ...(input.sourceReportId !== undefined ? { SourceReportID: input.sourceReportId } : {}),
  };
  const created = await createChecked("INV_IncidentsService.create", (r) => INV_IncidentsService.create(r), record);
  const incident = parseIncident(created);
  const problems = await ensureEventSetup(incident, lib, actor, { opening: true, onProgress });
  return { incident, problems };
}

/**
 * Creates whatever an opened event should have and doesn't yet: its
 * milestones, notification rows, the first Level set decision and, at Levels
 * 2 and 3, the barrier and human factor rows. Safe to run again.
 */
export async function ensureEventSetup(
  incident: Incident,
  lib: Library,
  actor: Actor,
  options: { opening?: boolean; onProgress?: (message: string) => void } = {},
): Promise<string[]> {
  const progress = options.onProgress ?? (() => undefined);
  const level = incident.level ?? 1;
  const filter = `IncidentID eq ${incident.id}`;
  const problems: string[] = [];
  const attempt = async (label: string, job: () => Promise<unknown>) => {
    try {
      await job();
    } catch {
      problems.push(label);
    }
  };

  const [plan, contacts, decisions] = await Promise.all([
    readAll("INV_Plan", "INV_PlanService.getAll", (o) => INV_PlanService.getAll(o), filter).then((r) => r.map(parsePlanRow)),
    readAll("INV_Contacts", "INV_ContactsService.getAll", (o) => INV_ContactsService.getAll(o), filter).then((r) =>
      r.map(parseContactRow),
    ),
    readAll("INV_Decisions", "INV_DecisionsService.getAll", (o) => INV_DecisionsService.getAll(o), filter).then((r) =>
      r.map(parseDecisionRow),
    ),
  ]);

  if (!decisions.some((d) => d.type === "Level set")) {
    progress("Recording the level decision");
    await attempt("the Level set decision", () =>
      createDecision(incident, actor, {
        type: "Level set",
        detail: `Level ${level}. Set when the event was opened.`,
        outcome: `Level ${level}`,
      }),
    );
  }

  progress("Setting the timetable");
  const reportedDay = incident.reportedAt ? londonDayKey(incident.reportedAt) : todayKey();
  const haveMilestones = new Set(plan.filter((p) => p.kind === "Milestone").map((p) => p.milestoneNo));
  const milestoneJobs = lib.milestones
    .filter((m) => appliesAtLevel(m, level) && !haveMilestones.has(milestoneNo(m)))
    .map((m) => () =>
      attempt(`milestone ${m.key}`, () =>
        createMilestone(incident, m, level, reportedDay, lib, options.opening && milestoneNo(m) === 1 ? todayKey() : undefined),
      ),
    );
  await runLimited(milestoneJobs, 4);

  progress("Adding the notifications");
  const seeds =
    incident.reportedAt
      ? openingContacts({ setting: incident.setting, clientName: incident.clientName, level, reportedAt: incident.reportedAt })
      : [];
  const contactJobs = seeds
    .filter((seed) => !contacts.some((c) => c.type === seed.type))
    .map((seed) => () => attempt(`the ${seed.type} notification`, () => createContactFromSeed(incident, seed)));
  await runLimited(contactJobs, 4);

  if (level >= 2) {
    progress("Adding the barrier and human factor rows");
    await attempt("the barrier and human factor rows", () => ensureAnalysisRows(incident, lib));
  }
  return problems;
}

async function createMilestone(
  incident: Incident,
  m: LibraryRow,
  level: number,
  reportedDay: DayKey,
  lib: Library,
  actualDate?: DayKey,
) {
  const target = milestoneTarget(m, level, reportedDay, lib.holidays);
  return createChecked("INV_PlanService.create", (r) => INV_PlanService.create(r), {
    Title: cut(m.prompt),
    IncidentID: incident.id,
    IncidentRef: incident.ref,
    PlanKind: { Value: "Milestone" },
    MilestoneNo: milestoneNo(m),
    ...(target ? { TargetDate: target } : {}),
    ...(actualDate ? { ActualDate: actualDate } : {}),
  });
}

async function createContactFromSeed(incident: Incident, seed: ContactSeed) {
  return createChecked("INV_ContactsService.create", (r) => INV_ContactsService.create(r), {
    Title: cut(seed.title),
    IncidentID: incident.id,
    IncidentRef: incident.ref,
    ContactType: { Value: seed.type },
    IsRequired: { Value: seed.required },
    ...(seed.dueAt ? { DueAt: toSharePointInstant(seed.dueAt) } : {}),
  });
}

const BARRIER_RULE = "Kept in INV_Analysis (Barrier row)";
const HUMAN_FACTOR_RULE = "Kept in INV_Analysis (Human factor row)";

async function ensureAnalysisRows(incident: Incident, lib: Library) {
  const filter = `IncidentID eq ${incident.id}`;
  const existing = await readAll("INV_Analysis", "INV_AnalysisService.getAll", (o) => INV_AnalysisService.getAll(o), filter);
  const have = parseAnalysisCount(existing);
  const level = incident.level ?? 1;
  // The paper's "Other:" line isn't a barrier of its own: others are added as rows.
  const rows = lib.rows.filter(
    (r) => (r.autoRule === BARRIER_RULE || r.autoRule === HUMAN_FACTOR_RULE) && appliesAtLevel(r, level) && !/^other:?$/i.test(r.prompt.trim()),
  );
  const jobs = rows
    .filter((r) => !have.has(`${r.autoRule === BARRIER_RULE ? "Barrier" : "Human factor"}|${r.prompt}`))
    .map((r) => () =>
      createChecked("INV_AnalysisService.create", (rec) => INV_AnalysisService.create(rec), {
        Title: cut(r.prompt),
        IncidentID: incident.id,
        IncidentRef: incident.ref,
        AnalysisType: { Value: r.autoRule === BARRIER_RULE ? "Barrier" : "Human factor" },
        FactorText: cut(r.prompt),
      }),
    );
  await runLimited(jobs, 4);
}

// ---------------------------------------------------------------- decisions

export async function createDecision(
  incident: Incident,
  actor: Actor,
  d: { type: string; detail: string; outcome?: string; options?: string; notifiedTo?: string; title?: string },
) {
  return createChecked("INV_DecisionsService.create", (r) => INV_DecisionsService.create(r), {
    Title: cut(d.title ?? d.type),
    IncidentID: incident.id,
    IncidentRef: incident.ref,
    DecisionType: { Value: d.type },
    DecisionDetail: d.detail,
    ...(d.outcome ? { DecisionOutcome: cut(d.outcome) } : {}),
    ...(d.options ? { OptionsConsidered: d.options } : {}),
    ...(d.notifiedTo ? { NotifiedTo: cut(d.notifiedTo) } : {}),
    SignerRole: { Value: actor.signerRole },
    SignerName: cut(actor.name),
    SignedAt: stamp(),
  });
}

// ---------------------------------------------------------------- incident fields

export async function updateIncident(incident: Incident, changed: Partial<INV_IncidentsWrite>) {
  return updateChecked("INV_IncidentsService.update", (id, c) => INV_IncidentsService.update(id, c), incident.id, changed);
}

/** Re-dates every milestone counted from the report, for the event's level and reported day. */
async function recalcTimetable(ctx: EventCtx, level: number, reportedAt: Date | undefined) {
  if (!reportedAt) return;
  const reportedDay = londonDayKey(reportedAt);
  const jobs: (() => Promise<unknown>)[] = [];
  for (const plan of ctx.plan) {
    if (plan.kind !== "Milestone" || plan.milestoneNo === undefined) continue;
    const m = ctx.lib.byKey.get(`M${plan.milestoneNo}`);
    if (!m) continue;
    const target = milestoneTarget(m, level, reportedDay, ctx.lib.holidays);
    if (target && target !== plan.targetDate) {
      jobs.push(() =>
        updateChecked("INV_PlanService.update", (id, c) => INV_PlanService.update(id, c), plan.id, { TargetDate: target }),
      );
    }
  }
  await runLimited(jobs, 4);
}

export async function setLevel(ctx: EventCtx, level: 1 | 2 | 3, reason: string, actor: Actor) {
  const incident = ctx.incident;
  await createDecision(incident, actor, {
    type: "Level set",
    detail: `Level ${level}. ${reason}`,
    outcome: `Level ${level}`,
  });
  const reportDue = incident.reportedAt ? reportDueFor(ctx.lib, level, incident.reportedAt) : undefined;
  await updateIncident(incident, { EventLevel: level, ...(reportDue ? { ReportDue: reportDue } : {}) });
  await recalcTimetable(ctx, level, incident.reportedAt);
  const updated: Incident = { ...incident, level, reportDue: reportDue ?? incident.reportDue };
  // What the new level needs and the event doesn't have yet: the Level 3
  // interim briefing milestone, the Directors and Board rows, and from Level 2
  // the barrier and human factor rows. Nothing already entered is touched.
  const problems = await ensureEventSetup(updated, ctx.lib, actor);
  if (problems.length) throw new Error(`Couldn't add ${problems.join(", ")}.`);
}

export async function saveFacts(
  ctx: EventCtx,
  changed: Partial<INV_IncidentsWrite>,
  next: { reportedAt?: Date; eventAt?: Date },
) {
  const incident = ctx.incident;
  const reportedChanged =
    next.reportedAt && incident.reportedAt && next.reportedAt.getTime() !== incident.reportedAt.getTime();
  const eventChanged = next.eventAt && incident.eventAt && next.eventAt.getTime() !== incident.eventAt.getTime();
  const extra: Partial<INV_IncidentsWrite> = {};
  if (reportedChanged && next.reportedAt) {
    const due = reportDueFor(ctx.lib, ctx.level, next.reportedAt);
    if (due) extra.ReportDue = due;
  }
  let riddorDay: DayKey | undefined;
  if (eventChanged && next.eventAt && incident.riddorDecision === "Reportable") {
    riddorDay = riddorDueFor(incident.riddorDecision, incident.riddorCategory, next.eventAt).day;
    if (riddorDay) extra.RiddorDue = riddorDay;
  }
  await updateIncident(incident, { ...changed, ...extra });
  if (reportedChanged && next.reportedAt) {
    await recalcTimetable(ctx, ctx.level, next.reportedAt);
    const directors = ctx.contacts.find((c) => c.type === "Directors" && !c.doneAt);
    if (directors) {
      await updateContact(directors, { DueAt: toSharePointInstant(new Date(next.reportedAt.getTime() + 3_600_000)) });
    }
  }
  if (riddorDay) {
    const report = ctx.contacts.find((c) => c.type === "RIDDOR report" && !c.doneAt);
    const seed = riddorContacts(incident.riddorCategory, riddorDay)[0];
    if (report && seed.dueAt) await updateContact(report, { DueAt: toSharePointInstant(seed.dueAt) });
  }
}

// ---------------------------------------------------------------- answers

export async function saveAnswer(
  ctx: EventCtx,
  row: LibraryRow,
  patch: { value?: string; text?: string },
  actor: Actor,
  parentRef?: string,
) {
  const existing = latestAnswer(ctx.answers, row.key, parentRef);
  const fields = {
    ...(patch.value !== undefined ? { AnswerValue: patch.value } : {}),
    ...(patch.text !== undefined ? { AnswerText: patch.text } : {}),
    AnsweredBy: cut(actor.name),
    AnsweredAt: stamp(),
  };
  if (existing && !isStaleLeadAnswer(ctx.incident, existing)) {
    return updateChecked("INV_AnswersService.update", (id, c) => INV_AnswersService.update(id, c), existing.id, fields);
  }
  // An answer given for an earlier lead is kept; the new lead gets a new row.
  return createChecked("INV_AnswersService.create", (r) => INV_AnswersService.create(r), {
    Title: row.key,
    IncidentID: ctx.incident.id,
    IncidentRef: ctx.incident.ref,
    LibraryKey: row.key,
    ...(row.formNo ? { FormNo: row.formNo } : {}),
    ...(parentRef ? { ParentRef: parentRef } : {}),
    ...fields,
  });
}

/**
 * Takes a tick back to unanswered. The row stays, stamped with who cleared it
 * and when, so SharePoint's version history keeps the earlier answer.
 */
export async function clearAnswer(ctx: EventCtx, row: LibraryRow, actor: Actor, parentRef?: string) {
  const existing = latestAnswer(ctx.answers, row.key, parentRef);
  if (!existing || isStaleLeadAnswer(ctx.incident, existing) || !existing.value) return undefined;
  return updateChecked("INV_AnswersService.update", (id, c) => INV_AnswersService.update(id, c), existing.id, {
    AnswerValue: CLEAR,
    AnsweredBy: cut(actor.name),
    AnsweredAt: stamp(),
  });
}

// ---------------------------------------------------------------- RIDDOR

export interface RiddorInput {
  decision: string;
  category?: string;
  decidedBy?: string;
  decidedAt?: Date;
  ref?: string;
}

export async function saveRiddor(ctx: EventCtx, input: RiddorInput) {
  const incident = ctx.incident;
  const reportable = input.decision === "Reportable";
  const due = riddorDueFor(input.decision, input.category, incident.eventAt);
  await updateIncident(incident, {
    RiddorDecision: { Value: input.decision },
    ...(reportable && input.category ? { RiddorCategory: { Value: input.category } } : {}),
    RiddorDecidedBy: input.decidedBy ? cut(input.decidedBy) : CLEAR,
    RiddorDecidedAt: input.decidedAt ? toSharePointInstant(input.decidedAt) : CLEAR,
    RiddorDue: due.day ?? CLEAR,
    RiddorRef: input.ref ? cut(input.ref) : CLEAR,
  });
  const report = ctx.contacts.find((c) => c.type === "RIDDOR report");
  const telephone = ctx.contacts.find((c) => c.type === "HSE telephone notification");
  // The HSE reference is the RIDDOR report's reference: one number, kept in both places.
  if (input.ref && report && !report.ref) await updateContact(report, { ContactRef: cut(input.ref) });
  if (reportable) {
    const seeds = riddorContacts(input.category, due.day);
    for (const seed of seeds) {
      const existing = seed.type === "RIDDOR report" ? report : telephone;
      if (!existing) await createContactFromSeed(incident, seed);
      else if (!existing.doneAt) {
        await updateContact(existing, {
          IsRequired: { Value: "Yes" },
          ...(seed.type === "RIDDOR report" ? { DueAt: seed.dueAt ? toSharePointInstant(seed.dueAt) : CLEAR } : {}),
        });
      }
    }
    if (telephone && !telephone.doneAt && !seeds.some((s) => s.type === "HSE telephone notification")) {
      await updateContact(telephone, { IsRequired: { Value: "No" } });
    }
  } else {
    for (const existing of [report, telephone]) {
      if (existing && !existing.doneAt && existing.required !== "No") {
        await updateContact(existing, { IsRequired: { Value: "No" } });
      }
    }
  }
}

// ---------------------------------------------------------------- notifications and authority log

export async function createContact(incident: Incident, fields: Omit<INV_ContactsWrite, "ID" | "IncidentID" | "IncidentRef">) {
  return createChecked("INV_ContactsService.create", (r) => INV_ContactsService.create(r), {
    ...fields,
    Title: cut(fields.Title),
    IncidentID: incident.id,
    IncidentRef: incident.ref,
  });
}

export async function updateContact(contact: ContactRow, changed: Partial<INV_ContactsWrite>) {
  return updateChecked("INV_ContactsService.update", (id, c) => INV_ContactsService.update(id, c), contact.id, changed);
}

/**
 * Saves a notification and keeps what it answers elsewhere in step, so nothing
 * is typed twice: the RIDDOR report's reference is the HSE reference, and
 * sharing lessons with all staff is the day the lessons were issued.
 */
export async function saveContactRecord(ctx: EventCtx, contact: ContactRow, changed: Partial<INV_ContactsWrite>) {
  await updateContact(contact, changed);
  const incident = ctx.incident;
  const linked: Partial<INV_IncidentsWrite> = {};
  const ref = typeof changed.ContactRef === "string" ? changed.ContactRef.trim() : "";
  if (contact.type === "RIDDOR report" && ref && ref !== incident.riddorRef) linked.RiddorRef = cut(ref);
  const doneAt = typeof changed.DoneAt === "string" ? parseInstant(changed.DoneAt) : undefined;
  if (contact.type === "All staff lessons" && doneAt && !incident.lessonsIssuedAt) linked.LessonsIssuedAt = londonDayKey(doneAt);
  if (Object.keys(linked).length) await updateIncident(incident, linked);
}

/**
 * Records the lessons as issued in one step: the day on the event (F11 Q7,
 * F15 7.2) and the all staff lessons notification, with how they were shared.
 */
export async function issueLessons(ctx: EventCtx, actor: Actor, input: { at: Date; method?: string; ref?: string }) {
  const contact = ctx.contacts.find((c) => c.type === "All staff lessons");
  const done: Partial<INV_ContactsWrite> = {
    DoneAt: toSharePointInstant(input.at),
    DoneBy: cut(actor.name),
    IsRequired: { Value: "Yes" },
    ...(input.method ? { ContactMethod: { Value: input.method } } : {}),
    ContactRef: input.ref ? cut(input.ref) : CLEAR,
  };
  if (contact) await updateContact(contact, done);
  else await createContact(ctx.incident, { Title: "All staff", ContactType: { Value: "All staff lessons" }, ...done } as never);
  await updateIncident(ctx.incident, { LessonsIssuedAt: londonDayKey(input.at) });
}

/** Answers several library rows the same way in one go: "didn't happen", "no change". */
export async function answerAll(ctx: EventCtx, rows: LibraryRow[], value: string, actor: Actor) {
  await runLimited(
    rows.map((row) => () => saveAnswer(ctx, row, { value }, actor)),
    4,
  );
}

/** Takes those answers back, for one ruled out by mistake. */
export async function clearAll(ctx: EventCtx, rows: LibraryRow[], actor: Actor) {
  await runLimited(
    rows.map((row) => () => clearAnswer(ctx, row, actor)),
    4,
  );
}

/** Fills in milestones the records show are done, with the day they were done. */
export async function settleMilestones(items: { plan: PlanRow; day: DayKey }[]) {
  await runLimited(
    items.map(({ plan, day }) => () => markMilestoneDone(plan, day)),
    4,
  );
}

/** A notification recorded as done by mistake goes back to waiting. */
export async function markContactNotDone(contact: ContactRow) {
  return updateContact(contact, { DoneAt: CLEAR, DoneBy: CLEAR });
}

export { contactRef };

// ---------------------------------------------------------------- people and the preservation instruction

export async function addPerson(incident: Incident, fields: Omit<INV_PeopleWrite, "ID" | "IncidentID" | "IncidentRef">) {
  return createChecked("INV_PeopleService.create", (r) => INV_PeopleService.create(r), {
    ...fields,
    Title: cut(fields.Title),
    IncidentID: incident.id,
    IncidentRef: incident.ref,
  });
}

export async function updatePerson(person: PersonRow, changed: Partial<INV_PeopleWrite>) {
  return updateChecked("INV_PeopleService.update", (id, c) => INV_PeopleService.update(id, c), person.id, changed);
}

export async function issueInstruction(incident: Incident, at: Date) {
  return updateIncident(incident, { InstructionIssuedAt: toSharePointInstant(at) });
}

/** Corrects when the instruction was issued, or takes it back to not issued. */
export async function setInstructionIssued(incident: Incident, at: Date | undefined) {
  return updateIncident(incident, { InstructionIssuedAt: at ? toSharePointInstant(at) : CLEAR });
}

// ---------------------------------------------------------------- timetable

export async function markMilestoneDone(plan: PlanRow, day: DayKey) {
  return updateChecked("INV_PlanService.update", (id, c) => INV_PlanService.update(id, c), plan.id, { ActualDate: day });
}

/** A milestone recorded as done by mistake goes back to open. */
export async function clearMilestoneDone(plan: PlanRow) {
  return updateChecked("INV_PlanService.update", (id, c) => INV_PlanService.update(id, c), plan.id, { ActualDate: CLEAR });
}

export async function reviseMilestone(
  ctx: EventCtx,
  plan: PlanRow,
  input: { day: DayKey; reason: string; approvedBy: string },
  actor: Actor,
  describe: (day: DayKey | undefined) => string,
) {
  await updateChecked("INV_PlanService.update", (id, c) => INV_PlanService.update(id, c), plan.id, {
    RevisedDate: input.day,
    RevisedReason: input.reason,
    RevisedApprovedBy: cut(input.approvedBy),
  });
  await createDecision(ctx.incident, actor, {
    type: "Date extended",
    detail: `${plan.title}: ${describe(plan.revisedDate ?? plan.targetDate)} to ${describe(input.day)}. ${input.reason} Approved by ${input.approvedBy}.`,
    outcome: describe(input.day),
  });
}

// ---------------------------------------------------------------- the lead

export async function changeLead(ctx: EventCtx, lead: Lead, actor: Actor) {
  return updateIncident(ctx.incident, {
    LeadName: cut(lead.name),
    LeadEmail: lead.email ? cut(lead.email) : CLEAR,
    LeadRole: lead.role ? cut(lead.role) : CLEAR,
    LeadAppointed: stamp(),
    AppointedBy: cut(`${actor.name}, ${actor.signerRole}`),
  });
}

export async function acceptLead(ctx: EventCtx, actor: Actor) {
  return createDecision(ctx.incident, actor, {
    type: "Lead accepted",
    detail: `${actor.name} accepted the appointment as lead investigator.`,
  });
}

export async function setStage(incident: Incident, stage: number) {
  return updateIncident(incident, { Stage: stage });
}

// ---------------------------------------------------------------- Stage 2: evidence and custody

type Fields = Record<string, unknown>;

async function takenTitles(
  listName: string,
  operation: string,
  getAll: Parameters<typeof readAll<{ Title?: string }>>[2],
  incident: Incident,
): Promise<string[]> {
  const rows = await readAll(listName, operation, getAll, `IncidentID eq ${incident.id}`);
  return rows.map((r) => text(r.Title) ?? "");
}

/** Adds an evidence row numbered by its category: PE-001, PS-001, PT-001, PR-001. */
export async function createEvidence(incident: Incident, fields: Fields): Promise<string> {
  const category = (fields.Category as { Value?: string } | undefined)?.Value;
  const code = categoryCode(category);
  if (!code) throw new Error("Couldn't number the evidence: choose its category.");
  // Read the event's references fresh, so two quick adds never share a number.
  const taken = await takenTitles("INV_Evidence", "INV_EvidenceService.getAll", (o) => INV_EvidenceService.getAll(o), incident);
  const ref = nextRef(code, taken, 3);
  await createChecked("INV_EvidenceService.create", (r) => INV_EvidenceService.create(r), {
    ...fields,
    Title: ref,
    IncidentID: incident.id,
    IncidentRef: incident.ref,
  } as Omit<INV_EvidenceWrite, "ID">);
  return ref;
}

export async function updateEvidence(row: EvidenceRow, changed: Fields) {
  return updateChecked(
    "INV_EvidenceService.update",
    (id, c) => INV_EvidenceService.update(id, c),
    row.id,
    changed as Partial<INV_EvidenceWrite>,
  );
}

/**
 * Deletes a row, then reads it back to be sure it has gone: the generated
 * delete doesn't report a refusal.
 */
async function deleteChecked(
  operation: string,
  remove: (id: string) => Promise<void>,
  get: (id: string) => Promise<{ success: boolean; data?: unknown; error?: unknown }>,
  id: number,
) {
  await remove(String(id));
  const check = await get(String(id));
  if (check.success && check.data) {
    logConnectorFailure(operation, "table", undefined);
    throw new Error("Couldn't remove it. SharePoint kept the row.");
  }
}

/** Only an evidence line that was never collected can be removed. */
export async function removeEvidence(row: EvidenceRow) {
  if (row.status !== "To get") throw new Error("Couldn't remove it: only a line still To get can be removed.");
  await deleteChecked(
    "INV_EvidenceService.delete",
    (id) => INV_EvidenceService.delete(id),
    (id) => INV_EvidenceService.get(id),
    row.id,
  );
}

export async function createCustody(incident: Incident, evidenceRef: string, fields: Fields) {
  return createChecked("INV_CustodyService.create", (r) => INV_CustodyService.create(r), {
    ...fields,
    Title: evidenceRef,
    IncidentID: incident.id,
    IncidentRef: incident.ref,
  } as Omit<INV_CustodyWrite, "ID">);
}

export async function updateCustody(row: CustodyRow, changed: Fields) {
  return updateChecked(
    "INV_CustodyService.update",
    (id, c) => INV_CustodyService.update(id, c),
    row.id,
    changed as Partial<INV_CustodyWrite>,
  );
}

// ---------------------------------------------------------------- Stage 3: people and statements

export async function createPersonRow(incident: Incident, fields: Fields) {
  return addPerson(incident, fields as Omit<INV_PeopleWrite, "ID" | "IncidentID" | "IncidentRef">);
}

export async function updatePersonRow(person: PersonRow, changed: Fields) {
  return updatePerson(person, changed as Partial<INV_PeopleWrite>);
}

/** Takes off someone added by mistake, once nothing on the event is recorded against them. */
export async function removePerson(ctx: EventCtx, person: PersonRow) {
  const block = personRemovalBlock(ctx, person);
  if (block) throw new Error(`Couldn't remove ${person.name}: ${block}`);
  // Read the statements fresh: one may have been added since the page loaded.
  const statements = await readAll(
    "INV_Statements",
    "INV_StatementsService.getAll",
    (o) => INV_StatementsService.getAll(o),
    `IncidentID eq ${ctx.incident.id}`,
  );
  const linked = statements.filter((s) => num(s.PersonID) === person.id).map((s) => text(s.Title) ?? "a statement");
  if (linked.length) throw new Error(`Couldn't remove ${person.name}: ${linked.join(", ")} ${linked.length === 1 ? "is" : "are"} linked to them.`);
  await deleteChecked(
    "INV_PeopleService.delete",
    (id) => INV_PeopleService.delete(id),
    (id) => INV_PeopleService.get(id),
    person.id,
  );
}

/** Adds a statement numbered S-01, S-02 ... for this event, linked to the person. */
export async function createStatement(incident: Incident, person: PersonRow, fields: Fields): Promise<string> {
  const taken = await takenTitles(
    "INV_Statements",
    "INV_StatementsService.getAll",
    (o) => INV_StatementsService.getAll(o),
    incident,
  );
  const ref = nextRef("S", taken, 2);
  await createChecked("INV_StatementsService.create", (r) => INV_StatementsService.create(r), {
    ...fields,
    Title: ref,
    PersonID: person.id,
    IncidentID: incident.id,
    IncidentRef: incident.ref,
  } as Omit<INV_StatementsWrite, "ID">);
  return ref;
}

export async function updateStatement(row: StatementRow, changed: Fields) {
  return updateChecked(
    "INV_StatementsService.update",
    (id, c) => INV_StatementsService.update(id, c),
    row.id,
    changed as Partial<INV_StatementsWrite>,
  );
}

/** Only a planned interview, with nothing recorded from it, can be removed. */
export async function removeStatement(row: StatementRow) {
  const free = row.raw.FreeAccount;
  if (row.status !== "Planned" || (typeof free === "string" && free.trim() !== "")) {
    throw new Error("Couldn't remove it: only a planned interview with no statement recorded can be removed.");
  }
  await deleteChecked(
    "INV_StatementsService.delete",
    (id) => INV_StatementsService.delete(id),
    (id) => INV_StatementsService.get(id),
    row.id,
  );
}

// ---------------------------------------------------------------- Stage 4: timeline, analysis, causes

type Kind = "event" | "gap" | "key";

/** Adds a timeline entry (T-001), a gap or conflict (G-01), or a key time (titled with its F7 key). */
export async function createTimelineRow(incident: Incident, kind: Kind, fields: Fields, keyRef?: string): Promise<string> {
  let title = keyRef ?? "";
  if (kind !== "key") {
    const taken = await takenTitles("INV_Timeline", "INV_TimelineService.getAll", (o) => INV_TimelineService.getAll(o), incident);
    title = kind === "gap" ? nextRef("G", taken, 2) : nextRef("T", taken, 3);
  }
  await createChecked("INV_TimelineService.create", (r) => INV_TimelineService.create(r), {
    ...fields,
    Title: title,
    IncidentID: incident.id,
    IncidentRef: incident.ref,
    EntryType: { Value: kind === "gap" ? ENTRY_GAP : kind === "key" ? ENTRY_KEY_TIME : ENTRY_EVENT },
  } as never);
  return title;
}

export async function updateTimelineRow(id: number, fields: Fields) {
  return updateChecked("INV_TimelineService.update", (i, c) => INV_TimelineService.update(i, c), id, fields as never);
}

export async function removeTimelineRow(id: number) {
  await deleteChecked("INV_TimelineService.delete", (i) => INV_TimelineService.delete(i), (i) => INV_TimelineService.get(i), id);
}

/**
 * Adds a row to one of the analysis tables. Work steps are numbered W-01 and
 * five-whys chains "Chain 1", as on F8; other rows are titled with the factor.
 */
export async function createAnalysisRow(incident: Incident, type: string, fields: Fields): Promise<string> {
  let title = typeof fields.FactorText === "string" && fields.FactorText.trim() ? fields.FactorText.trim() : "";
  if (type === "Work step" || type === "Five whys" || !title) {
    const taken = await takenTitles("INV_Analysis", "INV_AnalysisService.getAll", (o) => INV_AnalysisService.getAll(o), incident);
    if (type === "Work step") title = nextRef("W", taken, 2);
    else {
      const prefix = type === "Five whys" ? "Chain" : type;
      let max = 0;
      for (const t of taken) {
        const m = new RegExp(`^${prefix} (\\d+)$`).exec(t.trim());
        if (m) max = Math.max(max, Number(m[1]));
      }
      title = `${prefix} ${max + 1}`;
    }
  }
  await createChecked("INV_AnalysisService.create", (r) => INV_AnalysisService.create(r), {
    ...fields,
    Title: cut(title),
    IncidentID: incident.id,
    IncidentRef: incident.ref,
    AnalysisType: { Value: type },
  } as never);
  return title;
}

export async function updateAnalysisRow(id: number, fields: Fields) {
  return updateChecked("INV_AnalysisService.update", (i, c) => INV_AnalysisService.update(i, c), id, fields as never);
}

export async function removeAnalysisRow(id: number) {
  await deleteChecked("INV_AnalysisService.delete", (i) => INV_AnalysisService.delete(i), (i) => INV_AnalysisService.get(i), id);
}

/** Adds a cause numbered C-01, C-02 ... for this event. */
export async function createCause(incident: Incident, fields: Fields): Promise<string> {
  const taken = await takenTitles("INV_Causes", "INV_CausesService.getAll", (o) => INV_CausesService.getAll(o), incident);
  const ref = nextRef("C", taken, 2);
  await createChecked("INV_CausesService.create", (r) => INV_CausesService.create(r), {
    ...fields,
    Title: ref,
    IncidentID: incident.id,
    IncidentRef: incident.ref,
  } as never);
  return ref;
}

export async function updateCause(id: number, fields: Fields) {
  return updateChecked("INV_CausesService.update", (i, c) => INV_CausesService.update(i, c), id, fields as never);
}

/** A cause is removed only when no action is linked to it. */
export async function removeCause(ctx: EventCtx, id: number, ref: string) {
  if (ctx.actions.some((a) => causeRefsOf(a.causeRefs).includes(ref))) {
    throw new Error(`Couldn't remove ${ref}: an action is linked to it. Change the action first.`);
  }
  await deleteChecked("INV_CausesService.delete", (i) => INV_CausesService.delete(i), (i) => INV_CausesService.get(i), id);
}

// ---------------------------------------------------------------- Stage 5: actions

/** Adds an action numbered A-01, A-02 ... for this event. */
export async function createAction(incident: Incident, fields: Fields): Promise<string> {
  const taken = await takenTitles("INV_Actions", "INV_ActionsService.getAll", (o) => INV_ActionsService.getAll(o), incident);
  const ref = nextRef("A", taken, 2);
  await createChecked("INV_ActionsService.create", (r) => INV_ActionsService.create(r), {
    ...fields,
    Title: ref,
    IncidentID: incident.id,
    IncidentRef: incident.ref,
  } as never);
  return ref;
}

export async function updateAction(id: number, fields: Fields) {
  return updateChecked("INV_ActionsService.update", (i, c) => INV_ActionsService.update(i, c), id, fields as never);
}

/** Only an action still Open, never closed or checked, can be removed. */
export async function removeAction(id: number, status: string | undefined) {
  if (status && status !== "Open") throw new Error("Couldn't remove it: only an action still Open can be removed.");
  await deleteChecked("INV_ActionsService.delete", (i) => INV_ActionsService.delete(i), (i) => INV_ActionsService.get(i), id);
}

// ---------------------------------------------------------------- Stage 6: report versions and sign-off

/** Saves the report as the next version, numbered from a fresh read so two people can't take the same number. */
export async function saveReportVersion(ctx: EventCtx, actor: Actor, input: { change: string; circulatedTo?: string }): Promise<number> {
  const fresh = (
    await readAll("INV_Decisions", "INV_DecisionsService.getAll", (o) => INV_DecisionsService.getAll(o), `IncidentID eq ${ctx.incident.id}`)
  ).map(parseDecisionRow);
  const no = Math.max(0, ...reportVersions({ decisions: fresh }).map((v) => v.no)) + 1;
  await createDecision(ctx.incident, actor, {
    type: "Report version",
    title: `Version ${no}`,
    outcome: `Version ${no}`,
    detail: input.change,
    options: `Report fingerprint ${reportFingerprint(ctx)}`,
    notifiedTo: input.circulatedTo,
  });
  // Filled by the app. A new version after sign-off needs new signatures.
  const changed: Partial<INV_IncidentsWrite> = { ReportVersion: String(no) };
  if (ctx.incident.status === "Signed off") {
    changed.EventStatus = { Value: "Open" } as INV_IncidentsWrite["EventStatus"];
    changed.SignedOffAt = CLEAR;
  }
  await updateIncident(ctx.incident, changed);
  return no;
}

/**
 * Signs the latest version as the signed-in person, in their own role. The
 * last signature this level needs marks the report signed off.
 */
export async function signReport(ctx: EventCtx, actor: Actor, role: string): Promise<boolean> {
  const so = signOffState(ctx);
  if (!so.version) throw new Error("Couldn't sign: save the report as a version first.");
  if (so.changed) throw new Error(`Couldn't sign: the report has changed since version ${so.version.no}. Save a new version first.`);
  if (!so.needed.includes(role)) throw new Error(`Couldn't sign: a ${role} doesn't sign at Level ${ctx.level}.`);
  if (so.signed.has(role)) throw new Error(`Couldn't sign: version ${so.version.no} is already signed as ${role}.`);
  if (role === "HSE Lead") {
    const open = hseSignBlock(ctx);
    if (open.length) throw new Error(`Couldn't sign as HSE Lead: ${open.length} checklist ${open.length === 1 ? "item is" : "items are"} still open.`);
  }
  const no = so.version.no;
  await createDecision(ctx.incident, { name: actor.name, signerRole: role }, {
    type: "Sign-off",
    title: `Sign-off: ${role}`,
    outcome: `Version ${no}`,
    detail: `Signed off version ${no} of the report as ${role}.`,
  });
  const complete = so.missing.every((r) => r === role);
  if (complete) {
    await updateIncident(ctx.incident, { EventStatus: { Value: "Signed off" } as INV_IncidentsWrite["EventStatus"], SignedOffAt: stamp() });
    const report = ctx.plan.find((p) => p.kind === "Milestone" && p.milestoneNo === 6);
    if (report && !report.actualDate) await markMilestoneDone(report, todayKey());
  }
  return complete;
}

// ---------------------------------------------------------------- Stage 8: effectiveness checks and closing

/**
 * Saves an effectiveness check. "Partly worked" or "Did not work" opens a new
 * action on the same causes and records its reference in ReopenedAs.
 */
export async function saveCheck(ctx: EventCtx, row: ActionRow, changed: Fields, result: string | undefined): Promise<string | undefined> {
  if (Object.keys(changed).length) await updateAction(row.id, changed);
  if (!result || !REOPEN_RESULTS.includes(result) || row.reopenedAs) return undefined;
  const priority = row.priority ?? "Medium";
  const fields: Fields = {
    ActionText: `Reopened from ${row.ref}: ${row.text ?? ""}`.trim(),
    ActionPriority: { Value: priority },
    DueDate: addDays(todayKey(), DUE_DAYS[priority] ?? 60),
    ActionStatus: { Value: "Open" },
  };
  if (row.causeRefs) fields.CauseRefs = row.causeRefs;
  if (row.interim) fields.InterimOrPermanent = { Value: row.interim };
  if (row.hierarchy) fields.Hierarchy = { Value: row.hierarchy };
  if (row.owner) fields.OwnerName = row.owner;
  if (typeof row.raw.OwnerEmail === "string" && row.raw.OwnerEmail) fields.OwnerEmail = row.raw.OwnerEmail;
  if (row.completionEvidence) fields.CompletionEvidence = row.completionEvidence;
  const ref = await createAction(ctx.incident, fields);
  await updateAction(row.id, { ReopenedAs: ref });
  return ref;
}

/** Closes the file once every checklist item is done, and sets how long it is kept. */
export async function closeFile(ctx: EventCtx, actor: Actor): Promise<void> {
  const open = closeBlock(ctx);
  if (open.length) throw new Error(`Couldn't close the file: ${open.length} checklist ${open.length === 1 ? "item is" : "items are"} still open.`);
  if (ctx.actions.some((a) => a.status !== ACTION_CLOSED)) throw new Error("Couldn't close the file: an action is still open.");
  const now = new Date();
  const keep = retentionFor(now);
  await createDecision(ctx.incident, actor, { type: "File closed", detail: `File closed. Kept until ${formatDay(keep)}.`, outcome: "Closed" });
  await updateIncident(ctx.incident, {
    EventStatus: { Value: "Closed" } as INV_IncidentsWrite["EventStatus"],
    ClosedAt: toSharePointInstant(now),
    RetentionUntil: keep,
    Stage: 8,
  });
  // F15 8.3: closing confirms the file is complete and secured, and sets the retention date.
  const fileComplete = ctx.lib.byKey.get("F15-8.3");
  if (fileComplete && currentAnswer(ctx, "F15-8.3")?.value !== "Done") await saveAnswer(ctx, fileComplete, { value: "Done" }, actor);
}
