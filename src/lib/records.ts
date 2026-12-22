// Column specs for the lists Stage 2 and Stage 3 write to: the workbook's
// exact column names, "Label in the app", type, choices, "Needed before
// saving" and "Shown from level". Forms are built from these, so a label is
// written here once and never reworded in a screen.
import { dateTimeFrom, dateTimeProblem, dateTimeToInstant, type DateTimeValue } from "@/lib/datetime-value";
import { isDayKey, parseDayValue, parseInstant, toSharePointInstant } from "@/lib/dates";
import { choice, num } from "@/lib/model";

export type FieldType = "text" | "note" | "choice" | "datetime" | "date" | "number" | "link";

export interface ColumnSpec {
  key: string;
  label: string;
  type: FieldType;
  choices?: readonly string[];
  /** "Needed before saving" in the workbook. */
  needed?: boolean;
  /** "Shown from level" in the workbook. */
  from?: 2 | 3;
}

export const YES_NO = ["Yes", "No"] as const;

const col = (key: string, label: string, type: FieldType, extra: Omit<ColumnSpec, "key" | "label" | "type"> = {}): ColumnSpec => ({
  key,
  label,
  type,
  ...extra,
});

// ---------------------------------------------------------------- INV_Evidence

export const EVIDENCE_CATEGORIES = ["PE People", "PS Position", "PT Parts", "PR Paper and data"] as const;
export const EVIDENCE_KINDS = ["Item", "Photo or video", "Document", "Data held by others", "Sample or test"] as const;
export const EVIDENCE_STATUSES = [
  "To get",
  "Requested",
  "Confirmed kept",
  "Held",
  "Sent for test",
  "Released",
  "Not available",
] as const;

export const KIND_PHOTO = "Photo or video";
export const KIND_DATA = "Data held by others";
export const KIND_SAMPLE = "Sample or test";
export const KIND_DOCUMENT = "Document";
export const STATUS_TO_GET = "To get";
export const STATUS_REQUESTED = "Requested";
export const STATUS_RELEASED = "Released";
export const STATUS_HELD = "Held";

export const EVIDENCE_COLUMNS: ColumnSpec[] = [
  col("Category", "Category", "choice", { choices: EVIDENCE_CATEGORIES, needed: true }),
  col("ItemKind", "What it is", "choice", { choices: EVIDENCE_KINDS, needed: true }),
  col("ItemDescription", "Description (make, serial number, condition; or what the photo shows)", "note", { needed: true }),
  col("FoundWhere", "Where found, or who holds it", "text"),
  col("CollectedBy", "Collected or taken by", "text"),
  col("CollectedAt", "Date and time collected", "datetime"),
  col("OriginalOrCopy", "Original or copy", "choice", { choices: ["Original", "Copy"] }),
  col("StoredWhere", "Stored where", "text"),
  col("RelevantTo", "Relevant to (cause, timeline entry, statement)", "text"),
  col("EvidenceStatus", "Status", "choice", { choices: EVIDENCE_STATUSES, needed: true }),
  col("DateRange", "Date and time range wanted", "text", { from: 2 }),
  col("RequestedAt", "Requested on", "datetime"),
  col("ConfirmedBy", "Confirmed kept (date, by)", "text", { from: 2 }),
  col("ReceivedAt", "Received on", "datetime"),
  col("EvidenceNotes", "Notes (missing, incomplete, contradicts)", "note"),
  col("DirectionFacing", "Photo: direction facing or position", "text"),
  col("ScaleUsed", "Photo: scale used?", "choice", { choices: YES_NO }),
  col("TestWanted", "Test wanted and the question it answers", "note", { from: 2 }),
  col("TestBy", "Test organisation", "text", { from: 2 }),
  col("TestReportRef", "Test report reference and result", "note", { from: 2 }),
  col("ReleaseReason", "Release: reason and condition recorded", "note"),
  col("ReleasedBy", "Release authorised by (lead investigator)", "text"),
  col("ReleasedAt", "Released on", "date"),
  col("FileLink", "File in the event's folder", "link"),
];

/** PE, PS, PT or PR: the reference prefix for a category. */
export function categoryCode(category: string | undefined): string | undefined {
  const code = category?.slice(0, 2);
  return code && /^P[ESTR]$/.test(code) ? code : undefined;
}

/**
 * Which evidence columns show for this row. The spec: "Shown from level"
 * hides a column below its level; labels starting Photo or Release show only
 * for that kind of row; the test columns show for a Sample or test.
 */
export function evidenceColumnShown(spec: ColumnSpec, level: number, kind: string, status: string): boolean {
  if (spec.from && level < spec.from) return false;
  if (spec.label.startsWith("Photo")) return kind === KIND_PHOTO;
  if (spec.label.startsWith("Release")) return status === STATUS_RELEASED;
  if (["TestWanted", "TestBy", "TestReportRef"].includes(spec.key)) return kind === KIND_SAMPLE;
  return true;
}

// ---------------------------------------------------------------- INV_Custody

export const CUSTODY_COLUMNS: ColumnSpec[] = [
  col("HandoverAt", "Date and time", "datetime", { needed: true }),
  col("ConditionAtHandover", "Condition at handover", "note", { needed: true }),
  col("HandedOverBy", "Handed over by", "text", { needed: true }),
  col("ReceivedBy", "Received by", "text", { needed: true }),
  col("NewLocation", "Reason and new location", "text"),
  col("SealNo", "Seal or tag number", "text"),
];

// ---------------------------------------------------------------- INV_People

export const PERSON_GROUPS = [
  "Involved",
  "Witness",
  "Reporter",
  "Supervisor",
  "Gave instructions",
  "Client",
  "Subcontractor",
  "Patient or public",
  "Investigation team",
  "Outside party",
] as const;
export const TEAM_GROUP = "Investigation team";

export const PERSON_COLUMNS: ColumnSpec[] = [
  col("Title", "Name", "text", { needed: true }),
  col("PersonRole", "Role or job title", "text", { needed: true }),
  col("Organisation", "Employer or organisation", "text"),
  col("PersonGroup", "Connection to the event", "choice", { choices: PERSON_GROUPS, needed: true }),
  col("ContactDetails", "Contact details", "text"),
  col("Responsibilities", "Responsibilities, or their part in the event", "note"),
  col("Independent", "Independent of the event? (team only)", "choice", { choices: ["Yes", "No", "N/A"] }),
  col("TimeAvailable", "Time available (team only)", "text", { from: 2 }),
  col("AccessArrangement", "Access arrangement and permissions", "text", { from: 2 }),
  col("InterviewNeeded", "Statement needed?", "choice", { choices: YES_NO, needed: true }),
  col("InterviewPriority", "Interview order (1 first)", "number"),
  col("MustPreserve", "Must receive the preservation instruction?", "choice", { choices: YES_NO }),
  col("FeedbackNeeded", "Must be told the outcome?", "choice", { choices: YES_NO }),
  col("WelfareCheck", "Welfare check", "text"),
];

/** "(team only)" columns show only for the investigation team. */
export function personColumnShown(spec: ColumnSpec, level: number, group: string): boolean {
  if (spec.from && level < spec.from) return false;
  if (spec.label.includes("(team only)")) return group === TEAM_GROUP;
  return true;
}

// ---------------------------------------------------------------- INV_Statements

export const WHY_INTERVIEWED = [
  "Involved",
  "Witness",
  "Supervisor",
  "Gave instructions",
  "Maintains or owns equipment",
  "Client",
  "Subcontractor",
  "Other",
] as const;
export const INTERVIEW_STATUSES = ["Planned", "Held", "Refused", "Unavailable"] as const;
export const SIGNED_STATUSES = ["Not yet signed", "Signed", "Declined to sign"] as const;
export const SIGNED = "Signed";
export const DECLINED = "Declined to sign";
export const HELD = "Held";

/** The ten areas F5 plans and F6 records, in order. */
export const AREA_COLUMNS = [
  "Q1Planning",
  "Q2Permit",
  "Q3Equipment",
  "Q4Training",
  "Q5Supervision",
  "Q6Pressure",
  "Q7Environment",
  "Q8StopWork",
  "Q9EarlierEvents",
  "Q10NormalPractice",
] as const;

/** Needed for the plan, whatever the interview status. */
const PLAN_NEEDED = new Set(["PersonName", "WhyInterviewed", "InterviewAt", "Interviewer", "InterviewStatus"]);

export const STATEMENT_COLUMNS: ColumnSpec[] = [
  col("PersonName", "Name, job title, employer", "text", { needed: true }),
  col("WhyInterviewed", "Relationship to the event", "choice", { choices: WHY_INTERVIEWED, needed: true }),
  col("ArrangedThrough", "Arranged through (employer or client) and by whom", "text", { from: 2 }),
  col("FitAndAdjustments", "Fit to be interviewed? Adjustments needed", "note", { from: 2 }),
  col("Companion", "Companion or representative", "text"),
  col("InterviewAt", "Date and time", "datetime", { needed: true }),
  col("InterviewPlace", "Place", "text"),
  col("Interviewer", "Interviewer", "text", { needed: true }),
  col("NoteTaker", "Note-taker", "text", { from: 2 }),
  col("SupportOffered", "Support offered before and after", "text"),
  col("ItemsToShow", "Documents or items to show (never another statement)", "note", { from: 2 }),
  col("SpecificQuestions", "Specific questions for this person", "note", { from: 2 }),
  col("HandleWithCare", "Issues to handle with care", "note", { from: 2 }),
  col("InterviewStatus", "Interview status", "choice", { choices: INTERVIEW_STATUSES, needed: true }),
  col("EndedAt", "Time ended, breaks and who was present", "text", { from: 2 }),
  col("ToldPurpose", "Purpose explained: prevent a recurrence, not blame", "choice", { choices: YES_NO, needed: true }),
  col("ToldUse", "Told how the statement is recorded, used, stored and who may see it", "choice", { choices: YES_NO, needed: true }),
  col("ToldDisclosure", "Told it may be requested by authorities, insurers and clients and used in civil claims", "choice", {
    choices: YES_NO,
    needed: true,
  }),
  col("ToldCompanion", "Told they may have a companion, take breaks and stop", "choice", { choices: YES_NO, needed: true }),
  col("FitAndWilling", "Person confirmed they are fit and willing", "choice", { choices: YES_NO, needed: true }),
  col("TimeInRole", "Job role and how long in it", "text"),
  col("TrainingHeld", "Training and authorisations relevant to the task", "note"),
  col("SiteExperience", "Experience of this site, system or type of work", "note"),
  col("HoursWorked", "Hours worked in the previous 24 hours and 7 days", "text"),
  col("FreeAccount", "Free account, in the person's own words", "note", { needed: true }),
  col("Q1Planning", "How the task was planned and who gave the instructions", "note"),
  col("Q2Permit", "Whether the permit, risk assessment and method statement were suitable and understood", "note"),
  col("Q3Equipment", "Tools and equipment: condition, suitability, inspection", "note"),
  col("Q4Training", "Training, experience and familiarity with this system", "note"),
  col("Q5Supervision", "Supervision and communication, including with the client", "note"),
  col("Q6Pressure", "Time, programme or client pressure", "note"),
  col("Q7Environment", "The working environment: access, light, noise, housekeeping", "note"),
  col("Q8StopWork", "Whether the person felt able to stop the work", "note"),
  col("Q9EarlierEvents", "Earlier events, near misses or concerns raised", "note"),
  col("Q10NormalPractice", "How the task is normally done compared with how it was done", "note"),
  col("SketchRefs", "Sketch or photo references", "text"),
  col("PreventionView", "What the person thinks could have prevented this", "note"),
  col("AnythingElse", "Anything else, or any concern they want raised", "note"),
  col("ReadBack", "Read back and corrected, corrections initialled?", "choice", { choices: YES_NO, needed: true }),
  col("Uninterrupted", "Free account completed without interruption?", "choice", { choices: YES_NO, from: 2 }),
  col("SignedStatus", "Signature", "choice", { choices: SIGNED_STATUSES, needed: true }),
  col("SignedAt", "Signed on", "datetime"),
  col("DeclinedReason", "If declined: reason and second-person witness", "note"),
  col("IssuesArising", "Welfare, distress or safety issue raised", "note"),
  col("FollowUp", "Follow-up needed", "note"),
  col("InterviewerNote", "Interviewer's note (not part of the statement)", "note"),
  col("SignedCopyLink", "Signed copy in INV_StatementFiles", "link"),
];

export const STATEMENT_SPEC = new Map(STATEMENT_COLUMNS.map((c) => [c.key, c]));

/**
 * The plan's columns are needed from the start; the statement's own needed
 * columns become needed once the interview has been held.
 */
export function statementNeeded(spec: ColumnSpec, status: string): boolean {
  if (!spec.needed) return false;
  if (PLAN_NEEDED.has(spec.key)) return true;
  return status === HELD;
}

export function statementColumnShown(spec: ColumnSpec, level: number, signedStatus: string): boolean {
  if (spec.from && level < spec.from) return false;
  if (spec.label.startsWith("If declined")) return signedStatus === DECLINED;
  return true;
}

// ---------------------------------------------------------------- form values

export type FormValue = string | DateTimeValue;
export type FormValues = Record<string, FormValue>;

export function emptyValue(spec: ColumnSpec): FormValue {
  return spec.type === "datetime" ? { day: undefined, time: "" } : "";
}

/** A row's values for the form. Text is kept exactly as stored. */
export function valuesFrom(specs: ColumnSpec[], raw: Record<string, unknown> | undefined): FormValues {
  const out: FormValues = {};
  for (const spec of specs) {
    const value = raw?.[spec.key];
    switch (spec.type) {
      case "choice":
        out[spec.key] = choice(value) ?? "";
        break;
      case "datetime":
        out[spec.key] = dateTimeFrom(parseInstant(value));
        break;
      case "date":
        out[spec.key] = parseDayValue(value) ?? "";
        break;
      case "number": {
        const n = num(value);
        out[spec.key] = n === undefined ? "" : String(n);
        break;
      }
      default:
        out[spec.key] = typeof value === "string" ? value : "";
    }
  }
  return out;
}

export function isBlank(value: FormValue | undefined): boolean {
  if (value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  return !value.day && !value.time.trim();
}

function sameValue(a: FormValue | undefined, b: FormValue | undefined): boolean {
  if (typeof a === "string" || typeof b === "string" || a === undefined || b === undefined) {
    const x = typeof a === "string" ? a.replace(/\r\n/g, "\n").trim() : "";
    const y = typeof b === "string" ? b.replace(/\r\n/g, "\n").trim() : "";
    return x === y;
  }
  return a.day === b.day && a.time.trim() === b.time.trim();
}

const HTTPS_LINK = /^https:\/\/[^\s]+$/i;

/** A problem with one value, in words a person can act on. */
export function valueProblem(spec: ColumnSpec, value: FormValue | undefined, needed: boolean): string | undefined {
  if (spec.type === "datetime") return dateTimeProblem((value as DateTimeValue) ?? { day: undefined, time: "" }, needed);
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) {
    if (!needed) return undefined;
    if (spec.type === "choice") return "Choose one.";
    if (spec.type === "date") return "Choose the date.";
    return "Fill this in.";
  }
  if (spec.type === "date" && !isDayKey(text)) return "Choose the date.";
  if (spec.type === "number" && !/^\d{1,4}$/.test(text)) return "Enter a whole number, such as 1.";
  if ((spec.type === "text" || spec.type === "link") && text.length > 255) return "Keep this to 255 characters.";
  if (spec.type === "link" && !HTTPS_LINK.test(text)) return "Paste a full link that starts with https://";
  if (spec.type === "choice" && spec.choices && !spec.choices.includes(text)) return "Choose one of the options.";
  return undefined;
}

/**
 * The fields to send. A new row sends what was filled in; an edit sends only
 * what changed, and an emptied box clears the column.
 */
export function payloadFrom(
  specs: ColumnSpec[],
  values: FormValues,
  initial: FormValues | undefined,
  needed: (spec: ColumnSpec) => boolean,
): { payload: Record<string, unknown>; problems: Record<string, string> } {
  const payload: Record<string, unknown> = {};
  const problems: Record<string, string> = {};
  for (const spec of specs) {
    const value = values[spec.key];
    const problem = valueProblem(spec, value, needed(spec));
    if (problem) {
      problems[spec.key] = problem;
      continue;
    }
    if (initial && sameValue(value, initial[spec.key])) continue;
    if (isBlank(value)) {
      // A Choice is never emptied by the app; everything else can be cleared.
      if (initial && spec.type !== "choice" && !isBlank(initial[spec.key])) payload[spec.key] = null;
      continue;
    }
    switch (spec.type) {
      case "choice":
        payload[spec.key] = { Value: (value as string).trim() };
        break;
      case "datetime": {
        const instant = dateTimeToInstant(value as DateTimeValue);
        if (instant) payload[spec.key] = toSharePointInstant(instant);
        break;
      }
      case "number":
        payload[spec.key] = Number((value as string).trim());
        break;
      case "date":
        payload[spec.key] = (value as string).trim();
        break;
      default:
        payload[spec.key] = (value as string).replace(/\r\n/g, "\n").trim();
    }
  }
  return { payload, problems };
}

/** Next reference with this prefix, never reusing a number already taken. */
export function nextRef(prefix: string, taken: string[], digits: number): string {
  let max = 0;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  for (const ref of taken) {
    const match = pattern.exec(ref.trim());
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}-${String(max + 1).padStart(digits, "0")}`;
}

// ---------------------------------------------------------------- Stage 4: INV_Timeline

export const ENTRY_KEY_TIME = "Key time";
export const ENTRY_EVENT = "Event";
export const ENTRY_GAP = "Gap or conflict";
const EXACT = ["Exact", "Approx"] as const;
export const CONFIDENCE = ["C Confirmed", "P Probable", "U Uncertain"] as const;

/** One key time from F7 Part A: the prompt is the row's label. */
export const KEY_TIME_COLUMNS: ColumnSpec[] = [
  col("HappenedAt", "Date and time", "datetime", { needed: true }),
  col("ExactOrApprox", "Exact or approximate", "choice", { choices: EXACT }),
  col("SourceRefs", "Source (evidence or statement reference)", "text"),
  col("Confidence", "Confidence", "choice", { choices: CONFIDENCE }),
  col("WhoInvolved", "Who", "text"),
];

export const TIMELINE_COLUMNS: ColumnSpec[] = [
  col("HappenedAt", "Date and time", "datetime", { needed: true }),
  col("ExactOrApprox", "Exact or approximate", "choice", { choices: EXACT }),
  col("WhatHappened", "What happened (or what the gap is)", "note", { needed: true }),
  col("WhoInvolved", "Who", "text"),
  col("SourceRefs", "Source (evidence or statement reference)", "text"),
  col("Confidence", "Confidence", "choice", { choices: CONFIDENCE }),
  col("Deviation", "Different from the plan or normal? What?", "note"),
];

export const GAP_COLUMNS: ColumnSpec[] = [
  col("WhatHappened", "What happened (or what the gap is)", "note", { needed: true }),
  col("SourceRefs", "Source (evidence or statement reference)", "text"),
  col("WhyItMatters", "Gap: why it matters", "note"),
  col("HowToResolve", "Gap: how to resolve it (who, what)", "note"),
  col("ResolvedAt", "Gap: resolved (date, how)", "text"),
  col("EffectOnAnalysis", "Gap: effect on the analysis", "note", { from: 2 }),
];

// ---------------------------------------------------------------- Stage 4: INV_Analysis (the Analysis tables sheet)

export const A_CHANGE = "Change";
export const A_WORK = "Work step";
export const A_BARRIER = "Barrier";
export const A_HUMAN = "Human factor";
export const A_WHYS = "Five whys";
export const A_INDIVIDUAL = "Individual action";
export const A_HYPOTHESIS = "Hypothesis";
export const A_RISK = "Risk to investigation";

/** Each table's columns and labels, exactly as the Analysis tables sheet gives them. */
export const ANALYSIS_COLUMNS: Record<string, ColumnSpec[]> = {
  [A_WORK]: [
    col("FactorText", "Step", "text", { needed: true }),
    col("AsPlanned", "As planned or permitted (source)", "note"),
    col("AsDone", "As actually done (source)", "note"),
    col("Difference", "Difference", "note"),
    col("Reason", "Why it made sense to the people at the time", "note"),
    col("EvidenceRefs", "Evidence ref", "text"),
    col("CauseRef", "Cause ref", "text"),
  ],
  [A_CHANGE]: [
    col("FactorText", "Factor", "text", { needed: true }),
    col("AsPlanned", "Normal or planned", "note"),
    col("AsDone", "On the day", "note"),
    col("Difference", "Difference", "note"),
    col("EvidenceRefs", "Relevance to the event (evidence ref)", "text"),
  ],
  [A_BARRIER]: [
    col("FactorText", "Barrier (control)", "text", { needed: true }),
    col("BarrierType", "Type", "choice", { choices: ["Physical", "Procedural", "Human", "Organisational"] }),
    col("AsPlanned", "What it should have done", "note"),
    col("Finding", "Status", "choice", { choices: ["Worked", "Failed", "Missing", "Bypassed", "Not applicable"], needed: true }),
    col("Reason", "Why it failed, was missing or bypassed", "note"),
    col("EvidenceRefs", "Evidence ref", "text"),
    col("CauseRef", "Cause ref", "text"),
  ],
  [A_HUMAN]: [
    col("FactorText", "Factor", "text", { needed: true }),
    col("Finding", "Contributed?", "choice", { choices: ["Contributed", "Did not contribute", "Not known"], needed: true }),
    col("AsDone", "What the evidence shows", "note"),
    col("EvidenceRefs", "Evidence ref", "text"),
    col("CauseRef", "Cause ref", "text"),
  ],
  [A_WHYS]: [
    col("WhyStep1", "Why 1: why did the event happen?", "note", { needed: true }),
    col("WhyStep2", "Why 2: why did that happen?", "note"),
    col("WhyStep3", "Why 3: why was that possible?", "note"),
    col("WhyStep4", "Why 4: why was the barrier missing or failing?", "note"),
    col("WhyStep5", "Why 5: why does that gap exist? (root)", "note"),
    col("EvidenceRefs", "Evidence refs", "text"),
    col("CauseRef", "Cause ref", "text"),
  ],
  [A_INDIVIDUAL]: [
    col("FactorText", "Role (not name) and action", "text", { needed: true }),
    col("AsPlanned", "Intended outcome?", "note"),
    col("AsDone", "Knew the risk?", "note"),
    col("Difference", "Would peers have done the same?", "note"),
    col("Finding", "Type", "choice", { choices: ["Human error", "At-risk behaviour", "Reckless behaviour"] }),
    col("Reason", "System factors", "note"),
    col("ActionOwner", "Response and referral (by HSE Lead)", "text"),
  ],
  [A_HYPOTHESIS]: [
    col("FactorText", "Hypothesis", "text", { needed: true }),
    col("Reason", "Why considered", "note"),
    col("EvidenceRefs", "Evidence against (refs)", "text"),
    col("ActionOwner", "Rejected by and date", "text"),
    col("AsDone", "Revisit if (trigger)", "note"),
  ],
  [A_RISK]: [
    col("FactorText", "Risk or issue", "text", { needed: true }),
    col("Difference", "Effect on the investigation", "note"),
    col("Reason", "Action or support needed", "note"),
    col("ActionOwner", "Owner and due date", "text"),
  ],
};

// ---------------------------------------------------------------- Stage 4: INV_Causes

export const CAUSE_LEVELS = ["Immediate", "Underlying", "Root"] as const;

export const CAUSE_COLUMNS: ColumnSpec[] = [
  col("CauseLevel", "Level of cause", "choice", { choices: CAUSE_LEVELS, needed: true }),
  col("CauseStatement", "Cause: [condition or action] happened because [reason], which allowed [consequence]", "note", { needed: true }),
  col("EvidenceRefs", "Evidence references", "text", { needed: true }),
  col("TestedHow", "Tested against the evidence (how, by whom)", "text"),
  col("CauseConfidence", "Confidence", "choice", { choices: ["High", "Medium", "Low"], needed: true }),
  col("ParentCause", "Leads up to cause", "text"),
];

/** Policy: a root cause can't rest only on the person. */
const NOT_A_ROOT = ["human error", "carelessness", "failure to follow the procedure", "failure to follow procedure", "failed to follow the procedure", "failed to follow procedure"];

export function rootCauseProblem(level: string | undefined, statement: string): string | undefined {
  if (level !== "Root") return undefined;
  const words = statement.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!words || NOT_A_ROOT.includes(words)) {
    return 'Why did that happen? A root cause can\'t be only "human error", "carelessness" or "failure to follow the procedure".';
  }
  return undefined;
}

// ---------------------------------------------------------------- Stage 5: INV_Actions

export const ACTION_STATUS = ["Open", "In progress", "Closed"] as const;
export const HIERARCHY = ["Eliminate", "Substitute", "Engineer", "Admin", "PPE"] as const;
export const PRIORITIES = ["High", "Medium", "Low"] as const;
/** Policy: due in 30 days for High, 60 for Medium, 90 for Low. */
export const DUE_DAYS: Record<string, number> = { High: 30, Medium: 60, Low: 90 };

export const ACTION_COLUMNS: ColumnSpec[] = [
  col("CauseRefs", "Linked cause", "text", { needed: true }),
  col("ActionText", "Action (what exactly will be done)", "note", { needed: true }),
  col("InterimOrPermanent", "Interim or permanent", "choice", { choices: ["Interim", "Permanent"], needed: true }),
  col("Hierarchy", "Hierarchy of control", "choice", { choices: HIERARCHY, needed: true }),
  col("ActionPriority", "Priority", "choice", { choices: PRIORITIES, needed: true }),
  col("OwnerName", "Owner", "text", { needed: true }),
  col("OwnerEmail", "Owner email", "text"),
  col("ManagerAgreed", "Owner's manager agreed (name, date)", "text"),
  col("ResourceApproval", "Resource approved by the Technical Director (date)", "text"),
  col("DueDate", "Due date", "date", { needed: true }),
  col("CompletionEvidence", "How completion will be shown", "note", { needed: true }),
  col("ActionStatus", "Status", "choice", { choices: ACTION_STATUS, needed: true }),
  col("ProgressNotes", "Progress notes and date", "note"),
  col("RevisedDue", "Revised due date", "date"),
  col("RevisedReason", "Reason for the new date and who approved it", "text"),
  col("ClosedAt", "Date closed", "date"),
  col("ClosureEvidence", "Evidence of closure (reference)", "text"),
];

/** Stage 8 fills these. CheckDue, EscalatedAt and ReopenedAs are filled by the app. */
export const CHECK_COLUMNS: ColumnSpec[] = [
  col("SuccessMeasure", "Check: what success looks like", "note"),
  col("CheckMethod", "Check: method and sample (sites, jobs, people)", "note"),
  col("CheckedBy", "Check: checked by (not the action owner)", "text"),
  col("CheckedAt", "Check: date", "date"),
  col("WhatWasSeen", "Check: what was checked and seen, and who was spoken to", "note"),
  col("RepeatEvents", "Check: repeat events or near misses since closure", "note"),
  col("CheckResult", "Check: result", "choice", {
    choices: ["Not checked", "Worked", "Partly worked", "Did not work", "Could not be checked"],
  }),
];

export const HIERARCHY_STRENGTH: Record<string, number> = { Eliminate: 5, Substitute: 4, Engineer: 3, Admin: 2, PPE: 1 };

/** Eliminate, substitute and engineer are strong controls; admin and PPE are weak. */
export function strongControl(hierarchy: string | undefined): boolean {
  return (HIERARCHY_STRENGTH[hierarchy ?? ""] ?? 0) >= 3;
}

/** The cause references an action lists: "C-01, C-03" gives both. */
export function causeRefsOf(value: string | undefined): string[] {
  return (value ?? "")
    .split(/[\s,;/]+/)
    .map((v) => v.trim().toUpperCase())
    .filter((v) => /^C-\d+$/.test(v));
}

/** "PS-001, PR-001" from a list of references, in a steady order. */
export function joinRefs(refs: string[]): string {
  return [...new Set(refs.map((r) => r.trim()).filter(Boolean))].join(", ");
}

/** The references in a stored list such as "PS-001, PR-001; S-01". */
export function splitRefs(value: string | undefined): string[] {
  return (value ?? "")
    .split(/[,;]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------- Stage 7: INV_People feedback columns

export const FEEDBACK_COLUMNS: ColumnSpec[] = [
  col("FeedbackNeeded", "Must be told the outcome?", "choice", { choices: YES_NO, needed: true }),
  col("FeedbackAt", "Told the findings and actions, and thanked", "date"),
  col("FeedbackBy", "Told by", "text"),
  col("FeedbackQuestions", "Questions raised and answers", "note"),
  col("WelfareCheck", "Welfare check", "text"),
];

/** A short, steady fingerprint of some text (FNV-1a), to tell whether a report changed. */
export function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
