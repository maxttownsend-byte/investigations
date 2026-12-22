// The app's view of each SharePoint list row. Parsers read the generated
// read models; every value is checked before use and nothing is invented.
import type { INV_IncidentsRead } from "../../generated/models/INV_IncidentsModel";
import type { INV_LibraryRead } from "../../generated/models/INV_LibraryModel";
import type { INV_PlanRead } from "../../generated/models/INV_PlanModel";
import type { INV_ContactsRead } from "../../generated/models/INV_ContactsModel";
import type { INV_DecisionsRead } from "../../generated/models/INV_DecisionsModel";
import type { INV_AnswersRead } from "../../generated/models/INV_AnswersModel";
import type { INV_PeopleRead } from "../../generated/models/INV_PeopleModel";
import type { INV_LeadsRead } from "../../generated/models/INV_LeadsModel";
import type { INV_AnalysisRead } from "../../generated/models/INV_AnalysisModel";
import type { INV_EvidenceRead } from "../../generated/models/INV_EvidenceModel";
import type { INV_CustodyRead } from "../../generated/models/INV_CustodyModel";
import type { INV_StatementsRead } from "../../generated/models/INV_StatementsModel";
import type { INV_TimelineRead } from "../../generated/models/INV_TimelineModel";
import type { INV_CausesRead } from "../../generated/models/INV_CausesModel";
import type { INV_ActionsRead } from "../../generated/models/INV_ActionsModel";
import type { ReportingformRead } from "../../generated/models/ReportingformModel";
import { parseDayValue, parseInstant, type DayKey } from "@/lib/dates";

export function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

export function num(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return undefined;
}

export function choice(value: unknown): string | undefined {
  if (typeof value === "string") return text(value);
  if (typeof value === "object" && value !== null && "Value" in value) {
    return text((value as { Value?: unknown }).Value);
  }
  return undefined;
}

function rowId(value: unknown): number {
  const id = num(value);
  if (id === undefined) throw new Error("A SharePoint row came back without an ID.");
  return id;
}

export interface Incident {
  id: number;
  ref: string;
  registerNo?: number;
  sourceReportId?: number;
  eventAt?: Date;
  reportedAt?: Date;
  reportedBy?: string;
  setting?: string;
  title?: string;
  location?: string;
  projectNo?: string;
  clientName?: string;
  eventType?: string;
  summary?: string;
  taskActivity?: string;
  immediateAction?: string;
  liveSystem?: string;
  level?: number;
  indicators: string[];
  stage?: number;
  status?: string;
  leadName?: string;
  leadEmail?: string;
  leadRole?: string;
  leadAppointedAt?: Date;
  appointedBy?: string;
  interimControls?: string;
  actualOutcome?: string;
  worstCredible?: string;
  likelihood?: number;
  severity?: number;
  riskScore?: number;
  recurrenceReason?: string;
  riddorDecision?: string;
  riddorCategory?: string;
  riddorDecidedBy?: string;
  riddorDecidedAt?: Date;
  riddorDue?: DayKey;
  riddorRef?: string;
  authorityContact?: string;
  instructionIssuedAt?: Date;
  reportDue?: DayKey;
  signedOffAt?: Date;
  closedAt?: Date;
  folderLink?: string;
  execSummary?: string;
  eventNarrative?: string;
  conclusions?: string;
  lessons?: string;
  lessonsIssuedAt?: DayKey;
  reportVersion?: string;
  retentionUntil?: DayKey;
}

export function parseIncident(row: INV_IncidentsRead): Incident {
  const indicators = (text(row.LevelIndicators) ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return {
    id: rowId(row.ID),
    ref: text(row.Title) ?? `Row ${row.ID}`,
    registerNo: num(row.RegisterNo),
    sourceReportId: num(row.SourceReportID),
    eventAt: parseInstant(row.EventDateTime),
    reportedAt: parseInstant(row.ReportedDateTime),
    reportedBy: text(row.ReportedBy),
    setting: choice(row.Setting),
    title: text(row.EventTitle),
    location: text(row.EventLocation),
    projectNo: text(row.ProjectNo),
    clientName: text(row.ClientName),
    eventType: choice(row.EventType),
    summary: text(row.Summary),
    taskActivity: text(row.TaskActivity),
    immediateAction: text(row.ImmediateAction),
    liveSystem: choice(row.LiveSystem),
    level: num(row.EventLevel),
    indicators,
    stage: num(row.Stage),
    status: choice(row.EventStatus),
    leadName: text(row.LeadName),
    leadEmail: text(row.LeadEmail),
    leadRole: text(row.LeadRole),
    leadAppointedAt: parseInstant(row.LeadAppointed),
    appointedBy: text(row.AppointedBy),
    interimControls: text(row.InterimControls),
    actualOutcome: text(row.ActualOutcome),
    worstCredible: text(row.WorstCredible),
    likelihood: num(row.Likelihood),
    severity: num(row.Severity),
    riskScore: num(row.RiskScore),
    recurrenceReason: text(row.RecurrenceReason),
    riddorDecision: choice(row.RiddorDecision),
    riddorCategory: choice(row.RiddorCategory),
    riddorDecidedBy: text(row.RiddorDecidedBy),
    riddorDecidedAt: parseInstant(row.RiddorDecidedAt),
    riddorDue: parseDayValue(row.RiddorDue),
    riddorRef: text(row.RiddorRef),
    authorityContact: choice(row.AuthorityContact),
    instructionIssuedAt: parseInstant(row.InstructionIssuedAt),
    reportDue: parseDayValue(row.ReportDue),
    signedOffAt: parseInstant(row.SignedOffAt),
    closedAt: parseInstant(row.ClosedAt),
    execSummary: text(row.ExecSummary),
    eventNarrative: text(row.EventNarrative),
    conclusions: text(row.Conclusions),
    lessons: text(row.Lessons),
    lessonsIssuedAt: parseDayValue(row.LessonsIssuedAt),
    reportVersion: text(row.ReportVersion),
    retentionUntil: parseDayValue(row.RetentionUntil),
    folderLink: text(row.FolderLink),
  };
}

export interface LibraryRow {
  id: number;
  key: string;
  formNo?: string;
  section?: string;
  sortNo: number;
  kind?: string;
  appliesTo?: string;
  stage?: number;
  /** Exactly as stored: never trimmed, shortened or reworded. */
  prompt: string;
  guidance?: string;
  levels: [boolean, boolean, boolean];
  answer?: string;
  autoRule?: string;
  days: [number | undefined, number | undefined, number | undefined];
  holiday?: DayKey;
  active: boolean;
}

function exact(value: unknown): string | undefined {
  // Wording is kept exactly as stored. Only an empty value counts as missing.
  if (typeof value !== "string") return undefined;
  return value.trim() === "" ? undefined : value;
}

export function parseLibraryRow(row: INV_LibraryRead): LibraryRow {
  return {
    id: rowId(row.ID),
    key: text(row.Title) ?? "",
    formNo: text(row.FormNo),
    section: exact(row.FormSection),
    sortNo: num(row.SortNo) ?? Number.MAX_SAFE_INTEGER,
    kind: choice(row.RowKind),
    appliesTo: choice(row.AppliesTo),
    stage: num(row.Stage),
    prompt: exact(row.PromptText) ?? "",
    guidance: exact(row.GuidanceText),
    levels: [choice(row.Level1) === "Yes", choice(row.Level2) === "Yes", choice(row.Level3) === "Yes"],
    answer: choice(row.Answer),
    autoRule: exact(row.AutoRule),
    days: [num(row.DaysL1), num(row.DaysL2), num(row.DaysL3)],
    holiday: parseDayValue(row.HolidayDate),
    active: choice(row.IsActive) === "Yes",
  };
}

export interface PlanRow {
  id: number;
  title: string;
  kind?: string;
  milestoneNo?: number;
  targetDate?: DayKey;
  revisedDate?: DayKey;
  revisedReason?: string;
  revisedApprovedBy?: string;
  actualDate?: DayKey;
}

export function parsePlanRow(row: INV_PlanRead): PlanRow {
  return {
    id: rowId(row.ID),
    title: text(row.Title) ?? "",
    kind: choice(row.PlanKind),
    milestoneNo: num(row.MilestoneNo),
    targetDate: parseDayValue(row.TargetDate),
    revisedDate: parseDayValue(row.RevisedDate),
    revisedReason: text(row.RevisedReason),
    revisedApprovedBy: text(row.RevisedApprovedBy),
    actualDate: parseDayValue(row.ActualDate),
  };
}

export interface ContactRow {
  id: number;
  title: string;
  type?: string;
  required?: string;
  dueAt?: Date;
  doneAt?: Date;
  doneBy?: string;
  method?: string;
  summary?: string;
  approvedBy?: string;
  ref?: string;
  nextStep?: string;
  informedWho?: string;
  legalAdvice?: string;
  attendees?: string;
  itemsTaken?: string;
  adviceGiven?: string;
  underCaution?: string;
  complianceDate?: DayKey;
  fileLink?: string;
}

export function parseContactRow(row: INV_ContactsRead): ContactRow {
  return {
    id: rowId(row.ID),
    title: text(row.Title) ?? "",
    type: choice(row.ContactType),
    required: choice(row.IsRequired),
    dueAt: parseInstant(row.DueAt),
    doneAt: parseInstant(row.DoneAt),
    doneBy: text(row.DoneBy),
    method: choice(row.ContactMethod),
    summary: text(row.ContactSummary),
    approvedBy: text(row.ApprovedBy),
    ref: text(row.ContactRef),
    nextStep: text(row.NextStep),
    informedWho: text(row.InformedWho),
    legalAdvice: text(row.LegalAdvice),
    attendees: text(row.Attendees),
    itemsTaken: text(row.ItemsTaken),
    adviceGiven: text(row.AdviceGiven),
    underCaution: choice(row.UnderCaution),
    complianceDate: parseDayValue(row.ComplianceDate),
    fileLink: text(row.FileLink),
  };
}

export interface DecisionRow {
  id: number;
  title: string;
  type?: string;
  detail?: string;
  options?: string;
  outcome?: string;
  signerRole?: string;
  signerName?: string;
  signedAt?: Date;
  notifiedTo?: string;
}

export function parseDecisionRow(row: INV_DecisionsRead): DecisionRow {
  return {
    id: rowId(row.ID),
    title: text(row.Title) ?? "",
    type: choice(row.DecisionType),
    detail: text(row.DecisionDetail),
    options: text(row.OptionsConsidered),
    outcome: text(row.DecisionOutcome),
    signerRole: choice(row.SignerRole),
    signerName: text(row.SignerName),
    signedAt: parseInstant(row.SignedAt),
    notifiedTo: text(row.NotifiedTo),
  };
}

export interface AnswerRow {
  id: number;
  key: string;
  formNo?: string;
  parentRef?: string;
  value?: string;
  text?: string;
  evidenceRefs?: string;
  answeredBy?: string;
  answeredAt?: Date;
}

export function parseAnswerRow(row: INV_AnswersRead): AnswerRow {
  return {
    id: rowId(row.ID),
    key: text(row.LibraryKey) ?? text(row.Title) ?? "",
    formNo: text(row.FormNo),
    parentRef: text(row.ParentRef),
    value: text(row.AnswerValue),
    text: text(row.AnswerText),
    evidenceRefs: text(row.EvidenceRefs),
    answeredBy: text(row.AnsweredBy),
    answeredAt: parseInstant(row.AnsweredAt),
  };
}

export interface PersonRow {
  id: number;
  name: string;
  role?: string;
  organisation?: string;
  group?: string;
  contactDetails?: string;
  interviewNeeded?: string;
  interviewPriority?: number;
  mustPreserve?: string;
  instructionSentAt?: Date;
  instructionMethod?: string;
  instructionAckAt?: Date;
  /** Stage 7: must be told the outcome, and when they were told. */
  feedbackNeeded?: string;
  feedbackAt?: DayKey;
  feedbackBy?: string;
  /** The row as SharePoint sent it, for the edit form. */
  raw: Record<string, unknown>;
}

export function parsePersonRow(row: INV_PeopleRead): PersonRow {
  return {
    id: rowId(row.ID),
    name: text(row.Title) ?? "",
    role: text(row.PersonRole),
    organisation: text(row.Organisation),
    group: choice(row.PersonGroup),
    contactDetails: text(row.ContactDetails),
    interviewNeeded: choice(row.InterviewNeeded),
    interviewPriority: num(row.InterviewPriority),
    mustPreserve: choice(row.MustPreserve),
    instructionSentAt: parseInstant(row.InstructionSentAt),
    instructionMethod: choice(row.InstructionMethod),
    instructionAckAt: parseInstant(row.InstructionAckAt),
    feedbackNeeded: choice(row.FeedbackNeeded),
    feedbackAt: parseDayValue(row.FeedbackAt),
    feedbackBy: text(row.FeedbackBy),
    raw: row as unknown as Record<string, unknown>,
  };
}

export interface Lead {
  id: number;
  name: string;
  email?: string;
  role?: string;
  approvedToLevel: number;
  trainingName?: string;
  trainingDate?: DayKey;
  inMatrix: boolean;
  active: boolean;
}

export function parseLead(row: INV_LeadsRead): Lead {
  return {
    id: rowId(row.ID),
    name: text(row.Title) ?? "",
    email: text(row.LeadEmail),
    role: text(row.LeadRole),
    approvedToLevel: num(row.ApprovedToLevel) ?? 0,
    trainingName: text(row.TrainingName),
    trainingDate: parseDayValue(row.TrainingDate),
    inMatrix: choice(row.InMatrix) === "Yes",
    active: choice(row.IsActive) === "Yes",
  };
}

export interface Report {
  id: number;
  title?: string;
  /** The title exactly as typed: the Reporting form's flow names the report's folder with it. */
  rawTitle?: string;
  category?: string;
  severity?: string;
  description?: string;
  submittedBy?: string;
  createdAt?: Date;
  status?: string;
}

export function parseReport(row: ReportingformRead): Report {
  return {
    id: rowId(row.ID),
    title: text(row.Title),
    rawTitle: typeof row.Title === "string" && row.Title.trim() ? row.Title : undefined,
    category: choice(row.Category),
    severity: choice(row.Severity),
    description: text(row.Description),
    submittedBy: text(row.Submittedby),
    createdAt: parseInstant(row.Created),
    status: choice(row.Investigationstatus),
  };
}

export function sameEmail(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** The analysis rows an event already has, as "AnalysisType|FactorText". */
export function parseAnalysisCount(rows: INV_AnalysisRead[]): Set<string> {
  const have = new Set<string>();
  for (const row of rows) {
    const type = choice(row.AnalysisType);
    const factor = typeof row.FactorText === "string" ? row.FactorText : undefined;
    if (type && factor) have.add(`${type}|${factor}`);
  }
  return have;
}

// ---------------------------------------------------------------- Stage 2 and 3 lists

export interface EvidenceRow {
  id: number;
  /** PE-001, PS-001, PT-001 or PR-001. */
  ref: string;
  category?: string;
  kind?: string;
  description?: string;
  status?: string;
  storedWhere?: string;
  foundWhere?: string;
  collectedAt?: Date;
  requestedAt?: Date;
  receivedAt?: Date;
  releasedAt?: DayKey;
  releaseReason?: string;
  releasedBy?: string;
  dateRange?: string;
  confirmedBy?: string;
  raw: Record<string, unknown>;
}

export function parseEvidenceRow(row: INV_EvidenceRead): EvidenceRow {
  return {
    id: rowId(row.ID),
    ref: text(row.Title) ?? "",
    category: choice(row.Category),
    kind: choice(row.ItemKind),
    description: text(row.ItemDescription),
    status: choice(row.EvidenceStatus),
    storedWhere: text(row.StoredWhere),
    foundWhere: text(row.FoundWhere),
    collectedAt: parseInstant(row.CollectedAt),
    requestedAt: parseInstant(row.RequestedAt),
    receivedAt: parseInstant(row.ReceivedAt),
    releasedAt: parseDayValue(row.ReleasedAt),
    releaseReason: text(row.ReleaseReason),
    releasedBy: text(row.ReleasedBy),
    dateRange: text(row.DateRange),
    confirmedBy: text(row.ConfirmedBy),
    raw: row as unknown as Record<string, unknown>,
  };
}

export interface CustodyRow {
  id: number;
  /** The evidence reference the handover is for. */
  ref: string;
  handoverAt?: Date;
  condition?: string;
  from?: string;
  to?: string;
  newLocation?: string;
  sealNo?: string;
  raw: Record<string, unknown>;
}

export function parseCustodyRow(row: INV_CustodyRead): CustodyRow {
  return {
    id: rowId(row.ID),
    ref: text(row.Title) ?? "",
    handoverAt: parseInstant(row.HandoverAt),
    condition: text(row.ConditionAtHandover),
    from: text(row.HandedOverBy),
    to: text(row.ReceivedBy),
    newLocation: text(row.NewLocation),
    sealNo: text(row.SealNo),
    raw: row as unknown as Record<string, unknown>,
  };
}

export interface StatementRow {
  id: number;
  /** S-01, S-02 ... */
  ref: string;
  personId?: number;
  personName?: string;
  interviewAt?: Date;
  status?: string;
  readBack?: string;
  signedStatus?: string;
  declinedReason?: string;
  savedBy?: string;
  savedAt?: Date;
  raw: Record<string, unknown>;
}

export function parseStatementRow(row: INV_StatementsRead): StatementRow {
  return {
    id: rowId(row.ID),
    ref: text(row.Title) ?? "",
    personId: num(row.PersonID),
    personName: text(row.PersonName),
    interviewAt: parseInstant(row.InterviewAt),
    status: choice(row.InterviewStatus),
    readBack: choice(row.ReadBack),
    signedStatus: choice(row.SignedStatus),
    declinedReason: text(row.DeclinedReason),
    savedBy: text(row.Editor?.DisplayName),
    savedAt: parseInstant(row.Modified),
    raw: row as unknown as Record<string, unknown>,
  };
}

// ---------------------------------------------------------------- Stage 4 and 5 lists

/** A row kept whole for its edit form, with the fields the rules need. */
export interface RecordRow {
  id: number;
  /** Its Title: T-001, G-01, C-01, A-01, or a library key for a prompted row. */
  ref: string;
  raw: Record<string, unknown>;
}

export interface TimelineRow extends RecordRow {
  type?: string;
  happenedAt?: Date;
  what?: string;
  sourceRefs?: string;
  resolvedAt?: string;
}

export function parseTimelineRow(row: INV_TimelineRead): TimelineRow {
  return {
    id: rowId(row.ID),
    ref: text(row.Title) ?? "",
    type: choice(row.EntryType),
    happenedAt: parseInstant(row.HappenedAt),
    what: text(row.WhatHappened),
    sourceRefs: text(row.SourceRefs),
    resolvedAt: text(row.ResolvedAt),
    raw: row as unknown as Record<string, unknown>,
  };
}

export interface AnalysisRow extends RecordRow {
  type?: string;
  factor?: string;
  finding?: string;
  reason?: string;
  evidenceRefs?: string;
  causeRef?: string;
}

export function parseAnalysisRow(row: INV_AnalysisRead): AnalysisRow {
  return {
    id: rowId(row.ID),
    ref: text(row.Title) ?? "",
    type: choice(row.AnalysisType),
    factor: text(row.FactorText),
    finding: choice(row.Finding),
    reason: text(row.Reason),
    evidenceRefs: text(row.EvidenceRefs),
    causeRef: text(row.CauseRef),
    raw: row as unknown as Record<string, unknown>,
  };
}

export interface CauseRow extends RecordRow {
  level?: string;
  statement?: string;
  evidenceRefs?: string;
  parent?: string;
}

export function parseCauseRow(row: INV_CausesRead): CauseRow {
  return {
    id: rowId(row.ID),
    ref: text(row.Title) ?? "",
    level: choice(row.CauseLevel),
    statement: text(row.CauseStatement),
    evidenceRefs: text(row.EvidenceRefs),
    parent: text(row.ParentCause),
    raw: row as unknown as Record<string, unknown>,
  };
}

export interface ActionRow extends RecordRow {
  incidentId?: number;
  incidentRef?: string;
  causeRefs?: string;
  text?: string;
  interim?: string;
  hierarchy?: string;
  priority?: string;
  owner?: string;
  due?: DayKey;
  revisedDue?: DayKey;
  status?: string;
  completionEvidence?: string;
  resourceApproval?: string;
  closedAt?: DayKey;
  checkDue?: DayKey;
  checkedBy?: string;
  checkedAt?: DayKey;
  checkResult?: string;
  reopenedAs?: string;
}

export function parseActionRow(row: INV_ActionsRead): ActionRow {
  return {
    id: rowId(row.ID),
    ref: text(row.Title) ?? "",
    incidentId: num(row.IncidentID),
    incidentRef: text(row.IncidentRef),
    causeRefs: text(row.CauseRefs),
    text: text(row.ActionText),
    interim: choice(row.InterimOrPermanent),
    hierarchy: choice(row.Hierarchy),
    priority: choice(row.ActionPriority),
    owner: text(row.OwnerName),
    due: parseDayValue(row.DueDate),
    revisedDue: parseDayValue(row.RevisedDue),
    status: choice(row.ActionStatus),
    completionEvidence: text(row.CompletionEvidence),
    resourceApproval: text(row.ResourceApproval),
    closedAt: parseDayValue(row.ClosedAt),
    checkDue: parseDayValue(row.CheckDue),
    checkedBy: text(row.CheckedBy),
    checkedAt: parseDayValue(row.CheckedAt),
    checkResult: choice(row.CheckResult),
    reopenedAs: text(row.ReopenedAs),
    raw: row as unknown as Record<string, unknown>,
  };
}
