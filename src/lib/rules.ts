// The spec's rules for Phase 1: levels, deadlines, who can lead, which
// questions show, the worked-out checks and what is left in Stage 1.
import {
  addDays,
  addMonths,
  addWorkingDays,
  dayDiff,
  formatDay,
  londonDayKey,
  parseInstant,
  londonToInstant,
  todayKey,
  type DayKey,
} from "@/lib/dates";
import {
  sameEmail,
  type AnswerRow,
  type ContactRow,
  type DecisionRow,
  type Incident,
  type Lead,
  type LibraryRow,
  type CustodyRow,
  type EvidenceRow,
  type PersonRow,
  type PlanRow,
  type StatementRow,
  type TimelineRow,
  type AnalysisRow,
  type CauseRow,
  type ActionRow,
} from "@/lib/model";
import {
  A_BARRIER,
  A_HUMAN,
  A_CHANGE,
  A_WHYS,
  A_WORK,
  AREA_COLUMNS,
  causeRefsOf,
  DECLINED,
  fingerprint,
  ENTRY_GAP,
  ENTRY_KEY_TIME,
  KIND_DATA,
  rootCauseProblem,
  SIGNED,
  STATUS_REQUESTED,
  STATUS_TO_GET,
  TEAM_GROUP,
} from "@/lib/records";

export const STAGES = [
  "Respond and scope",
  "Evidence",
  "Statements",
  "Analysis",
  "Actions",
  "Report",
  "Feedback",
  "Close",
] as const;

export const BUILT_STAGES = 8;

export interface LevelDef {
  level: 1 | 2 | 3;
  name: string;
  indicators: string[];
}

// The policy's level indicators, word for word from screenshot 04 (confirmed by Max).
export const LEVELS: LevelDef[] = [
  {
    level: 1,
    name: "Minor",
    indicators: ["Low-potential near miss", "Unsafe condition", "First aid case", "Minor property damage"],
  },
  {
    level: 2,
    name: "Significant",
    indicators: [
      "Injury needing medical treatment or causing time off",
      "High-potential near miss",
      "Damage to client property",
      "Minor clinical protection event",
      "Vehicle collision",
    ],
  },
  {
    level: 3,
    name: "Serious",
    indicators: [
      "Death",
      "Specified injury",
      "Injury causing absence of more than seven days",
      "Dangerous occurrence",
      "Non-worker taken to hospital",
      "Fire or explosion",
      "Significant clinical protection event",
      "Serious environmental release",
      "Contact from an enforcing authority",
    ],
  },
];

export function levelName(level: number | undefined): string {
  const def = LEVELS.find((l) => l.level === level);
  return def ? `${def.level} ${def.name}` : "Level not set";
}

export const DIRECTOR_ROLES = ["Managing Director", "Technical Director", "Operations Manager / Director"];

const norm = (value: string | undefined) => (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** The INV_Leads role as one of the SignerRole choices, ignoring capitals and spacing. */
/** The event's folder link, when it is a real SharePoint link: "none" or a made-up link is no folder. */
export function folderUrl(link: string | undefined): string | undefined {
  const t = link?.trim();
  return t && /^https:\/\/[a-z0-9-]+\.sharepoint\.com\/\S+$/i.test(t) ? t : undefined;
}

/** Only an injury makes a family contact (F11 Part D) apply, unless one is already on the event. */
const INJURY = /death|injur|hospital/i;
export function familyContactApplies(ctx: Pick<EventCtx, "contacts" | "incident">): boolean {
  const family = ctx.contacts.filter((c) => c.type === "Family");
  if (family.length) return family.some((c) => c.required !== "No");
  return ctx.incident.indicators.some((i) => INJURY.test(i));
}

export function directorRole(role: string | undefined): string | undefined {
  return DIRECTOR_ROLES.find((r) => norm(r) === norm(role));
}

export function isHseLeadRole(role: string | undefined): boolean {
  return norm(role) === "hse lead";
}

// ---------------------------------------------------------------- library

export interface Library {
  rows: LibraryRow[];
  byKey: Map<string, LibraryRow>;
  milestones: LibraryRow[];
  holidays: Set<DayKey>;
}

export function buildLibrary(rows: LibraryRow[]): Library {
  const active = rows.filter((r) => r.active);
  const sorted = [...active].sort((a, b) => a.sortNo - b.sortNo || a.id - b.id);
  const byKey = new Map<string, LibraryRow>();
  for (const row of sorted) if (row.key && !byKey.has(row.key)) byKey.set(row.key, row);
  const holidays = new Set<DayKey>();
  for (const row of sorted) if (row.kind === "Bank holiday" && row.holiday) holidays.add(row.holiday);
  return {
    rows: sorted,
    byKey,
    milestones: sorted.filter((r) => r.kind === "Milestone" && milestoneNo(r) !== undefined),
    holidays,
  };
}

export function milestoneNo(row: LibraryRow): number | undefined {
  const match = /^M(\d+)$/.exec(row.key);
  return match ? Number(match[1]) : undefined;
}

export function appliesAtLevel(row: LibraryRow, level: number): boolean {
  return level >= 1 && level <= 3 && row.levels[level - 1];
}

/** M7 counts from sign-off and M8 from each action's closure, not from the report. */
export function countedFromReport(row: LibraryRow): boolean {
  const no = milestoneNo(row);
  return no !== 7 && no !== 8;
}

export function milestoneTarget(
  row: LibraryRow,
  level: number,
  reportedDay: DayKey,
  holidays: ReadonlySet<DayKey>,
): DayKey | undefined {
  if (!countedFromReport(row)) return undefined;
  const days = row.days[level - 1];
  if (days === undefined) return undefined;
  return addWorkingDays(reportedDay, days, holidays);
}

export function reportMilestone(lib: Library): LibraryRow | undefined {
  return lib.milestones.find((m) => milestoneNo(m) === 6);
}

export function reportDays(lib: Library, level: number): number | undefined {
  return reportMilestone(lib)?.days[level - 1];
}

export function reportDueFor(lib: Library, level: number, reportedAt: Date): DayKey | undefined {
  const m6 = reportMilestone(lib);
  return m6 ? milestoneTarget(m6, level, londonDayKey(reportedAt), lib.holidays) : undefined;
}

export function milestoneLater(row: LibraryRow): string | undefined {
  const no = milestoneNo(row);
  if (no === 7) {
    const days = row.days.find((d) => d !== undefined);
    return days !== undefined ? `${days} working days after sign-off` : "After sign-off";
  }
  if (no === 8) {
    const months = row.days.find((d) => d !== undefined);
    return months !== undefined ? `${months} months after each action closes` : "After each action closes";
  }
  return undefined;
}

export function effectiveDue(plan: PlanRow): DayKey | undefined {
  // A missed date stays red until it is done, or re-dated with a reason and an approver.
  if (plan.revisedDate && plan.revisedReason && plan.revisedApprovedBy) return plan.revisedDate;
  return plan.targetDate;
}

// ---------------------------------------------------------------- RIDDOR

export const RIDDOR_DECIDED = ["Not reportable", "Reportable"];
export const RIDDOR_DISEASE = "Reportable occupational disease";
export const RIDDOR_OVER_SEVEN = "Over-seven-day injury";
export const RIDDOR_PROMPTLY = "Promptly, once the written diagnosis is received";
export const RIDDOR_CHECK = "Check current HSE guidance before reporting";

export function riddorDueFor(
  decision: string | undefined,
  category: string | undefined,
  eventAt: Date | undefined,
): { day?: DayKey; text?: string } {
  if (decision !== "Reportable" || !category) return {};
  if (category === RIDDOR_DISEASE) return { text: RIDDOR_PROMPTLY };
  if (!eventAt) return {};
  return { day: addDays(londonDayKey(eventAt), category === RIDDOR_OVER_SEVEN ? 15 : 10) };
}

export function needsHseTelephone(category: string | undefined): boolean {
  return category === "Work-related death" || category === "Specified injury to a worker";
}

// ---------------------------------------------------------------- notifications

export interface ContactSeed {
  type: string;
  title: string;
  required: "Yes" | "No" | "Not yet known";
  dueAt?: Date;
}

export function level3Contacts(reportedAt: Date | undefined): ContactSeed[] {
  return [
    {
      type: "Directors",
      title: "Directors",
      required: "Yes",
      dueAt: reportedAt ? new Date(reportedAt.getTime() + 60 * 60 * 1000) : undefined,
    },
    { type: "Board", title: "Board", required: "Yes" },
  ];
}

export function openingContacts(input: {
  setting?: string;
  clientName?: string;
  level: number;
  reportedAt: Date;
}): ContactSeed[] {
  const officeWithoutClient = input.setting === "Office" && !input.clientName;
  const seeds: ContactSeed[] = [
    { type: "Client", title: input.clientName ?? "Client", required: officeWithoutClient ? "No" : "Yes" },
    { type: "Insurer", title: "Insurer", required: "Not yet known" },
    { type: "Employee representatives", title: "Employee representatives", required: "Not yet known" },
    { type: "All staff lessons", title: "All staff", required: "Yes" },
  ];
  if (input.level === 3) seeds.push(...level3Contacts(input.reportedAt));
  return seeds;
}

export function riddorContacts(category: string | undefined, riddorDue: DayKey | undefined): ContactSeed[] {
  const seeds: ContactSeed[] = [
    {
      type: "RIDDOR report",
      title: "HSE",
      required: "Yes",
      dueAt: riddorDue ? londonToInstant(riddorDue, "23:59") : undefined,
    },
  ];
  if (needsHseTelephone(category)) {
    seeds.push({ type: "HSE telephone notification", title: "HSE", required: "Yes" });
  }
  return seeds;
}

export const AUTHORITY_TYPES = [
  "Enforcing authority",
  "Authority visit",
  "Authority document",
  "Authority interview",
  "Authority notice",
];

export function isAuthorityType(type: string | undefined): boolean {
  return !!type && AUTHORITY_TYPES.includes(type);
}

export function contactLabel(contact: Pick<ContactRow, "type" | "title">): string {
  switch (contact.type) {
    case "Client":
      return "Tell the client";
    case "Insurer":
      return "Tell the insurer";
    case "Employee representatives":
      return "Tell employee representatives";
    case "Directors":
      return "Tell the directors";
    case "Board":
      return "Tell the Board";
    case "All staff lessons":
      return "Share lessons with all staff";
    case "RIDDOR report":
      return "RIDDOR report to HSE";
    case "HSE telephone notification":
      return "HSE telephone notification";
    default:
      return contact.type ?? contact.title;
  }
}

// ---------------------------------------------------------------- answers

export type AnswerKind = "choice" | "text" | "worked" | "kept";

/** Max's settings: Yes/N/A for F01-T1 to T6 and C1 to C5; the rest as the workbook says. */
export function answerOptions(row: LibraryRow): string[] | undefined {
  if (/^F01-(T[1-6]|C[1-5])$/.test(row.key)) return ["Yes", "N/A"];
  if (row.answer === "Yes/No") return ["Yes", "No"];
  if (row.answer === "Done/N/A") return ["Done", "N/A"];
  // F10 section 12: "Met? (Y / N / partly / n/a)".
  if (row.answer === "Met") return ["Yes", "No", "Partly", "N/A"];
  return undefined;
}

export function answerKind(row: LibraryRow): AnswerKind {
  if (row.answer === "Worked out by the app") return "worked";
  if (row.autoRule && /^Kept in /.test(row.autoRule)) return "kept";
  if (answerOptions(row)) return "choice";
  return "text";
}

const LEAD_ANSWER_KEYS = new Set(["F01-I1", "F01-I2", "F01-I3", "F01-I4", "F01-K4"]);

function newest(rows: AnswerRow[]): AnswerRow | undefined {
  return [...rows].sort((a, b) => {
    const ta = a.answeredAt?.getTime() ?? 0;
    const tb = b.answeredAt?.getTime() ?? 0;
    return tb - ta || b.id - a.id;
  })[0];
}

export function latestAnswer(answers: AnswerRow[], key: string, parentRef?: string): AnswerRow | undefined {
  return newest(answers.filter((a) => a.key === key && (a.parentRef ?? "") === (parentRef ?? "")));
}

/** An answer about the lead counts only for the lead appointed now. */
export function isStaleLeadAnswer(incident: Incident, row: AnswerRow): boolean {
  if (!LEAD_ANSWER_KEYS.has(row.key) || !incident.leadAppointedAt || !row.answeredAt) return false;
  return row.answeredAt.getTime() < incident.leadAppointedAt.getTime();
}

export function currentAnswer(
  ctx: Pick<EventCtx, "answers" | "incident">,
  key: string,
  parentRef?: string,
): AnswerRow | undefined {
  const row = latestAnswer(ctx.answers, key, parentRef);
  if (!row || isStaleLeadAnswer(ctx.incident, row)) return undefined;
  return row;
}

export function answerValue(ctx: Pick<EventCtx, "answers" | "incident">, key: string, parentRef?: string): string | undefined {
  return currentAnswer(ctx, key, parentRef)?.value;
}

function answered(ctx: EventCtx, row: LibraryRow, parentRef?: string): boolean {
  const a = currentAnswer(ctx, row.key, parentRef);
  if (!a) return false;
  return answerKind(row) === "text" ? !!a.text : !!a.value;
}

// ---------------------------------------------------------------- event context

export interface EventLists {
  plan: PlanRow[];
  contacts: ContactRow[];
  decisions: DecisionRow[];
  answers: AnswerRow[];
  people: PersonRow[];
  evidence: EvidenceRow[];
  custody: CustodyRow[];
  /** null when this person may not see statements (directors). */
  statements: StatementRow[] | null;
  timeline: TimelineRow[];
  analysis: AnalysisRow[];
  causes: CauseRow[];
  actions: ActionRow[];
}

export interface EventCtx extends EventLists {
  incident: Incident;
  lib: Library;
  leads: Lead[];
  level: number;
  today: DayKey;
  now: Date;
}

export function makeCtx(
  incident: Incident,
  lib: Library,
  leads: Lead[],
  lists: EventLists,
  now: Date = new Date(),
): EventCtx {
  return { ...lists, incident, lib, leads, level: incident.level ?? 1, today: todayKey(now), now };
}

/** One stage's rows of a form that show for this event, in form order. */
export function stageRows(ctx: Pick<EventCtx, "lib" | "level">, formNo: string, appliesTo = "Event", stage = 1): LibraryRow[] {
  return ctx.lib.rows.filter(
    (r) =>
      r.formNo === formNo &&
      r.stage === stage &&
      r.kind !== "Milestone" &&
      (r.appliesTo ?? "Event") === appliesTo &&
      appliesAtLevel(r, ctx.level),
  );
}

export function groupBySection(rows: LibraryRow[]): { section: string; rows: LibraryRow[] }[] {
  const groups: { section: string; rows: LibraryRow[] }[] = [];
  for (const row of rows) {
    const section = row.section ?? "";
    const last = groups[groups.length - 1];
    if (last && last.section === section) last.rows.push(row);
    else groups.push({ section, rows: [row] });
  }
  return groups;
}

export function suggestedLevel(indicators: string[], t5: string | undefined): number | undefined {
  let suggestion = 0;
  for (const def of LEVELS) {
    if (def.indicators.some((i) => indicators.includes(i))) suggestion = Math.max(suggestion, def.level);
  }
  if (t5 === "Yes") suggestion = Math.max(suggestion, 2);
  return suggestion || undefined;
}

export function leadRecordFor(leads: Lead[], email: string | undefined): Lead | undefined {
  const matches = leads.filter((l) => sameEmail(l.email, email));
  return matches.find((l) => l.active) ?? matches[0];
}

export function canLeadAt(lead: Lead, level: number): boolean {
  return lead.active && lead.approvedToLevel >= level && !directorRole(lead.role);
}

export function eligibleLeads(leads: Lead[]): Lead[] {
  return leads
    .filter((l) => l.active && l.approvedToLevel >= 1 && !directorRole(l.role))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function leadBlockReason(lead: Lead | undefined, level: number): string | undefined {
  if (!lead) return "Choose a lead investigator from INV_Leads.";
  if (!lead.active) return `${lead.name} is not active on INV_Leads.`;
  if (directorRole(lead.role)) return `${lead.name} is a director and can't lead an investigation.`;
  if (lead.approvedToLevel < level) {
    return `${lead.name} is approved to lead up to Level ${lead.approvedToLevel}. This is a Level ${level} event.`;
  }
  return undefined;
}

export interface WorkedOut {
  value: boolean;
  why: string;
}

export function workedOutK(ctx: Pick<EventCtx, "leads" | "incident" | "level">): Record<"F01-K1" | "F01-K2" | "F01-K3", WorkedOut> {
  const lead = leadRecordFor(ctx.leads, ctx.incident.leadEmail);
  const onList = !!lead && lead.active;
  const name = ctx.incident.leadName ?? "The lead";
  let k1why = "On INV_Leads, active, with training recorded and approved to this level.";
  if (!lead) k1why = `${name} is not on INV_Leads.`;
  else if (!lead.active) k1why = `${name} is not active on INV_Leads.`;
  else if (!lead.trainingName || !lead.trainingDate) k1why = "No investigation training and date recorded on INV_Leads.";
  else if (lead.approvedToLevel < ctx.level) k1why = `Approved to Level ${lead.approvedToLevel}; this is a Level ${ctx.level} event.`;
  const k1 = onList && !!lead.trainingName && !!lead.trainingDate && lead.approvedToLevel >= ctx.level;
  return {
    "F01-K1": { value: k1, why: k1 ? `${lead!.trainingName}, ${formatDay(lead!.trainingDate!)}.` : k1why },
    "F01-K2": { value: onList, why: onList ? "On INV_Leads and active." : k1why },
    "F01-K3": {
      value: onList && lead.inMatrix,
      why: onList ? (lead.inMatrix ? "Marked as recorded in the competence matrix." : "Not marked as recorded in the competence matrix on INV_Leads.") : k1why,
    },
  };
}

export function recipients(ctx: Pick<EventCtx, "people">): PersonRow[] {
  return ctx.people.filter((p) => p.mustPreserve === "Yes");
}

export function contactOfType(ctx: Pick<EventCtx, "contacts">, type: string): ContactRow | undefined {
  return ctx.contacts.find((c) => c.type === type);
}

export function authorityContact(ctx: Pick<EventCtx, "contacts">): ContactRow | undefined {
  return [...ctx.contacts].filter((c) => c.type === "Enforcing authority").sort((a, b) => a.id - b.id)[0];
}

export function contactRef(contact: { id: number }): string {
  return `Contact ${contact.id}`;
}

function settled(contact: ContactRow | undefined): boolean {
  return !!contact && (!!contact.doneAt || contact.required === "No");
}

function doneOrDated(contact: ContactRow | undefined): boolean {
  return !!contact && (!!contact.doneAt || !!contact.dueAt);
}

/** Notifications Stage 1 must settle (F15 1.5 and, at Level 3, 1.6). */
export function stageOneNotifications(ctx: EventCtx): { label: string; settled: boolean; contact?: ContactRow }[] {
  const items: { label: string; settled: boolean; contact?: ContactRow }[] = [];
  for (const type of ["Client", "Insurer"]) {
    const c = contactOfType(ctx, type);
    items.push({ label: type, settled: settled(c), contact: c });
  }
  const tel = contactOfType(ctx, "HSE telephone notification");
  if (tel && tel.required === "Yes") items.push({ label: "HSE telephone notification", settled: !!tel.doneAt, contact: tel });
  if (ctx.level === 3) {
    for (const type of ["Directors", "Board"]) {
      const c = contactOfType(ctx, type);
      items.push({ label: type, settled: doneOrDated(c), contact: c });
    }
  }
  return items;
}

const SCOPE_BOXES = ["F02-Q1", "F02-Q2", "F02-Q3", "F02-Q4", "F02-Q5"];
const PLAN_BOXES = ["F02-Q14", "F02-Q15", "F02-Q16", "F02-Q17", "F02-Q18", "F02-Q19"];

export function stageOneDecisionTypes(): string[] {
  return ["External support", "Legal advice"];
}

// ---------------------------------------------------------------- tasks

export type SectionId =
  | "level"
  | "lead"
  | "interim"
  | "statutory"
  | "authority"
  | "scope"
  | "preservation"
  | "checks"
  | "evidence"
  | "custody"
  | "checks2"
  | "people"
  | "checks3"
  | "briefing"
  | "timeline"
  | "change"
  | "workdone"
  | "barriers"
  | "whys"
  | "causes"
  | "individual"
  | "gate"
  | "checks4"
  | "actions"
  | "learning"
  | "checks5"
  | "report"
  | "accuracy"
  | "checks6"
  | "signoff"
  | "told"
  | "lessons"
  | "contacts"
  | "checks7"
  | "effect"
  | "timescales"
  | "master";

export interface Task {
  id: string;
  label: string;
  section: SectionId;
}

const s = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function stageOneTasks(ctx: EventCtx): Task[] {
  const tasks: Task[] = [];
  const add = (id: string, label: string, section: SectionId) => tasks.push({ id, label, section });
  const inc = ctx.incident;
  const level = ctx.level;
  const f01 = stageRows(ctx, "F01");
  const unansweredOf = (rows: LibraryRow[], parentRef?: string) => rows.filter((r) => !answered(ctx, r, parentRef)).length;

  // Level
  if (inc.indicators.length === 0) add("indicators", "Pick the level indicators", "level");
  const tRows = f01.filter((r) => /^F01-T\d$/.test(r.key));
  const tLeft = unansweredOf(tRows);
  if (tLeft) add("classification", `Answer ${tLeft} classification ${s(tLeft, "check", "checks")}`, "level");
  const outcomesLeft = [inc.actualOutcome, inc.worstCredible].filter((v) => !v).length;
  if (outcomesLeft) add("outcome", `Fill ${outcomesLeft} outcome ${s(outcomesLeft, "box", "boxes")}`, "level");
  if (!inc.likelihood || !inc.severity) add("risk", "Score severity and likelihood", "level");

  // Lead
  const iRows = f01.filter((r) => /^F01-I\d$/.test(r.key));
  const iLeft = unansweredOf(iRows);
  if (iLeft) add("independence", `Answer ${iLeft} independence ${s(iLeft, "question", "questions")}`, "lead");
  if (iRows.some((r) => answerValue(ctx, r.key) === "Yes")) add("independent-lead", "Appoint an independent lead", "lead");
  const k4 = answerValue(ctx, "F01-K4");
  if (f01.some((r) => r.key === "F01-K4")) {
    if (!k4) add("capacity", "Confirm the lead has capacity", "lead");
    else if (k4 === "No") add("capacity-lead", "Appoint a lead with capacity", "lead");
  }
  const lead = leadRecordFor(ctx.leads, inc.leadEmail);
  if (!lead || !lead.active) add("approved-lead", "Appoint a lead from INV_Leads", "lead");
  else {
    if (lead.approvedToLevel < level) add("lead-level", `Appoint a lead approved to Level ${level}`, "lead");
    else if (!lead.trainingName || !lead.trainingDate) add("training", "Record the lead's training on INV_Leads", "lead");
    if (!lead.inMatrix) add("matrix", "Record the lead in the competence matrix", "lead");
  }

  // Interim controls
  if (!inc.interimControls) add("interim-text", "Write the interim controls", "interim");
  const cRows = f01.filter((r) => /^F01-C\d$/.test(r.key));
  const cLeft = unansweredOf(cRows);
  if (cLeft) add("interim-checks", `Answer ${cLeft} interim control ${s(cLeft, "check", "checks")}`, "interim");
  if (answerValue(ctx, "F01-C2") === "N/A") add("interim-c2", "Confirm interim controls prevent recurrence", "interim");

  // Statutory decisions and notifications
  if (!inc.authorityContact) add("authority-q", "Say whether an authority has made contact", "statutory");
  if (!RIDDOR_DECIDED.includes(inc.riddorDecision ?? "")) add("riddor", "Make the RIDDOR decision", "statutory");
  else if (inc.riddorDecision === "Reportable" && !inc.riddorCategory) add("riddor-category", "Choose the RIDDOR category", "statutory");
  const unsettled = stageOneNotifications(ctx).filter((n) => !n.settled).length;
  if (unsettled) add("notifications", `Settle ${unsettled} ${s(unsettled, "notification", "notifications")}`, "statutory");

  // Enforcing authority (F13)
  if (inc.authorityContact === "Yes") {
    const first = authorityContact(ctx);
    if (!first) add("authority-log", "Log the authority's first contact", "authority");
    else {
      if (!first.informedWho) add("authority-informed", "Record when the HSE Lead and MD were told", "authority");
      const vLeft = unansweredOf(
        stageRows(ctx, "F13", "Authority").filter((r) => answerKind(r) === "choice"),
        contactRef(first),
      );
      if (vLeft) add("authority-checks", `Answer ${vLeft} pre-visit ${s(vLeft, "check", "checks")}`, "authority");
    }
  }

  // Scope (F02)
  const f02 = stageRows(ctx, "F02");
  const boxesLeft = unansweredOf(f02.filter((r) => SCOPE_BOXES.includes(r.key)));
  if (boxesLeft) add("scope-boxes", `Fill ${boxesLeft} scope ${s(boxesLeft, "box", "boxes")}`, "scope");
  const dLeft = unansweredOf(f02.filter((r) => /^F02-D\d$/.test(r.key)));
  if (dLeft) add("scope-checks", `Answer ${dLeft} scope ${s(dLeft, "check", "checks")}`, "scope");
  const xLeft = unansweredOf(f02.filter((r) => /^F02-X\d$/.test(r.key)));
  if (xLeft) add("support-checks", `Answer ${xLeft} external support ${s(xLeft, "check", "checks")}`, "scope");
  const planLeft = unansweredOf(f02.filter((r) => PLAN_BOXES.includes(r.key)));
  if (planLeft) add("plan-boxes", `Fill ${planLeft} planning ${s(planLeft, "box", "boxes")}`, "scope");
  if (level === 3) {
    const missing = stageOneDecisionTypes().filter((t) => !ctx.decisions.some((d) => d.type === t)).length;
    if (missing) add("support-decisions", `Record ${missing} external support or legal advice ${s(missing, "decision", "decisions")}`, "scope");
  }
  if (!folderUrl(inc.folderLink)) add("folder", "Make the event folder", "scope");

  // Preservation (F03)
  // Choosing who gets it is part of issuing it: one task until it is issued.
  const people = recipients(ctx);
  if (!inc.instructionIssuedAt) add("instruction", "Issue the preservation instruction", "preservation");
  else if (people.length === 0) add("recipients", "Choose who must get the preservation instruction", "preservation");
  const pLeft = unansweredOf(stageRows(ctx, "F03").filter((r) => answerKind(r) === "choice"));
  if (pLeft) add("preservation-checks", `Answer ${pLeft} preservation ${s(pLeft, "check", "checks")}`, "preservation");
  if (inc.instructionIssuedAt) {
    const ackLeft = people.filter((p) => !p.instructionAckAt).length;
    if (ackLeft) add("acks", `Record ${ackLeft} ${s(ackLeft, "acknowledgement", "acknowledgements")}`, "preservation");
  }

  return tasks;
}

// ---------------------------------------------------------------- F15 checks

export interface CheckResult {
  row: LibraryRow;
  done: boolean;
  missing: string[];
}

export function stageOneChecks(ctx: EventCtx): CheckResult[] {
  const inc = ctx.incident;
  const rows = ctx.lib.rows.filter((r) => r.formNo === "F15" && r.stage === 1);
  const results: CheckResult[] = [];
  for (const row of rows) {
    const shown = row.key === "F15-1.7" ? inc.authorityContact === "Yes" : appliesAtLevel(row, ctx.level);
    if (!shown) continue;
    const missing: string[] = [];
    switch (row.key) {
      case "F15-1.1": {
        if (!ctx.decisions.some((d) => d.type === "Level set")) missing.push("No Level set decision");
        for (const key of ["F01-I1", "F01-I2", "F01-I3", "F01-I4"]) {
          if (answerValue(ctx, key) !== "No") missing.push(`${key.slice(4)} is not No`);
        }
        const k = workedOutK(ctx);
        for (const key of ["F01-K1", "F01-K2", "F01-K3"] as const) if (!k[key].value) missing.push(`${key.slice(4)} is not Yes`);
        if (answerValue(ctx, "F01-K4") !== "Yes") missing.push("K4 is not Yes");
        break;
      }
      case "F15-1.2":
        if (!inc.interimControls) missing.push("Interim controls not written");
        if (answerValue(ctx, "F01-C2") !== "Yes") missing.push("C2 is not Yes");
        if (ctx.level >= 2 && !answerValue(ctx, "F01-C3")) missing.push("C3 not answered");
        break;
      case "F15-1.3": {
        if (!folderUrl(inc.folderLink)) missing.push("No folder link");
        for (const key of SCOPE_BOXES) {
          const a = currentAnswer(ctx, key);
          if (!a?.text) missing.push(`${key.slice(4)} not answered`);
        }
        break;
      }
      case "F15-1.4": {
        if (!inc.instructionIssuedAt) missing.push("Not issued");
        const people = recipients(ctx);
        if (people.length === 0) missing.push("Nobody listed to receive it");
        const notAcked = people.filter((p) => !p.instructionAckAt).length;
        if (notAcked) missing.push(`${notAcked} not acknowledged`);
        break;
      }
      case "F15-1.5": {
        if (!RIDDOR_DECIDED.includes(inc.riddorDecision ?? "")) missing.push("RIDDOR decision not made");
        for (const type of ["Client", "Insurer"]) {
          const c = contactOfType(ctx, type);
          if (!c) missing.push(`No ${type.toLowerCase()} row`);
          else if (!settled(c)) missing.push(`${type} not done`);
        }
        break;
      }
      case "F15-1.6": {
        for (const type of stageOneDecisionTypes()) {
          if (!ctx.decisions.some((d) => d.type === type)) missing.push(`No ${type} decision`);
        }
        for (const type of ["Directors", "Board"]) {
          const c = contactOfType(ctx, type);
          if (!doneOrDated(c)) missing.push(`${type} not done or dated`);
        }
        break;
      }
      case "F15-1.7": {
        const first = authorityContact(ctx);
        if (!first) missing.push("No authority contact logged");
        else if (!first.informedWho) missing.push("Time the HSE Lead and MD were told not recorded");
        break;
      }
      default:
        missing.push("Not worked out in Phase 1");
    }
    results.push({ row, done: missing.length === 0, missing });
  }
  return results;
}

// ---------------------------------------------------------------- progress

export interface Progress {
  done: boolean[];
  current: number;
  /** What is left in the current stage. */
  tasks: Task[];
  /** What is left in each built stage, by stage number. */
  byStage: Record<number, Task[]>;
}

export function stageTasks(ctx: EventCtx, stage: number): Task[] {
  if (stage === 1) return stageOneTasks(ctx);
  if (stage === 2) return stageTwoTasks(ctx);
  if (stage === 3) return stageThreeTasks(ctx);
  if (stage === 4) return stageFourTasks(ctx);
  if (stage === 5) return stageFiveTasks(ctx);
  if (stage === 6) return stageSixTasks(ctx);
  if (stage === 7) return stageSevenTasks(ctx);
  if (stage === 8) return stageEightTasks(ctx);
  return [];
}

export function progressOf(incident: Incident, ctx: EventCtx | undefined): Progress {
  const done = STAGES.map(() => false);
  if (incident.status === "Closed") return { done: done.map(() => true), current: 8, tasks: [], byStage: {} };
  if (incident.status === "Signed off" && !ctx) {
    for (let i = 0; i < 6; i += 1) done[i] = true;
    return { done, current: 7, tasks: [], byStage: {} };
  }
  const byStage: Record<number, Task[]> = {};
  if (ctx) {
    for (let stage = 1; stage <= BUILT_STAGES; stage += 1) {
      byStage[stage] = stageTasks(ctx, stage);
      done[stage - 1] = byStage[stage].length === 0;
    }
    // Directors can't read statements, so Stage 3 follows the stage the
    // lead's own screen last recorded.
    if (ctx.statements === null) done[2] = done[2] && (incident.stage ?? 1) > 3;
    // A signed-off report closes Stages 1 to 5; Stage 6 reopens only if the report changes.
    if (incident.status === "Signed off") {
      for (let i = 0; i < 5; i += 1) done[i] = true;
      done[5] = done[5] || !reportChanged(ctx);
    }
  }
  const current = done.findIndex((d) => !d) + 1 || 8;
  return { done, current, tasks: byStage[current] ?? [], byStage };
}

// ---------------------------------------------------------------- deadlines

export interface Deadline {
  id: string;
  incidentId: number;
  ref: string;
  eventTitle?: string;
  level?: number;
  label: string;
  day: DayKey;
  at?: Date;
  late: boolean;
  today: boolean;
  /** Calendar days from today to the due day: negative when late. */
  days: number;
}

export function eventDeadlines(
  incident: Incident,
  lib: Library,
  lists: Pick<EventLists, "plan" | "contacts">,
  now: Date = new Date(),
): Deadline[] {
  if (incident.status === "Closed") return [];
  const today = todayKey(now);
  const level = incident.level ?? 1;
  const out: Deadline[] = [];
  for (const plan of lists.plan) {
    if (plan.kind !== "Milestone" || plan.actualDate) continue;
    const libRow = plan.milestoneNo !== undefined ? lib.byKey.get(`M${plan.milestoneNo}`) : undefined;
    if (libRow && !appliesAtLevel(libRow, level)) continue;
    const day = effectiveDue(plan);
    if (!day) continue;
    const days = dayDiff(today, day);
    out.push({
      id: `plan-${plan.id}`,
      incidentId: incident.id,
      ref: incident.ref,
      eventTitle: incident.title,
      level: incident.level,
      label: plan.title,
      day,
      late: days < 0,
      today: days === 0,
      days,
    });
  }
  for (const contact of lists.contacts) {
    if (contact.required !== "Yes" || contact.doneAt || !contact.dueAt) continue;
    const day = londonDayKey(contact.dueAt);
    const days = dayDiff(today, day);
    const late = now.getTime() > contact.dueAt.getTime();
    out.push({
      id: `contact-${contact.id}`,
      incidentId: incident.id,
      ref: incident.ref,
      eventTitle: incident.title,
      level: incident.level,
      label: contactLabel(contact),
      day,
      at: contact.dueAt,
      late,
      today: !late && days === 0,
      days,
    });
  }
  return out;
}

export function sortDeadlines(list: Deadline[]): Deadline[] {
  return [...list].sort(
    (a, b) => a.day.localeCompare(b.day) || (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0) || a.ref.localeCompare(b.ref),
  );
}

export interface ReportClock {
  state: "signed" | "open" | "unknown";
  daysLeft?: number;
  total?: number;
}

export function reportClock(incident: Incident, today: DayKey): ReportClock {
  if (incident.status === "Signed off" || incident.status === "Closed" || incident.signedOffAt) return { state: "signed" };
  if (!incident.reportDue) return { state: "unknown" };
  const daysLeft = dayDiff(today, incident.reportDue);
  const start = incident.reportedAt ? londonDayKey(incident.reportedAt) : today;
  const total = Math.max(1, dayDiff(start, incident.reportDue));
  return { state: "open", daysLeft, total };
}

// ---------------------------------------------------------------- risk

export const SEVERITIES = ["Minor", "Moderate", "Major", "Severe", "Catastrophic"];
export const LIKELIHOODS = ["Rare", "Unlikely", "Possible", "Likely", "Almost certain"];

export function riskBand(score: number): "low" | "medium" | "high" | "very high" {
  if (score <= 4) return "low";
  if (score <= 8) return "medium";
  if (score <= 12) return "high";
  return "very high";
}

// ---------------------------------------------------------------- Stage 2: evidence

const shorten = (value: string | undefined, max = 60) =>
  !value ? "" : value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;

export function stillToGet(row: EvidenceRow): boolean {
  return row.status === STATUS_TO_GET || row.status === STATUS_REQUESTED;
}

/** The F15 ticks for a stage that show at this event's level (the file closure lines are filled at closing). */
export function stageCheckRows(ctx: Pick<EventCtx, "lib" | "level">, stage: number): LibraryRow[] {
  return ctx.lib.rows.filter((r) => r.formNo === "F15" && r.kind === "Tick" && r.stage === stage && appliesAtLevel(r, ctx.level));
}

export function stageTwoTasks(ctx: EventCtx): Task[] {
  const tasks: Task[] = [];
  const add = (id: string, label: string, section: SectionId) => tasks.push({ id, label, section });
  for (const row of [...ctx.evidence].sort(byRef)) {
    if (stillToGet(row)) add(`chase-${row.id}`, `Get ${row.ref}${row.description ? `: ${shorten(row.description)}` : ""}`, "evidence");
  }
  const left = stageCheckRows(ctx, 2).filter((r) => answerKind(r) === "choice" && !answered(ctx, r)).length;
  if (left) add("checks2", `Answer ${left} stage ${s(left, "check", "checks")}`, "checks2");
  return tasks;
}

// ---------------------------------------------------------------- Stage 3: statements

export function byRef(a: { ref: string }, b: { ref: string }): number {
  return a.ref.localeCompare(b.ref, "en-GB", { numeric: true });
}

/** Read back, and Signed or Declined with a reason (spec: Evidence, statements and causes 2). */
export function statementComplete(row: StatementRow): boolean {
  if (row.readBack !== "Yes") return false;
  if (row.signedStatus === SIGNED) return true;
  return row.signedStatus === DECLINED && !!row.declinedReason;
}

export function statementsFor(statements: StatementRow[], person: PersonRow): StatementRow[] {
  return statements.filter((st) => st.personId === person.id).sort(byRef);
}

/** The statement that speaks for this person: a complete one first, else the newest. */
export function mainStatement(statements: StatementRow[], person: PersonRow): StatementRow | undefined {
  const mine = statementsFor(statements, person);
  return mine.find(statementComplete) ?? mine[mine.length - 1];
}

/**
 * Why someone can't be taken off the event, or undefined when they can: only a
 * person added by mistake, with nothing recorded against them, is removed.
 */
export function personRemovalBlock(ctx: Pick<EventCtx, "statements">, person: PersonRow): string | undefined {
  if (person.instructionSentAt || person.instructionAckAt) {
    return "the preservation instruction is recorded as sent to them or acknowledged. Clear that in Stage 1 first.";
  }
  if (ctx.statements === null) return "their statements can't be checked from this account.";
  const refs = statementsFor(ctx.statements, person).map((s) => s.ref);
  if (refs.length) {
    return `${refs.join(", ")} ${refs.length === 1 ? "is" : "are"} linked to them. Remove or move the statement first.`;
  }
  return undefined;
}

export function needsStatement(ctx: Pick<EventCtx, "people">): PersonRow[] {
  return ctx.people
    .filter((p) => p.interviewNeeded === "Yes")
    .sort((a, b) => (a.interviewPriority ?? 999) - (b.interviewPriority ?? 999) || a.name.localeCompare(b.name));
}

/** Topics F5 plans to cover: done once the statement records an answer. */
export function areasCovered(row: StatementRow | undefined): boolean[] {
  return AREA_COLUMNS.map((key) => {
    const value = row?.raw[key];
    return typeof value === "string" && value.trim() !== "";
  });
}

export function stageThreeTasks(ctx: EventCtx): Task[] {
  const tasks: Task[] = [];
  const add = (id: string, label: string, section: SectionId) => tasks.push({ id, label, section });
  if (!ctx.people.some((p) => p.group !== TEAM_GROUP)) add("people", "Add the people involved and the witnesses", "people");
  const undecided = ctx.people.filter((p) => p.group !== TEAM_GROUP && !p.interviewNeeded).length;
  if (undecided) add("statement-needed", `Say whether ${undecided} ${s(undecided, "person needs", "people need")} a statement`, "people");
  if (ctx.statements) {
    for (const person of needsStatement(ctx)) {
      const main = mainStatement(ctx.statements, person);
      if (!main) add(`plan-${person.id}`, `Plan the interview with ${person.name}`, "people");
      else if (!statementComplete(main)) add(`finish-${main.id}`, `Finish ${main.ref} (${person.name})`, "people");
    }
  }
  const left = stageCheckRows(ctx, 3).filter((r) => answerKind(r) === "choice" && !answered(ctx, r)).length;
  if (left) add("checks3", `Answer ${left} stage ${s(left, "check", "checks")}`, "checks3");
  return tasks;
}

// ---------------------------------------------------------------- worked-out checks for Stages 2 and 3

export interface WorkedCheck {
  state: "done" | "open" | "na" | "restricted";
  detail?: string;
  /** Shown beside a result that passes but needs a second look. */
  warn?: string;
}

export function workedCheck(ctx: EventCtx, key: string): WorkedCheck | undefined {
  switch (key) {
    case "F15-2.4": {
      const rows = ctx.evidence.filter((e) => e.kind === KIND_DATA);
      if (rows.length === 0) return { state: "na", detail: "No data held by others is in the evidence log." };
      const open = rows.filter(stillToGet).length;
      return open
        ? { state: "open", detail: `${open} of ${rows.length} still to get or requested` }
        : { state: "done", detail: `${rows.length} of ${rows.length} received or settled` };
    }
    case "F15-3.1":
    case "F15-3.2": {
      const people = needsStatement(ctx);
      if (people.length === 0) return { state: "na", detail: "Nobody is marked Statement needed." };
      if (ctx.statements === null) return { state: "restricted", detail: "Statements are only open to the HSE Lead and the lead investigator." };
      const statements = ctx.statements;
      const ok =
        key === "F15-3.1"
          ? people.filter((p) => statementsFor(statements, p).some((st) => !!st.interviewAt)).length
          : people.filter((p) => statementsFor(statements, p).some(statementComplete)).length;
      const detail = key === "F15-3.1" ? `${ok} of ${people.length} planned with a date` : `${ok} of ${people.length} complete`;
      return { state: ok === people.length ? "done" : "open", detail };
    }
    default:
      return stageFourFiveCheck(ctx, key);
  }
}

/** Ticks a person still has to answer in a stage's checks. */
export function checksLeft(ctx: EventCtx, stage: number): number {
  return stageCheckRows(ctx, stage).filter((r) => answerKind(r) === "choice" && !answered(ctx, r)).length;
}

/** "Levels 2 and 3" or "Level 3" for a row that doesn't show at every level. */
export function levelNote(row: LibraryRow): string | undefined {
  const on = row.levels.map((v, i) => (v ? i + 1 : 0)).filter(Boolean);
  if (on.length === 3 || on.length === 0) return undefined;
  if (on.length === 1) return `Level ${on[0]}`;
  return `Levels ${on[0]} and ${on[1]}`;
}

// ---------------------------------------------------------------- Stage 4: analysis

export const KEY_TIME_RULE = "Kept in INV_Timeline (Key time row)";
export const CHANGE_RULE = "Kept in INV_Analysis (Change row)";
export const BARRIER_RULE = "Kept in INV_Analysis (Barrier row)";
export const HUMAN_RULE = "Kept in INV_Analysis (Human factor row)";
export const BARRIER_FAILED = ["Failed", "Missing", "Bypassed"];

/** Policy E8: barrier analysis, human factors, the causal tree, individual actions and hypotheses at Levels 2 and 3. */
export function deepAnalysis(level: number): boolean {
  return level >= 2;
}

/** Policy E8: five whys for straightforward events, at Levels 1 and 2. */
export function whysNeeded(level: number): boolean {
  return level <= 2;
}

/** F14 shows at Level 3; at Level 2 once a briefing has been added. */
export function briefingsShown(ctx: Pick<EventCtx, "level" | "decisions">): boolean {
  return ctx.level === 3 || ctx.decisions.some((d) => d.type === "Briefing");
}

/** The library rows kept on another list, for this event's level, in form order. */
export function promptRows(ctx: Pick<EventCtx, "lib" | "level">, rule: string): LibraryRow[] {
  return ctx.lib.rows.filter((r) => r.autoRule === rule && appliesAtLevel(r, ctx.level));
}

export function analysisOf(ctx: Pick<EventCtx, "analysis">, type: string): AnalysisRow[] {
  return ctx.analysis.filter((a) => a.type === type).sort((a, b) => a.id - b.id);
}

/** The row kept for a library prompt: matched on the stored factor, word for word. */
export function rowForPrompt(rows: AnalysisRow[], prompt: string): AnalysisRow | undefined {
  const want = prompt.trim();
  return rows.find((r) => (r.factor ?? r.ref).trim() === want);
}

/** Rows added by hand, beyond the library's prompts. */
export function extraRows(rows: AnalysisRow[], prompts: LibraryRow[]): AnalysisRow[] {
  const known = new Set(prompts.map((p) => p.prompt.trim()));
  return rows.filter((r) => !known.has((r.factor ?? r.ref).trim()));
}

/** Where a key time the app already holds was recorded: kept on the row, so it is shown and never typed again. */
export const KNOWN_FROM = "KnownFrom";

type TimelineSources = Pick<EventCtx, "timeline" | "incident" | "contacts">;

/** The first notification of these types recorded as done. */
function firstDone(ctx: Pick<EventCtx, "contacts">, types: string[]): ContactRow | undefined {
  return ctx.contacts
    .filter((c) => types.includes(c.type ?? "") && !!c.doneAt)
    .sort((a, b) => (a.doneAt?.getTime() ?? 0) - (b.doneAt?.getTime() ?? 0))[0];
}

/**
 * F7 Part A key times the app already holds, so nobody types them again: the
 * event time, the preservation instruction, and notifications recorded as done.
 * Each follows its source, so correcting the source corrects the timeline.
 */
export function knownKeyTimes(ctx: Pick<EventCtx, "incident" | "contacts">): TimelineRow[] {
  const out: TimelineRow[] = [];
  const add = (key: string, at: Date | undefined, from: string, who?: string) => {
    if (!at) return;
    out.push({ id: -(out.length + 1), ref: key, type: ENTRY_KEY_TIME, happenedAt: at, raw: { [KNOWN_FROM]: from, ...(who ? { WhoInvolved: who } : {}) } });
  };
  add("F07-P3", ctx.incident.eventAt, "Event facts (F1)");
  const client = firstDone(ctx, ["Client"]);
  add("F07-P9", client?.doneAt, "Notification log (F11)", [client?.title, client?.doneBy ? `by ${client.doneBy}` : undefined].filter(Boolean).join(", "));
  const directors = firstDone(ctx, ["Directors"]);
  add("F07-P10", directors?.doneAt, "Notification log (F11)", directors?.doneBy ? `by ${directors.doneBy}` : undefined);
  add("F07-P11", ctx.incident.instructionIssuedAt, "Preservation instruction (F3)");
  const statutory = firstDone(ctx, ["HSE telephone notification", "RIDDOR report"]);
  add("F07-P12", statutory?.doneAt, "Notification log (F11)", [statutory?.type, statutory?.ref ? `ref ${statutory.ref}` : undefined].filter(Boolean).join(", "));
  return out;
}

/** A key time ruled out ("didn't happen") or a factor with no change on the day: kept on INV_Answers as N/A. */
export function answeredNA(ctx: Pick<EventCtx, "answers" | "incident">, key: string): boolean {
  return currentAnswer(ctx, key)?.value === "N/A";
}

/** A key time worked out from another record rather than typed on the timeline. */
export function isKnownTime(row: TimelineRow): boolean {
  return typeof row.raw[KNOWN_FROM] === "string";
}

/** A key time: the row typed on the timeline if there is one, else the time already held elsewhere. */
export function keyTimeFor(ctx: TimelineSources, key: string): TimelineRow | undefined {
  return ctx.timeline.find((t) => t.type === ENTRY_KEY_TIME && t.ref === key) ?? knownKeyTimes(ctx).find((t) => t.ref === key);
}

const byTime = (a: TimelineRow, b: TimelineRow) =>
  (a.happenedAt?.getTime() ?? Infinity) - (b.happenedAt?.getTime() ?? Infinity) || a.id - b.id;

/** Everything on the timeline, earliest first: typed entries and the key times already held. */
export function timelineEntries(ctx: TimelineSources): TimelineRow[] {
  const typed = ctx.timeline.filter((t) => t.type !== ENTRY_GAP);
  const typedKeys = new Set(typed.filter((t) => t.type === ENTRY_KEY_TIME).map((t) => t.ref));
  return [...typed, ...knownKeyTimes(ctx).filter((k) => !typedKeys.has(k.ref))].sort(byTime);
}

/** The entries someone has added to the timeline: what shows the timeline has been built. */
export function builtTimeline(ctx: Pick<EventCtx, "timeline">): TimelineRow[] {
  return ctx.timeline.filter((t) => t.type !== ENTRY_GAP).sort(byTime);
}

export function gapsOf(ctx: Pick<EventCtx, "timeline">): TimelineRow[] {
  return ctx.timeline.filter((t) => t.type === ENTRY_GAP).sort(byRef);
}

/** A gap is settled once it is resolved, or the way to resolve it is written down. */
export function gapSettled(row: TimelineRow): boolean {
  const raw = row.raw;
  const filled = (k: string) => typeof raw[k] === "string" && (raw[k] as string).trim() !== "";
  return filled("ResolvedAt") || filled("HowToResolve");
}

export function whyText(row: AnalysisRow, step: number): string {
  const value = row.raw[`WhyStep${step}`];
  return typeof value === "string" ? value.trim() : "";
}

export interface FactorState {
  prompt: string;
  row?: AnalysisRow;
}

/** The paper form's blank "Other:" line: in the app, other barriers are added as rows of their own. */
export function isOtherLine(prompt: string): boolean {
  return /^other:?$/i.test(prompt.trim());
}

/** Each barrier or human factor the library lists for this level, then any added by hand. */
export function factorStates(ctx: Pick<EventCtx, "lib" | "level" | "analysis">, type: string): FactorState[] {
  const prompts = promptRows(ctx, type === A_BARRIER ? BARRIER_RULE : HUMAN_RULE).filter((p) => !isOtherLine(p.prompt));
  // An "Other:" row set up by an earlier version, never used, is left out.
  const rows = analysisOf(ctx, type).filter((r) => !(isOtherLine(r.factor ?? "") && !r.finding));
  return [
    ...prompts.map((p) => ({ prompt: p.prompt, row: rowForPrompt(rows, p.prompt) })),
    ...extraRows(rows, prompts).map((row) => ({ prompt: row.factor ?? row.ref, row })),
  ];
}

export function barrierNeedsReason(row: AnalysisRow | undefined): boolean {
  return !!row && BARRIER_FAILED.includes(row.finding ?? "") && !row.reason?.trim();
}

export const CAUSE_ORDER: Record<string, number> = { Immediate: 0, Underlying: 1, Root: 2 };

export function causesInOrder(ctx: Pick<EventCtx, "causes">): CauseRow[] {
  return [...ctx.causes].sort((a, b) => (CAUSE_ORDER[a.level ?? ""] ?? 3) - (CAUSE_ORDER[b.level ?? ""] ?? 3) || byRef(a, b));
}

export function actionsForCause(ctx: Pick<EventCtx, "actions">, ref: string): ActionRow[] {
  return ctx.actions.filter((a) => causeRefsOf(a.causeRefs).includes(ref.toUpperCase())).sort(byRef);
}

export interface Coverage {
  /** Underlying and root causes with no action. */
  uncovered: CauseRow[];
  /** Actions that name no cause in the register. */
  unlinked: ActionRow[];
}

/** Policy E9: every underlying and root cause has an action, and every action a cause. */
export function coverageOf(ctx: Pick<EventCtx, "causes" | "actions">): Coverage {
  const refs = new Set(ctx.causes.map((c) => c.ref.toUpperCase()));
  return {
    uncovered: causesInOrder(ctx).filter(
      (c) => (c.level === "Underlying" || c.level === "Root") && actionsForCause(ctx, c.ref).length === 0,
    ),
    unlinked: [...ctx.actions].sort(byRef).filter((a) => !causeRefsOf(a.causeRefs).some((r) => refs.has(r))),
  };
}

/** What F15-4.5 and F08-G8 need from the event: blank items, in words. */
export function outcomeGaps(ctx: Pick<EventCtx, "incident" | "decisions">): string[] {
  const inc = ctx.incident;
  const gaps: string[] = [];
  if (!inc.actualOutcome) gaps.push("actual outcome");
  if (!inc.worstCredible) gaps.push("worst credible outcome");
  if (!inc.likelihood) gaps.push("likelihood");
  if (!inc.severity) gaps.push("severity");
  if (!ctx.decisions.some((d) => d.type === "Level set")) gaps.push("level decision");
  return gaps;
}

export interface CausePicture {
  missingLevels: string[];
  noEvidence: CauseRow[];
  personOnlyRoots: CauseRow[];
}

export function causePicture(ctx: Pick<EventCtx, "causes">): CausePicture {
  const causes = causesInOrder(ctx);
  return {
    missingLevels: ["Immediate", "Underlying", "Root"].filter((l) => !causes.some((c) => c.level === l)),
    noEvidence: causes.filter((c) => !c.evidenceRefs?.trim()),
    personOnlyRoots: causes.filter((c) => !!rootCauseProblem(c.level, c.statement ?? "")),
  };
}

/** The F14 five-working-day target for the first Level 3 briefing. */
export function briefingTarget(ctx: Pick<EventCtx, "incident" | "lib">): DayKey | undefined {
  const reported = ctx.incident.reportedAt;
  return reported ? addWorkingDays(londonDayKey(reported), 5, ctx.lib.holidays) : undefined;
}

export function gateRows(ctx: Pick<EventCtx, "lib" | "level">): LibraryRow[] {
  return stageRows(ctx, "F08", "Event", 4).filter((r) => /^F08-G\d$/.test(r.key));
}

export function learningRows(ctx: Pick<EventCtx, "lib" | "level">): LibraryRow[] {
  return stageRows(ctx, "F09", "Event", 5).filter((r) => /^F09-W\d$/.test(r.key));
}

export function stageFourTasks(ctx: EventCtx): Task[] {
  const tasks: Task[] = [];
  const add = (id: string, label: string, section: SectionId) => tasks.push({ id, label, section });
  const deep = deepAnalysis(ctx.level);

  if (ctx.level === 3 && !ctx.decisions.some((d) => d.type === "Briefing")) {
    add("briefing", "Brief the Managing Director and Technical Director (F14)", "briefing");
  }

  const keysLeft = promptRows(ctx, KEY_TIME_RULE).filter((k) => !keyTimeFor(ctx, k.key) && !answeredNA(ctx, k.key)).length;
  if (keysLeft) add("keytimes", `Add or rule out ${keysLeft} key ${s(keysLeft, "time", "times")}`, "timeline");
  const changes = analysisOf(ctx, A_CHANGE);
  const factorsLeft = promptRows(ctx, CHANGE_RULE).filter((p) => !rowForPrompt(changes, p.prompt) && !answeredNA(ctx, p.key)).length;
  if (factorsLeft) add("change", `Go through ${factorsLeft} ${s(factorsLeft, "factor", "factors")} that could have been different on the day`, "change");
  for (const gap of gapsOf(ctx)) {
    if (!gapSettled(gap)) add(`gap-${gap.id}`, `Say how ${gap.ref} will be resolved`, "timeline");
  }

  if (analysisOf(ctx, A_WORK).length === 0) add("workdone", "Compare work as planned with work as done", "workdone");

  if (deep) {
    const barriers = factorStates(ctx, A_BARRIER);
    const noStatus = barriers.filter((b) => !b.row?.finding).length;
    if (noStatus) add("barriers", `Give a status for ${noStatus} ${s(noStatus, "barrier", "barriers")}`, "barriers");
    for (const b of barriers) {
      if (barrierNeedsReason(b.row)) add(`barrier-${b.row!.id}`, `Say why "${shorten(b.prompt, 40)}" ${b.row!.finding!.toLowerCase()}`, "barriers");
    }
    const noFinding = factorStates(ctx, A_HUMAN).filter((h) => !h.row?.finding).length;
    if (noFinding) {
      add("human", `Say whether ${noFinding} human ${s(noFinding, "factor", "factors")} contributed`, "barriers");
    }
  }

  if (whysNeeded(ctx.level) && !analysisOf(ctx, A_WHYS).some((w) => whyText(w, 1))) add("whys", "Ask the five whys", "whys");

  const picture = causePicture(ctx);
  const named: Record<string, string> = { Immediate: "an immediate", Underlying: "an underlying", Root: "a root" };
  for (const level of picture.missingLevels) add(`cause-${level}`, `Add ${named[level]} cause`, "causes");
  for (const c of picture.noEvidence) add(`evidence-${c.id}`, `Give the evidence for ${c.ref}`, "causes");
  for (const c of picture.personOnlyRoots) add(`root-${c.id}`, `Ask why ${c.ref} happened`, "causes");

  const gateLeft = gateRows(ctx).filter((r) => answerKind(r) === "choice" && !answered(ctx, r)).length;
  if (gateLeft) add("gate", `Answer ${gateLeft} quality ${s(gateLeft, "check", "checks")}`, "gate");
  if (outcomeGaps(ctx).length) add("outcome4", `Record the ${outcomeGaps(ctx).join(", ")}`, "level");
  if (!ctx.decisions.some((d) => d.type === "Analysis reviewed")) add("reviewed", "HSE Lead to review the analysis", "gate");

  const left = checksLeft(ctx, 4);
  if (left) add("checks4", `Answer ${left} stage ${s(left, "check", "checks")}`, "checks4");
  return tasks;
}

// ---------------------------------------------------------------- Stage 5: actions

export const ACTION_CLOSED = "Closed";

/** The due date that counts: a revised date, once one is agreed. */
export function actionDue(row: ActionRow): DayKey | undefined {
  return row.revisedDue ?? row.due;
}

export function actionLate(row: ActionRow, today: DayKey): boolean {
  const due = actionDue(row);
  return row.status !== ACTION_CLOSED && !!due && due < today;
}

/** What an action still needs for F15-5.3, in words. */
export function actionGaps(row: ActionRow): string[] {
  const gaps: string[] = [];
  if (!row.owner) gaps.push("owner");
  if (!row.priority) gaps.push("priority");
  if (!row.due) gaps.push("due date");
  if (!row.completionEvidence) gaps.push("how completion will be shown");
  return gaps;
}

export function allAdminOrPpe(ctx: Pick<EventCtx, "actions">): boolean {
  return ctx.actions.length > 0 && ctx.actions.every((a) => a.hierarchy === "Admin" || a.hierarchy === "PPE");
}

export function stageFiveTasks(ctx: EventCtx): Task[] {
  const tasks: Task[] = [];
  const add = (id: string, label: string, section: SectionId) => tasks.push({ id, label, section });
  const coverage = coverageOf(ctx);
  if (ctx.actions.length === 0 && coverage.uncovered.length === 0) add("actions", "Add the actions", "actions");
  for (const c of coverage.uncovered) add(`cover-${c.id}`, `Add an action for ${c.ref}`, "actions");
  for (const a of coverage.unlinked) add(`link-${a.id}`, `Link ${a.ref} to a cause`, "actions");
  for (const a of [...ctx.actions].sort(byRef)) {
    const gaps = actionGaps(a);
    if (gaps.length) add(`finish-${a.id}`, `Give ${a.ref} its ${gaps.join(", ")}`, "actions");
  }
  const unapproved = ctx.actions.filter((a) => !a.resourceApproval?.trim()).length;
  if (unapproved) {
    add("resources", `Get the Technical Director's resource approval for ${unapproved} ${s(unapproved, "action", "actions")}`, "actions");
  }
  if (!ctx.incident.interimControls) add("interim5", "Write the interim controls", "interim");
  const learningLeft = learningRows(ctx).filter((r) => answerKind(r) === "choice" && !answered(ctx, r)).length;
  if (learningLeft) add("learning", `Answer ${learningLeft} wider learning ${s(learningLeft, "check", "checks")}`, "learning");
  const left = checksLeft(ctx, 5);
  if (left) add("checks5", `Answer ${left} stage ${s(left, "check", "checks")}`, "checks5");
  return tasks;
}

// ---------------------------------------------------------------- worked-out checks for Stages 4 and 5

function stageFourFiveCheck(ctx: EventCtx, key: string): WorkedCheck | undefined {
  const of = (n: number, total: number, what: string) => `${n} of ${total} ${what}`;
  switch (key) {
    case "F08-G3": {
      if (ctx.causes.length === 0) return { state: "open", detail: "No causes recorded yet" };
      const ok = ctx.causes.filter((c) => !!c.evidenceRefs?.trim()).length;
      return { state: ok === ctx.causes.length ? "done" : "open", detail: of(ok, ctx.causes.length, "causes have an evidence reference") };
    }
    case "F08-G4": {
      if (!deepAnalysis(ctx.level)) return { state: "na", detail: "Barrier analysis is for Levels 2 and 3" };
      const failed = factorStates(ctx, A_BARRIER).filter((b) => BARRIER_FAILED.includes(b.row?.finding ?? ""));
      if (failed.length === 0) return { state: "done", detail: "No barrier is marked failed, missing or bypassed" };
      const ok = failed.filter((b) => !barrierNeedsReason(b.row)).length;
      return { state: ok === failed.length ? "done" : "open", detail: of(ok, failed.length, "have a reason") };
    }
    case "F08-G6":
    case "F15-4.2": {
      const n = analysisOf(ctx, A_WORK).length;
      return n ? { state: "done", detail: `${n} ${s(n, "step", "steps")} compared` } : { state: "open", detail: "No work step compared yet" };
    }
    case "F08-G8":
    case "F15-4.5": {
      const gaps = outcomeGaps(ctx);
      return gaps.length ? { state: "open", detail: `Still to record: ${gaps.join(", ")}` } : { state: "done" };
    }
    case "F15-4.3": {
      if (!deepAnalysis(ctx.level)) return { state: "na", detail: "Barrier analysis is for Levels 2 and 3" };
      const rows = [...factorStates(ctx, A_BARRIER), ...factorStates(ctx, A_HUMAN)];
      const noFinding = rows.filter((r) => !r.row?.finding).length;
      const noReason = rows.filter((r) => barrierNeedsReason(r.row)).length;
      if (!noFinding && !noReason) return { state: "done", detail: `${rows.length} barriers and human factors assessed` };
      const parts = [noFinding ? `${noFinding} without a finding` : "", noReason ? `${noReason} failed without a reason` : ""].filter(Boolean);
      return { state: "open", detail: parts.join(", ") };
    }
    case "F15-4.4": {
      const p = causePicture(ctx);
      const parts = [
        p.missingLevels.length ? `No ${p.missingLevels.join(", ").toLowerCase()} cause` : "",
        p.noEvidence.length ? `${p.noEvidence.map((c) => c.ref).join(", ")} without evidence` : "",
        p.personOnlyRoots.length ? `${p.personOnlyRoots.map((c) => c.ref).join(", ")} rests only on the person` : "",
      ].filter(Boolean);
      return parts.length ? { state: "open", detail: parts.join(". ") } : { state: "done", detail: `${ctx.causes.length} causes, each evidenced` };
    }
    case "F15-4.6": {
      if (ctx.level !== 3) return { state: "na", detail: "Level 3 only" };
      const first = ctx.decisions
        .filter((d) => d.type === "Briefing" && d.signedAt)
        .sort((a, b) => a.signedAt!.getTime() - b.signedAt!.getTime())[0];
      const target = briefingTarget(ctx);
      if (!first) {
        const late = target && target < ctx.today;
        return { state: "open", detail: target ? `${late ? "Late. " : ""}Due by ${formatDay(target)}` : "No briefing recorded yet" };
      }
      const day = londonDayKey(first.signedAt!);
      return target && day > target
        ? { state: "done", detail: `Briefed ${formatDay(day)}`, warn: `Late: the target was ${formatDay(target)}` }
        : { state: "done", detail: `Briefed ${formatDay(day)}` };
    }
    case "F15-5.1": {
      if (ctx.causes.length === 0) return { state: "open", detail: "No causes recorded yet" };
      const c = coverageOf(ctx);
      const parts = [
        c.uncovered.length ? `${c.uncovered.map((x) => x.ref).join(", ")} without an action` : "",
        c.unlinked.length ? `${c.unlinked.map((x) => x.ref).join(", ")} without a cause` : "",
      ].filter(Boolean);
      return parts.length ? { state: "open", detail: parts.join(". ") } : { state: "done", detail: "Every cause and action is linked" };
    }
    case "F15-5.2": {
      if (ctx.actions.length === 0) return { state: "open", detail: "No actions yet" };
      const noHierarchy = ctx.actions.filter((a) => !a.hierarchy).length;
      const parts = [
        noHierarchy ? `${noHierarchy} without a hierarchy of control` : "",
        ctx.incident.interimControls ? "" : "Interim controls are not written",
      ].filter(Boolean);
      const warn = allAdminOrPpe(ctx) ? "Every action is Admin or PPE. Look for a stronger control." : undefined;
      return parts.length ? { state: "open", detail: parts.join(". "), warn } : { state: "done", warn };
    }
    case "F15-5.3": {
      if (ctx.actions.length === 0) return { state: "open", detail: "No actions yet" };
      const ok = ctx.actions.filter((a) => actionGaps(a).length === 0 && !!a.resourceApproval?.trim()).length;
      return { state: ok === ctx.actions.length ? "done" : "open", detail: of(ok, ctx.actions.length, "actions complete and resourced") };
    }
    case "F15-5.4": {
      if (!deepAnalysis(ctx.level)) return { state: "na", detail: "Levels 2 and 3" };
      const rows = learningRows(ctx);
      const ok = rows.filter((r) => answered(ctx, r)).length;
      return { state: ok === rows.length ? "done" : "open", detail: of(ok, rows.length, "wider learning checks answered") };
    }
    default:
      return stageSixToEightCheck(ctx, key);
  }
}

// ---------------------------------------------------------------- F14 briefings

export interface ProgressLine {
  planned: string;
  done: string;
  outstanding: string;
  status: "Green" | "Amber" | "Red" | "";
}

const line = (planned: number | string, done: number | string, outstanding: number, late = false): ProgressLine => ({
  planned: String(planned),
  done: String(done),
  outstanding: String(outstanding),
  status: late ? "Red" : outstanding > 0 ? "Amber" : Number(planned) > 0 || typeof planned === "string" ? "Green" : "",
});

/** F14 section 3, worked out live from the lists: planned, done, outstanding and a status. */
export function briefingProgress(ctx: EventCtx): Record<string, ProgressLine> {
  const evidence = ctx.evidence;
  const data = evidence.filter((e) => e.kind === KIND_DATA);
  const tests = evidence.filter((e) => e.kind === "Sample or test");
  const people = needsStatement(ctx);
  const statements = ctx.statements;
  const doneStatements = statements ? people.filter((p) => statementsFor(statements, p).some(statementComplete)).length : undefined;
  const entries = timelineEntries(ctx).length;
  const openGaps = gapsOf(ctx).filter((g) => !gapSettled(g)).length;
  const picture = causePicture(ctx);
  const causeIssues = picture.missingLevels.length + picture.noEvidence.length + picture.personOnlyRoots.length;
  const closed = ctx.actions.filter((a) => a.status === ACTION_CLOSED).length;
  const late = ctx.actions.some((a) => actionLate(a, ctx.today));
  const tested = tests.filter((t) => typeof t.raw.TestReportRef === "string" && (t.raw.TestReportRef as string).trim()).length;
  return {
    "F14-P7": line(evidence.length, evidence.filter((e) => !stillToGet(e)).length, evidence.filter(stillToGet).length),
    "F14-P8": line(data.length, data.filter((e) => !stillToGet(e)).length, data.filter(stillToGet).length),
    "F14-P9":
      doneStatements === undefined
        ? { planned: String(people.length), done: "Restricted", outstanding: "Restricted", status: "" }
        : line(people.length, doneStatements, people.length - doneStatements),
    "F14-P10": line(`${entries} entries`, `${gapsOf(ctx).length - openGaps} gaps settled`, openGaps),
    "F14-P11": line("Immediate, underlying and root causes", `${ctx.causes.length} causes`, causeIssues),
    "F14-P12": line(tests.length, tested, tests.length - tested),
    "F14-P13": line(ctx.actions.length, closed, ctx.actions.length - closed, late),
  };
}

export function progressText(p: ProgressLine): string {
  if (p.done === "Restricted") return `Planned ${p.planned}. Statements are restricted.`;
  return `Planned ${p.planned}. Done ${p.done}. Outstanding ${p.outstanding}${p.status ? `. ${p.status}` : ""}.`;
}

export function briefingsOf(ctx: Pick<EventCtx, "decisions">): DecisionRow[] {
  return ctx.decisions
    .filter((d) => d.type === "Briefing")
    .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0) || a.id - b.id);
}

// ---------------------------------------------------------------- Stage 6: report and sign-off

/** Spec, Sign-off and close 2: who signs at each level. */
export function signOffRoles(level: number): string[] {
  const roles = ["Lead investigator", "HSE Lead"];
  if (level >= 2) roles.push("Operations Manager / Director");
  if (level >= 3) roles.push("Technical Director", "Managing Director");
  return roles;
}

export interface ReportField {
  key: "ExecSummary" | "EventNarrative" | "Conclusions" | "Lessons";
  prop: "execSummary" | "eventNarrative" | "conclusions" | "lessons";
  /** The workbook's "Label in the app". */
  label: string;
  task: string;
  from: number;
}

/** The report boxes kept on INV_Incidents (Form map: F10 sections 2, 6, 13 and 15). */
export const REPORT_FIELDS: ReportField[] = [
  { key: "ExecSummary", prop: "execSummary", label: "Summary: what happened, consequences, main causes, principal actions", task: "Write the summary", from: 1 },
  { key: "EventNarrative", prop: "eventNarrative", label: "Description of the event (facts only, with evidence references)", task: "Write the description of the event", from: 2 },
  { key: "Conclusions", prop: "conclusions", label: "Conclusions", task: "Write the conclusions", from: 1 },
  { key: "Lessons", prop: "lessons", label: "Lessons to share (no names)", task: "Write the lessons to share", from: 1 },
];

/** The F10 boxes a person types or ticks in Stage 6, at this level. */
export function reportRows(ctx: Pick<EventCtx, "lib" | "level">): LibraryRow[] {
  return stageRows(ctx, "F10", "Event", 6).filter((r) => answerKind(r) === "text" || answerKind(r) === "choice");
}

const flat = (v: string | undefined) => (v ?? "").replace(/\r\n/g, "\n").trim();

/** What the signatories sign: every box typed or ticked for the report. Lists the app fills are not part of it. */
export function reportFingerprint(ctx: EventCtx): string {
  const parts: string[] = [];
  for (const f of REPORT_FIELDS) if (ctx.level >= f.from) parts.push(`${f.key}=${flat(ctx.incident[f.prop])}`);
  for (const r of reportRows(ctx)) {
    const a = currentAnswer(ctx, r.key);
    parts.push(`${r.key}=${flat(a?.value)}|${flat(a?.text)}`);
  }
  return fingerprint(parts.join("\n"));
}

export interface ReportVersionInfo {
  no: number;
  decision: DecisionRow;
  fingerprint?: string;
}

export function reportVersions(ctx: Pick<EventCtx, "decisions">): ReportVersionInfo[] {
  return ctx.decisions
    .filter((d) => d.type === "Report version")
    .map((d) => ({
      no: Number(/Version (\d+)/.exec(`${d.outcome ?? ""} ${d.title}`)?.[1] ?? 0),
      decision: d,
      fingerprint: /Report fingerprint ([0-9a-f]{8})/.exec(d.options ?? "")?.[1],
    }))
    .sort((a, b) => a.no - b.no || (a.decision.signedAt?.getTime() ?? 0) - (b.decision.signedAt?.getTime() ?? 0));
}

export function latestVersion(ctx: Pick<EventCtx, "decisions">): ReportVersionInfo | undefined {
  const all = reportVersions(ctx);
  return all[all.length - 1];
}

/** Spec, Sign-off and close 5: a report changed since its last version needs a new version and new signatures. */
export function reportChanged(ctx: EventCtx): boolean {
  const v = latestVersion(ctx);
  return !!v && v.fingerprint !== reportFingerprint(ctx);
}

/** The first signature for each role on a version. */
export function signaturesFor(ctx: Pick<EventCtx, "decisions">, version: ReportVersionInfo): Map<string, DecisionRow> {
  const out = new Map<string, DecisionRow>();
  const at = version.decision.signedAt?.getTime() ?? 0;
  ctx.decisions
    .filter((d) => d.type === "Sign-off" && d.outcome === `Version ${version.no}` && (d.signedAt?.getTime() ?? 0) >= at)
    .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0))
    .forEach((d) => {
      if (d.signerRole && !out.has(d.signerRole)) out.set(d.signerRole, d);
    });
  return out;
}

export interface SignOffState {
  version?: ReportVersionInfo;
  changed: boolean;
  needed: string[];
  signed: Map<string, DecisionRow>;
  missing: string[];
  complete: boolean;
}

export function signOffState(ctx: EventCtx): SignOffState {
  const version = latestVersion(ctx);
  const changed = reportChanged(ctx);
  const needed = signOffRoles(ctx.level);
  const signed = version && !changed ? signaturesFor(ctx, version) : new Map<string, DecisionRow>();
  const missing = needed.filter((r) => !signed.has(r));
  return { version, changed, needed, signed, missing, complete: !!version && !changed && missing.length === 0 };
}

/** Whether one F15 row is satisfied: a tick answered, or a check the app works out passed (or N/A). */
export function checklistDone(ctx: EventCtx, row: LibraryRow): boolean {
  if (answerKind(row) === "worked") {
    if (row.stage === 1) return stageOneChecks(ctx).find((c) => c.row.key === row.key)?.done ?? false;
    const r = workedCheck(ctx, row.key);
    return r?.state === "done" || r?.state === "na";
  }
  return answered(ctx, row);
}

/**
 * Every F15 tick that applies to this event, in form order. The file closure
 * lines (F15-Q38 to Q40) are not ticks: the app fills them when the file closes.
 */
export function checklistRows(ctx: Pick<EventCtx, "lib" | "level" | "incident">): LibraryRow[] {
  return ctx.lib.rows.filter(
    (r) =>
      r.formNo === "F15" &&
      r.kind === "Tick" &&
      (r.key === "F15-1.7" ? ctx.incident.authorityContact === "Yes" : appliesAtLevel(r, ctx.level)),
  );
}

/** Open F15 items in these stages, leaving out the ones named. */
export function openChecklist(ctx: EventCtx, stages: number[], except: string[] = []): LibraryRow[] {
  return checklistRows(ctx).filter((r) => stages.includes(r.stage ?? 0) && !except.includes(r.key) && !checklistDone(ctx, r));
}

/** Spec, Sign-off and close 3: the HSE Lead can't sign while any Stage 1 to 6 item is open. */
export function hseSignBlock(ctx: EventCtx): LibraryRow[] {
  return openChecklist(ctx, [1, 2, 3, 4, 5, 6], ["F15-6.4"]);
}

export function stageSixTasks(ctx: EventCtx): Task[] {
  const tasks: Task[] = [];
  const add = (id: string, label: string, section: SectionId) => tasks.push({ id, label, section });
  for (const f of REPORT_FIELDS) if (ctx.level >= f.from && !ctx.incident[f.prop]) add(`report-${f.key}`, f.task, "report");
  const rows = reportRows(ctx);
  const boxes = rows.filter((r) => answerKind(r) === "text" && !answered(ctx, r)).length;
  if (boxes) add("report-boxes", `Fill ${boxes} report ${s(boxes, "box", "boxes")}`, "report");
  const met = rows.filter((r) => answerKind(r) === "choice" && !answered(ctx, r)).length;
  if (met) add("compliance", `Answer ${met} compliance ${s(met, "check", "checks")}`, "report");
  if (ctx.level >= 2 && !ctx.decisions.some((d) => d.type === "Factual accuracy check")) {
    add("accuracy", "Get the facts checked by those involved", "accuracy");
  }
  const left = checksLeft(ctx, 6);
  if (left) add("checks6", `Confirm ${left} stage ${s(left, "check", "checks")}`, "checks6");
  const so = signOffState(ctx);
  if (!so.version) add("version", "Save the report as a version", "signoff");
  else if (so.changed) add("version", `Save version ${so.version.no + 1}: the report has changed`, "signoff");
  else if (so.missing.length) add("signoff", `Sign-off: ${so.missing.join(", ")}`, "signoff");
  return tasks;
}

// ---------------------------------------------------------------- Stage 7: feedback

const TOLD_FIRST = ["Involved", "Witness", "Reporter"];

/** Everyone connected to the event, the people told first at the top. */
export function feedbackPeople(ctx: Pick<EventCtx, "people">): PersonRow[] {
  const rank = (p: PersonRow) => (TOLD_FIRST.includes(p.group ?? "") ? TOLD_FIRST.indexOf(p.group ?? "") : p.group === TEAM_GROUP ? 9 : 5);
  return [...ctx.people].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** Notifications still needing an answer: required and not done, or not yet known. */
export function unsettledContacts(ctx: Pick<EventCtx, "contacts">): ContactRow[] {
  return ctx.contacts.filter((c) => !c.doneAt && (c.required === "Yes" || c.required === "Not yet known"));
}

export function stageSevenTasks(ctx: EventCtx): Task[] {
  const tasks: Task[] = [];
  const add = (id: string, label: string, section: SectionId) => tasks.push({ id, label, section });
  const people = feedbackPeople(ctx);
  const undecided = people.filter((p) => !p.feedbackNeeded && p.group !== TEAM_GROUP).length;
  if (undecided) add("told-who", `Say whether ${undecided} ${s(undecided, "person needs", "people need")} to be told the outcome`, "told");
  const toTell = people.filter((p) => p.feedbackNeeded === "Yes" && !p.feedbackAt).length;
  if (toTell) add("told", `Tell ${toTell} ${s(toTell, "person", "people")} the outcome`, "told");
  if (!ctx.incident.lessonsIssuedAt) add("lessons-issued", "Issue the lessons", "lessons");
  const q6 = ctx.lib.byKey.get("F11-Q6");
  if (q6 && !answered(ctx, q6)) add("lessons-updates", "Say which templates or training change", "lessons");
  const unsettled = unsettledContacts(ctx).length;
  if (unsettled) add("contacts7", `Settle ${unsettled} ${s(unsettled, "notification", "notifications")}`, "contacts");
  const left = checksLeft(ctx, 7);
  if (left) add("checks7", `Confirm ${left} stage ${s(left, "check", "checks")}`, "checks7");
  return tasks;
}

// ---------------------------------------------------------------- Stage 8: close

export const REOPEN_RESULTS = ["Partly worked", "Did not work"];

/** A closed action still waiting for its effectiveness check result. */
export function awaitingCheck(row: ActionRow): boolean {
  return row.status === ACTION_CLOSED && (!row.checkResult || row.checkResult === "Not checked");
}

/** Spec, Actions 4: the person who checks an action can't be its owner. */
export function checkerIsOwner(checkedBy: string | undefined, owner: string | undefined): boolean {
  const a = (checkedBy ?? "").trim().toLowerCase();
  const b = (owner ?? "").trim().toLowerCase();
  return !!a && !!b && a === b;
}

/** A milestone met on time, or moved with a reason and an approver (F15-8.2). */
export function milestoneSettled(plan: PlanRow): boolean {
  if (!plan.actualDate) return false;
  const due = effectiveDue(plan);
  if (!due || plan.actualDate <= due) return true;
  return !!plan.revisedDate && !!plan.revisedReason && !!plan.revisedApprovedBy;
}

export function applicableMilestones(ctx: Pick<EventCtx, "plan" | "lib" | "level">): PlanRow[] {
  return ctx.plan
    .filter((p) => p.kind === "Milestone")
    .filter((p) => {
      const libRow = p.milestoneNo !== undefined ? ctx.lib.byKey.get(`M${p.milestoneNo}`) : undefined;
      return libRow ? appliesAtLevel(libRow, ctx.level) : true;
    })
    .sort((a, b) => (a.milestoneNo ?? 0) - (b.milestoneNo ?? 0));
}

/** The latest effectiveness check, for "Date all effectiveness checks complete". */
export function lastCheckDay(ctx: Pick<EventCtx, "actions">): DayKey | undefined {
  return ctx.actions
    .map((a) => a.checkedAt)
    .filter((d): d is DayKey => !!d)
    .sort()
    .pop();
}

/** Spec, Sign-off and close 6: the file closes only when every checklist item is done. */
export function closeBlock(ctx: EventCtx): LibraryRow[] {
  // 8.3 is ticked by closing: the close confirmation says the file is complete and secured.
  return openChecklist(ctx, [1, 2, 3, 4, 5, 6, 7, 8], ["F15-8.3", "F15-8.4"]);
}

/** Kept ten years after closing (policy Section 16: three years minimum, ten recommended). */
export function retentionFor(closed: Date): DayKey {
  return addMonths(londonDayKey(closed), 120);
}

export function stageEightTasks(ctx: EventCtx): Task[] {
  const tasks: Task[] = [];
  const add = (id: string, label: string, section: SectionId) => tasks.push({ id, label, section });
  const open = ctx.actions.filter((a) => a.status !== ACTION_CLOSED).length;
  if (open) add("close-actions", `Close ${open} ${s(open, "action", "actions")}`, "effect");
  const waiting = ctx.actions.filter(awaitingCheck).length;
  if (waiting) add("check-actions", `Check whether ${waiting} ${s(waiting, "action", "actions")} worked`, "effect");
  const last = lastCheckDay(ctx);
  if (last && !ctx.decisions.some((d) => d.type === "Effectiveness reviewed" && d.signedAt && londonDayKey(d.signedAt) >= last)) {
    add("td-told", "Tell the Technical Director the check results", "effect");
  }
  const unsettled = applicableMilestones(ctx).filter((m) => !milestoneSettled(m)).length;
  if (unsettled) add("timescales", `Settle ${unsettled} ${s(unsettled, "milestone", "milestones")}`, "timescales");
  const ticks = openChecklist(ctx, [8]).filter((r) => answerKind(r) === "choice").length;
  if (ticks) add("checks8", `Confirm ${ticks} closing ${s(ticks, "check", "checks")}`, "master");
  if (ctx.incident.status !== "Closed") add("close-file", "Close the file", "master");
  return tasks;
}

function stageSixToEightCheck(ctx: EventCtx, key: string): WorkedCheck | undefined {
  switch (key) {
    case "F15-6.1": {
      const v = latestVersion(ctx);
      return v ? { state: "done", detail: `Version ${v.no}` } : { state: "open", detail: "No version saved yet" };
    }
    case "F15-6.2": {
      if (ctx.level < 2) return { state: "na", detail: "Levels 2 and 3" };
      const n = ctx.decisions.filter((d) => d.type === "Factual accuracy check").length;
      return n ? { state: "done", detail: `${n} ${s(n, "check", "checks")} recorded` } : { state: "open", detail: "Not recorded yet" };
    }
    case "F15-6.4": {
      const so = signOffState(ctx);
      if (!so.version) return { state: "open", detail: "No version saved yet" };
      if (so.changed) return { state: "open", detail: `The report has changed since version ${so.version.no}` };
      return so.missing.length
        ? { state: "open", detail: `Version ${so.version.no}: still to sign: ${so.missing.join(", ")}` }
        : { state: "done", detail: `Version ${so.version.no} signed by all ${so.needed.length}` };
    }
    case "F15-7.1": {
      const people = feedbackPeople(ctx).filter((p) => p.group !== TEAM_GROUP);
      const undecided = people.filter((p) => !p.feedbackNeeded).length;
      const yes = people.filter((p) => p.feedbackNeeded === "Yes");
      const told = yes.filter((p) => !!p.feedbackAt).length;
      if (undecided) return { state: "open", detail: `${undecided} not yet marked` };
      if (yes.length === 0) return { state: "na", detail: "Nobody needs to be told" };
      return { state: told === yes.length ? "done" : "open", detail: `${told} of ${yes.length} told` };
    }
    case "F15-7.2": {
      const inc = ctx.incident;
      if (!inc.lessons || !inc.lessonsIssuedAt) return { state: "open", detail: !inc.lessons ? "Lessons not written" : "Lessons not issued" };
      const signed = inc.signedOffAt ? londonDayKey(inc.signedOffAt) : undefined;
      const target = signed ? addWorkingDays(signed, 5, ctx.lib.holidays) : undefined;
      const detail = `Issued ${formatDay(inc.lessonsIssuedAt)}`;
      return target && inc.lessonsIssuedAt > target
        ? { state: "done", detail, warn: `Late: due within 5 working days of sign-off, by ${formatDay(target)}` }
        : { state: "done", detail };
    }
    case "F15-7.3": {
      if (ctx.level < 2) return { state: "na", detail: "Levels 2 and 3" };
      const required = ctx.contacts.filter((c) => c.required === "Yes");
      const done = required.filter((c) => !!c.doneAt).length;
      const unknown = ctx.contacts.filter((c) => c.required === "Not yet known" && !c.doneAt).length;
      const parts = [`${done} of ${required.length} required done`, unknown ? `${unknown} not yet known` : ""].filter(Boolean);
      return { state: done === required.length && !unknown ? "done" : "open", detail: parts.join(". ") };
    }
    case "F15-8.1": {
      if (ctx.actions.length === 0) return { state: "open", detail: "No actions" };
      const open = ctx.actions.filter((a) => a.status !== ACTION_CLOSED).length;
      const waiting = ctx.actions.filter(awaitingCheck).length;
      const parts = [open ? `${open} still open` : "", waiting ? `${waiting} not checked yet` : ""].filter(Boolean);
      return parts.length ? { state: "open", detail: parts.join(", ") } : { state: "done", detail: `${ctx.actions.length} checked` };
    }
    case "F15-8.2": {
      const ms = applicableMilestones(ctx);
      const ok = ms.filter(milestoneSettled).length;
      return { state: ok === ms.length ? "done" : "open", detail: `${ok} of ${ms.length} met or moved with a reason` };
    }
    case "F15-8.4":
      return ctx.incident.status === "Closed" ? { state: "done", detail: "Closed" } : { state: "open", detail: "Not closed yet" };
    case "F10-A1":
      if (ctx.level < 2) return { state: "na" };
      return builtTimeline(ctx).length ? { state: "done" } : { state: "open", detail: "No timeline rows" };
    case "F10-A2":
      return ctx.evidence.length ? { state: "done" } : { state: "open", detail: "No evidence rows" };
    case "F10-A3":
      if (ctx.level < 2) return { state: "na" };
      if (ctx.statements === null) return { state: "restricted", detail: "Statements are restricted" };
      return ctx.statements.length ? { state: "done" } : { state: "open", detail: "No statement rows" };
    case "F10-A4":
      if (ctx.level < 2) return { state: "na" };
      return analysisOf(ctx, A_BARRIER).some((b) => !!b.finding) || ctx.causes.length ? { state: "done" } : { state: "open", detail: "No barrier or cause rows" };
    case "F10-A5":
      return ctx.actions.length ? { state: "done" } : { state: "open", detail: "No action rows" };
    case "F10-A6": {
      if (ctx.level < 3) return { state: "na" };
      const tests = ctx.evidence.filter((e) => e.kind === "Sample or test");
      if (tests.length === 0) return { state: "na", detail: "No sample or test" };
      return tests.some((t) => typeof t.raw.TestReportRef === "string" && !!(t.raw.TestReportRef as string).trim()) ? { state: "done" } : { state: "open" };
    }
    case "F10-A7": {
      if (ctx.level < 2) return { state: "na" };
      const files = ctx.evidence.filter((e) => typeof e.raw.FileLink === "string" && !!(e.raw.FileLink as string).trim());
      if (files.length) return { state: "done" };
      return ctx.evidence.some((e) => e.kind === "Photo or video") ? { state: "open", detail: "No file linked yet" } : { state: "na" };
    }
    default: {
      // Stage 1 checks are worked out with the Stage 1 rules.
      if (/^F15-1\./.test(key)) {
        const c = stageOneChecks(ctx).find((x) => x.row.key === key);
        return c ? { state: c.done ? "done" : "open", detail: c.missing.join(". ") || undefined } : undefined;
      }
      return undefined;
    }
  }
}

// ---------------------------------------------------------------- F10 items kept elsewhere

/** F10-Q6: the scope as F2 recorded it (F02-Q2 to F02-Q5). */
export function scopeFromF2(ctx: EventCtx): string | undefined {
  const lines = ["F02-Q2", "F02-Q3", "F02-Q4", "F02-Q5"]
    .map((key) => {
      const row = ctx.lib.byKey.get(key);
      const text = currentAnswer(ctx, key)?.text;
      return row && text ? `${row.prompt}: ${text}` : undefined;
    })
    .filter((l): l is string => !!l);
  return lines.length ? lines.join("\n") : undefined;
}

/** F10-Q7: the methods the analysis tables show were used. */
export function methodsUsed(ctx: EventCtx): string {
  const out: string[] = [];
  if (builtTimeline(ctx).length) out.push("Timeline (F7)");
  if (ctx.analysis.some((a) => a.type === "Change")) out.push("Change analysis (F7)");
  if (analysisOf(ctx, A_WORK).length) out.push("Work as planned compared with work as done (F8)");
  if (analysisOf(ctx, A_WHYS).some((w) => whyText(w, 1))) out.push("Five whys (F8)");
  if (analysisOf(ctx, A_BARRIER).some((b) => !!b.finding)) out.push("Barrier analysis (F8)");
  if (analysisOf(ctx, A_HUMAN).some((h) => !!h.finding)) out.push("Human factors (F8)");
  if (ctx.causes.some((c) => !!c.parent)) out.push("Causal tree (F8)");
  return out.join(", ");
}

/** How much of the master checklist (F15) is done. */
export function checklistCount(ctx: EventCtx): { done: number; total: number } {
  const rows = checklistRows(ctx);
  return { done: rows.filter((r) => checklistDone(ctx, r)).length, total: rows.length };
}

// ---------------------------------------------------------------- milestones the records settle

export interface MilestoneAuto {
  /** The day the records show it was done, once they do. */
  day?: DayKey;
  /** What fills it in, shown in the timetable instead of a "Record as done" button. */
  note: string;
}

function dayOf(at: Date | undefined): DayKey | undefined {
  return at ? londonDayKey(at) : undefined;
}

function latestDay(days: (DayKey | undefined)[]): DayKey | undefined {
  return days.filter((d): d is DayKey => !!d).sort().pop();
}

function firstDecision(ctx: Pick<EventCtx, "decisions">, type: string): DecisionRow | undefined {
  return ctx.decisions
    .filter((d) => d.type === type && !!d.signedAt)
    .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0))[0];
}

/**
 * How a milestone is filled in from the records, so its date is never typed
 * twice. Undefined: the records can't show it (it is recorded by hand).
 */
export function milestoneAuto(ctx: EventCtx, plan: PlanRow): MilestoneAuto | undefined {
  switch (plan.milestoneNo) {
    case 3: {
      const people = needsStatement(ctx);
      const statements = ctx.statements;
      if (statements === null || people.length === 0) return undefined;
      const note = "Fills in when every statement is complete";
      const complete = people.map((p) => statementsFor(statements, p).find(statementComplete));
      if (complete.some((st) => !st)) return { note };
      return {
        note,
        day: latestDay(complete.map((st) => dayOf(parseInstant(st?.raw.SignedAt) ?? st?.savedAt ?? st?.interviewAt))),
      };
    }
    case 4:
      return { note: "Fills in when the HSE Lead marks the analysis as reviewed", day: dayOf(firstDecision(ctx, "Analysis reviewed")?.signedAt) };
    case 5:
      return { note: "Fills in when the first briefing is recorded", day: dayOf(firstDecision(ctx, "Briefing")?.signedAt) };
    case 6:
      return { note: "Fills in when the last signature goes on the report", day: dayOf(ctx.incident.signedOffAt) };
    case 7: {
      const note = "Fills in when the lessons are issued and everyone who must be told has been";
      const told = workedCheck(ctx, "F15-7.1");
      if (!ctx.incident.lessonsIssuedAt || !(told?.state === "done" || told?.state === "na")) return { note };
      return {
        note,
        day: latestDay([ctx.incident.lessonsIssuedAt, ...ctx.people.filter((p) => p.feedbackNeeded === "Yes").map((p) => p.feedbackAt)]),
      };
    }
    case 8: {
      if (ctx.actions.length === 0) return undefined;
      const note = "Fills in when every action is closed and its check is recorded";
      return workedCheck(ctx, "F15-8.1")?.state === "done" ? { note, day: lastCheckDay(ctx) } : { note };
    }
    default:
      return undefined;
  }
}

/** Milestones the records show are done but whose date isn't filled in yet: the app fills them in. */
export function milestonesToSettle(ctx: EventCtx): { plan: PlanRow; day: DayKey }[] {
  return applicableMilestones(ctx).flatMap((plan) => {
    if (plan.actualDate) return [];
    const day = milestoneAuto(ctx, plan)?.day;
    if (!day) return [];
    return [{ plan, day: day > ctx.today ? ctx.today : day }];
  });
}
