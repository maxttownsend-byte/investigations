// The investigation forms F0 to F15 (policy E16) and how each blank form is
// filled from what is saved for an event. Each form is the company's own
// Word file; the app writes answers into its cells and changes nothing else.
import { formatDateTime, formatDay, londonDayKey, londonTime, parseInstant } from "@/lib/dates";
import { choice, type ActionRow, type AnswerRow, type ContactRow, type DecisionRow, type EvidenceRow, type Incident, type LibraryRow, type PersonRow, type StatementRow, type TimelineRow } from "@/lib/model";
import type { DayKey } from "@/lib/dates";
import {
  deviceOf,
  displayPath,
  eventFolderPath as eventFolderPathOf,
  FILE_SECTIONS,
  fileNameOf,
  isEventFolder,
  KEPT_OUT_OF_FOLDER,
  pathFromUrl,
  sectionFor,
} from "@/lib/event-folder";
import {
  ACTION_CLOSED,
  actionDue,
  actionLate,
  actionsForCause,
  analysisOf,
  answerKind,
  appliesAtLevel,
  authorityContact,
  BARRIER_RULE,
  briefingProgress,
  briefingsOf,
  byRef,
  CHANGE_RULE,
  causesInOrder,
  factorStates,
  isOtherLine,
  answeredNA,
  familyContactApplies,
  folderUrl,
  milestoneLater,
  needsStatement,
  feedbackPeople,
  gapsOf,
  lastCheckDay,
  latestVersion,
  methodsUsed,
  REOPEN_RESULTS,
  reportVersions,
  scopeFromF2,
  signOffState,
  HUMAN_RULE,
  builtTimeline,
  KEY_TIME_RULE,
  keyTimeFor,
  KNOWN_FROM,
  learningRows,
  promptRows,
  rowForPrompt,
  timelineEntries,
  whyText,
  contactRef,
  currentAnswer,
  effectiveDue,
  isAuthorityType,
  stageOneChecks,
  workedCheck,
  LEVELS,
  LIKELIHOODS,
  recipients,
  riskBand,
  SEVERITIES,
  stageOneDecisionTypes,
  workedOutK,
  type EventCtx,
} from "@/lib/rules";
import {
  A_BARRIER,
  A_CHANGE,
  A_HUMAN,
  A_HYPOTHESIS,
  A_INDIVIDUAL,
  A_RISK,
  A_WHYS,
  A_WORK,
  ENTRY_EVENT,
  KIND_DATA,
  KIND_PHOTO,
  KIND_SAMPLE,
  STATUS_RELEASED,
  strongControl,
  TEAM_GROUP,
} from "@/lib/records";
import { EMPTY_BOX, escapeXml, norm, WordForm } from "@/lib/forms/word";
import { textOf, unzip, withText, zip } from "@/lib/forms/zip";
import { TEMPLATES } from "@/lib/forms/templates";

export const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export interface FormDef {
  /** As the policy writes it: F0 to F15. */
  code: string;
  /** As INV_Library writes it: F00 to F15. */
  no: string;
  title: string;
  stage: string;
  /** The blank form, when the app fills it. */
  template?: string;
  /** Why the app can't fill it yet. */
  waiting?: string;
  /** For a form whose stage isn't built yet: where its answers will come from. */
  later?: string;
  /** One form per statement (F5, F6). These hold statement content, so they follow statement access. */
  perStatement?: boolean;
  /** One form per briefing (F14), each filled from that briefing's answers. */
  perBriefing?: boolean;
  /** One form per closed action (F12): each action's effectiveness check has its own sheet. */
  perAction?: boolean;
  fill?: (form: WordForm, ctx: EventCtx, stamp: Date, statement?: StatementRow, briefing?: DecisionRow, action?: ActionRow) => void;
  /** Answers the form takes from elsewhere, keyed by INV_Library key. */
  kept?: (ctx: EventCtx, statement?: StatementRow, briefing?: DecisionRow, action?: ActionRow) => Record<string, string | undefined>;
  /** Ticks the app works out: "Done", "N/A" or "No", keyed by INV_Library key. */
  worked?: (ctx: EventCtx, key: string, statement?: StatementRow) => string | undefined;
  /** Where "Kept in INV_..." answers are read from. */
  sources?: (ctx: EventCtx, statement?: StatementRow) => Sources;
  /** A plain count to show instead of answers, for registers. */
  line?: (ctx: EventCtx) => string;
  /** Which INV_Library rows the form asks: "Event" unless the form is about one contact. */
  appliesTo?: string;
  /** Rows that don't apply to this event: they print N/A, as on paper, and count as answered. */
  notApplicable?: (ctx: EventCtx, row: LibraryRow) => boolean;
}

export type Sources = Partial<Record<"INV_Statements" | "INV_People" | "INV_Contacts", Record<string, unknown>>>;

// ---------------------------------------------------------------- formatting

function initials(name: string | undefined): string {
  return (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function answeredLine(answer: AnswerRow): string {
  return [initials(answer.answeredBy), answer.answeredAt ? formatDay(londonDayKey(answer.answeredAt)) : undefined]
    .filter(Boolean)
    .join(" ");
}

function when(value: unknown): string | undefined {
  const instant = value instanceof Date ? value : parseInstant(value);
  return instant ? formatDateTime(instant) : undefined;
}

function rawText(row: { raw: Record<string, unknown> }, key: string): string | undefined {
  const value = row.raw[key];
  if (typeof value === "string") return value.trim() || undefined;
  if (value && typeof value === "object" && "Value" in value) {
    const v = (value as { Value?: unknown }).Value;
    return typeof v === "string" ? v.trim() || undefined : undefined;
  }
  return undefined;
}

function joined(...parts: (string | undefined)[]): string | undefined {
  const out = parts.filter((p) => p && p.trim()).join(", ");
  return out || undefined;
}

function leadLine(ctx: EventCtx): string | undefined {
  return joined(ctx.incident.leadName, ctx.incident.leadRole);
}

// ---------------------------------------------------------------- what a form asks

/** The INV_Library rows a form asks for this event, at its level. */
export function formRows(ctx: EventCtx, no: string, appliesTo = "Event"): LibraryRow[] {
  return ctx.lib.rows.filter(
    (r) =>
      r.formNo === no &&
      r.active &&
      (r.appliesTo ?? "Event") === appliesTo &&
      // A briefing asks all its questions: at Level 2 the "Add a briefing" button shows them.
      (appliesTo === "Briefing" || appliesAtLevel(r, ctx.level)),
  );
}

/** A row whose entry is the form's own fixed wording, so there is nothing to fill. */
function fixedWording(row: LibraryRow): boolean {
  return /fixed wording/i.test(row.autoRule ?? "");
}

/** A stored value as the form shows it: UK dates, 24-hour times, a choice's text. */
function show(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value instanceof Date) return formatDateTime(value);
  if (typeof value === "object") return "Value" in value ? show((value as { Value?: unknown }).Value) : undefined;
  if (typeof value !== "string") return undefined;
  const t = value.trim();
  if (!t) return undefined;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t)) {
    const instant = parseInstant(t);
    return instant ? formatDateTime(instant) : t;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return formatDay(t as DayKey);
  return t;
}

/** The columns a row's "Kept in INV_List.A, B" rule names, when it names a list the form reads. */
function keptColumns(row: LibraryRow): { list: keyof Sources; columns: string[] } | undefined {
  const m = /^Kept in (INV_Statements|INV_People|INV_Contacts)\.(.+)$/.exec(row.autoRule ?? "");
  if (!m) return undefined;
  const columns = m[2]
    .split(/,|\band\b/)
    .map((c) => c.trim())
    .filter((c) => /^[A-Za-z][A-Za-z0-9]*$/.test(c));
  return { list: m[1] as keyof Sources, columns };
}

function readKept(row: LibraryRow, sources: Sources | undefined): string | undefined {
  const kept = keptColumns(row);
  const source = kept && sources?.[kept.list];
  if (!kept || !source) return undefined;
  const parts = kept.columns.map((c) => show(source[c])).filter((p): p is string => !!p);
  return parts.length ? Array.from(new Set(parts)).join(", ") : undefined;
}

/** The entry for one library row: a typed answer, a tick or a value kept elsewhere. */
function entryFor(ctx: EventCtx, def: FormDef, row: LibraryRow, statement?: StatementRow, briefing?: DecisionRow, action?: ActionRow): string | undefined {
  if (def.notApplicable?.(ctx, row)) return "N/A";
  const kept = def.kept?.(ctx, statement, briefing, action) ?? {};
  if (row.key in kept) return kept[row.key];
  const worked = def.worked?.(ctx, row.key, statement);
  if (worked !== undefined) return worked;
  const fromList = readKept(row, def.sources?.(ctx, statement));
  if (fromList !== undefined || keptColumns(row)) return fromList;
  const answer = currentAnswer(ctx, row.key, statement?.ref ?? briefing?.title);
  const kind = answerKind(row);
  if (kind === "text") return answer?.text;
  if (kind === "choice") return answer?.value;
  return undefined;
}

export interface Completeness {
  filled: number;
  total: number;
  /** The prompts still blank, in form order, exactly as INV_Library holds them. */
  blank: string[];
  /** A count to show instead, for registers. */
  line?: string;
}

interface Scope {
  statement?: StatementRow;
  briefing?: DecisionRow;
  action?: ActionRow;
}

/** What one Word file is about: the event, one statement, one briefing or one closed action. */
function scopesOf(def: FormDef, ctx: EventCtx): Scope[] {
  if (def.perStatement) return statementsOf(ctx).map((statement) => ({ statement }));
  if (def.perBriefing) return briefingsOf(ctx).map((briefing) => ({ briefing }));
  if (def.perAction) return closedActionsOf(ctx).map((action) => ({ action }));
  return [{}];
}

/** The actions an effectiveness check (F12) is made for: every closed one, in reference order. */
export function closedActionsOf(ctx: Pick<EventCtx, "actions">): ActionRow[] {
  return ctx.actions.filter((a) => a.status === ACTION_CLOSED).sort(byRef);
}

/** How many Word files a form makes for this event. */
export function scopeCount(def: FormDef, ctx: EventCtx): number {
  return def.perStatement || def.perBriefing || def.perAction ? scopesOf(def, ctx).length : 1;
}

/** What each of a form's files is about, for "one file for each ...". */
export function scopeNoun(def: FormDef, count: number): string | undefined {
  if (def.perStatement) return count === 1 ? "statement" : "statements";
  if (def.perBriefing) return count === 1 ? "briefing" : "briefings";
  if (def.perAction) return count === 1 ? "closed action" : "closed actions";
  return undefined;
}

/** The statements a per-statement form is made for, in reference order. */
export function statementsOf(ctx: EventCtx): StatementRow[] {
  return [...(ctx.statements ?? [])].sort(byRef);
}

/** How much of a form the saved answers fill, counting only what the level asks. */
export function completeness(def: FormDef, ctx: EventCtx): Completeness {
  const rows = formRows(ctx, def.no, def.appliesTo).filter(
    (r) => !fixedWording(r) && (answerKind(r) !== "worked" || def.worked !== undefined),
  );
  const scopes = scopesOf(def, ctx);
  const blank: string[] = [];
  let total = 0;
  for (const { statement, briefing, action } of scopes) {
    for (const row of rows) {
      total += 1;
      const label = statement?.ref ?? briefing?.title ?? action?.ref;
      if (!entryFor(ctx, def, row, statement, briefing, action)) blank.push(label ? `${label}: ${row.prompt}` : row.prompt);
    }
  }
  return { filled: total - blank.length, total, blank, line: def.line?.(ctx) };
}

// ---------------------------------------------------------------- shared filling

function fillHeader(form: WordForm, ctx: EventCtx, started: Date | undefined, stamp: Date): void {
  const t = form.find("Incident register ref");
  if (t < 0) return;
  form.setText(t, 0, 1, ctx.incident.ref);
  form.setText(t, 0, 3, String(ctx.level));
  form.setText(t, 1, 1, leadLine(ctx));
  form.setText(t, 1, 3, started ? formatDay(londonDayKey(started)) : undefined);
  form.setText(t, 2, 3, `Exported ${formatDateTime(stamp)}`);
}

/** "Item | Guidance | Entry" tables: the entry goes beside the item whose words match the question. */
function fillItems(
  form: WordForm,
  ctx: EventCtx,
  def: FormDef,
  statement?: StatementRow,
  tables?: number[],
  briefing?: DecisionRow,
  action?: ActionRow,
): void {
  const byPrompt = new Map<string, LibraryRow>();
  for (const row of formRows(ctx, def.no, def.appliesTo)) byPrompt.set(norm(row.prompt), row);
  for (const t of tables ?? form.findAll("Item", "Guidance", "Entry")) {
    // A column kept for an earlier box on the same form isn't repeated under the next one.
    const used = new Set<string>();
    form.texts(t).forEach((cells, r) => {
      const row = r > 0 ? byPrompt.get(cells[0] ?? "") : undefined;
      if (!row || answerKind(row) === "choice") return;
      const kept = keptColumns(row);
      if (kept && kept.columns.length > 0 && kept.columns.every((c) => used.has(c))) return;
      kept?.columns.forEach((c) => used.add(c));
      form.setText(t, r, cells.length - 1, entryFor(ctx, def, row, statement, briefing, action));
    });
  }
}

const CHECK_REF = /^(?:[A-Z]{1,2}\d{1,2}|\d{1,2}\.\d{1,2})$/;

/** "Ref | Check | Levels | Done | N/A" tables: tick Done or N/A, with initials and date. */
function fillChecks(form: WordForm, ctx: EventCtx, def: FormDef, statement?: StatementRow): void {
  for (const t of form.findAll("Ref", "Check", "Levels", "Done", "N/A")) {
    form.texts(t).forEach((cells, r) => {
      const ref = cells[0] ?? "";
      if (r === 0 || !CHECK_REF.test(ref)) return;
      const key = `${def.no}-${ref}`;
      const row = ctx.lib.byKey.get(key);
      if (!row || !appliesAtLevel(row, ctx.level)) return;
      const worked = def.worked?.(ctx, key, statement);
      if (worked !== undefined) {
        if (worked === "Done" || worked === "Yes") form.tick(t, r, 3);
        else if (worked === "N/A") form.tick(t, r, 4);
        else form.setText(t, r, 3, worked);
        return;
      }
      if (row.answer === "Worked out by the app") return;
      const answer = currentAnswer(ctx, key, statement?.ref);
      if (!answer?.value) return;
      // Yes/No questions are written in the Done column, as the forms are filled on paper.
      if (row.answer === "Yes/No") form.setText(t, r, 3, answer.value);
      else form.tick(t, r, answer.value === "N/A" ? 4 : 3);
      form.setText(t, r, 5, answeredLine(answer));
    });
  }
}

function earliest(...dates: (Date | undefined)[]): Date | undefined {
  return dates.filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
}

function firstAnswerAt(ctx: EventCtx, no: string): Date | undefined {
  return earliest(...ctx.answers.filter((a) => a.key.startsWith(`${no}-`)).map((a) => a.answeredAt));
}

// ---------------------------------------------------------------- F2

const BOUNDARY_GROUPS = ["Outside party", "Client", "Subcontractor"];

function byId<T extends { id: number }>(a: T, b: T): number {
  return a.id - b.id;
}

function f02Kept(ctx: EventCtx): Record<string, string | undefined> {
  const decisions = ctx.decisions
    .filter((d) => stageOneDecisionTypes().includes(d.type ?? ""))
    .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0));
  const milestones = ctx.plan
    .filter((p) => p.kind === "Milestone")
    .sort((a, b) => (a.milestoneNo ?? 0) - (b.milestoneNo ?? 0));
  return {
    "F02-Q13": decisions.length
      ? decisions
          .map((d) =>
            [
              `${d.type}${d.outcome ? `: ${d.outcome}` : ""}.`,
              d.detail,
              joined(d.signerName, d.signerRole, d.signedAt ? formatDateTime(d.signedAt) : undefined),
            ]
              .filter(Boolean)
              .join(" "),
          )
          .join("\n")
      : undefined,
    "F02-Q20": milestones.length
      ? milestones
          .map((m) => {
            const due = effectiveDue(m);
            return `${m.title}: ${m.actualDate ? `done ${formatDay(m.actualDate)}` : due ? `due ${formatDay(due)}` : "dated later"}`;
          })
          .join("\n")
      : undefined,
  };
}

function independence(p: PersonRow): string | undefined {
  const answer = rawText(p, "Independent");
  if (!answer) return undefined;
  const by = rawText(p, "IndependentBy");
  return by ? `${answer} (confirmed by ${by})` : answer;
}

function fillF02(form: WordForm, ctx: EventCtx, stamp: Date): void {
  fillHeader(form, ctx, firstAnswerAt(ctx, "F02") ?? ctx.incident.leadAppointedAt, stamp);
  fillItems(form, ctx, F02);
  fillChecks(form, ctx, F02);
  const outside = ctx.people.filter((p) => BOUNDARY_GROUPS.includes(p.group ?? "")).sort(byId);
  form.fillList(
    form.find("Organisation / party", "Role in the event"),
    outside.map((p) => [
      p.organisation ?? p.name,
      joined(p.role, p.group),
      joined(p.name, p.contactDetails),
      rawText(p, "AccessArrangement"),
    ]),
  );
  form.fillList(
    form.find("Risk / constraint", "Effect on the investigation"),
    analysisOf(ctx, A_RISK).map((r) => [r.factor, rawText(r, "Difference"), r.reason, rawText(r, "ActionOwner")]),
  );
  const team = ctx.people.filter((p) => p.group === TEAM_GROUP).sort(byId);
  form.fillList(
    form.find("Name", "Role in team"),
    team.map((p) => [
      p.name,
      p.role,
      p.organisation,
      rawText(p, "Responsibilities"),
      independence(p),
      ctx.level >= 2 ? rawText(p, "TimeAvailable") : undefined,
    ]),
  );
}

// ---------------------------------------------------------------- F3

function f03Kept(ctx: EventCtx): Record<string, string | undefined> {
  const inc = ctx.incident;
  return {
    "F03-Q1": `${inc.ref}${inc.summary ? `: ${inc.summary}` : ""}`,
    "F03-Q2": leadLine(ctx),
    "F03-Q3": inc.instructionIssuedAt ? formatDateTime(inc.instructionIssuedAt) : undefined,
  };
}

function fillF03(form: WordForm, ctx: EventCtx, stamp: Date): void {
  fillHeader(form, ctx, ctx.incident.instructionIssuedAt ?? firstAnswerAt(ctx, "F03") ?? ctx.incident.leadAppointedAt, stamp);
  fillItems(form, ctx, F03);
  fillChecks(form, ctx, F03);
  form.fillList(
    form.find("No.", "Recipient (name, role)"),
    recipients(ctx)
      .sort(byId)
      .map((p, i) => [
        String(i + 1),
        joined(p.name, p.role),
        p.organisation,
        p.instructionMethod,
        when(p.instructionSentAt),
        when(p.instructionAckAt),
      ]),
  );
  const requests = ctx.evidence.filter((e) => e.kind === KIND_DATA).sort(byId);
  form.fillList(
    form.find("Ref", "Holder of the data"),
    requests.map((e: EvidenceRow) => [
      e.ref,
      e.foundWhere,
      e.description,
      e.dateRange,
      when(e.requestedAt),
      e.confirmedBy,
      when(e.receivedAt),
    ]),
  );
  const released = ctx.evidence.filter((e) => e.status === STATUS_RELEASED).sort(byId);
  form.fillList(
    form.find("Evidence ref", "Item", "Reason for release"),
    released.map((e) => [
      e.ref,
      e.description,
      e.releaseReason,
      undefined,
      e.releasedBy,
      e.releasedAt ? formatDay(e.releasedAt) : undefined,
    ]),
  );
}

// ---------------------------------------------------------------- F1

/** Likelihood of recurrence and the risk score, as F1 and F10 both print them. */
function likelihoodText(inc: Incident): string | undefined {
  const l = inc.likelihood;
  const sev = inc.severity;
  return l && l >= 1 && l <= 5
    ? [
        `${LIKELIHOODS[l - 1]} (${l} of 5).${inc.recurrenceReason ? ` ${inc.recurrenceReason}` : ""}`,
        sev && sev >= 1 && sev <= 5
          ? `Risk score ${l * sev}, ${riskBand(l * sev)}: likelihood ${l} by severity ${sev} (${SEVERITIES[sev - 1]}).`
          : undefined,
      ]
        .filter(Boolean)
        .join("\n")
    : inc.recurrenceReason;
}

function f01Kept(ctx: EventCtx): Record<string, string | undefined> {
  const inc = ctx.incident;
  const likelihood = likelihoodText(inc);
  return {
    "F01-Q1": inc.ref,
    "F01-Q2": when(inc.eventAt),
    "F01-Q3": joined(inc.location, inc.projectNo, inc.clientName),
    "F01-Q4": inc.eventType,
    "F01-Q5": joined(when(inc.reportedAt), inc.reportedBy),
    "F01-Q6": inc.summary,
    "F01-Q13": inc.actualOutcome,
    "F01-Q14": inc.worstCredible,
    "F01-Q15": likelihood,
    "F01-Q16": leadLine(ctx),
    "F01-Q17": when(inc.leadAppointedAt),
    "F01-Q18": inc.appointedBy,
    // 8 Timetable: each milestone's target date, or when it falls due if that depends on a later step.
    ...Object.fromEntries(
      ctx.plan
        .filter((p) => p.kind === "Milestone" && p.milestoneNo !== undefined)
        .map((p) => {
          const libRow = ctx.lib.byKey.get(`M${p.milestoneNo}`);
          const due = effectiveDue(p);
          return [`M${p.milestoneNo}`, due ? formatDay(due) : libRow ? milestoneLater(libRow) : undefined];
        }),
    ),
  };
}

function dateAndTime(at: Date | undefined): [string | undefined, string | undefined] {
  if (!at) return [undefined, undefined];
  const [day, time] = [formatDay(londonDayKey(at)), formatDateTime(at).split(" ").pop()];
  return [day, time];
}

/**
 * The F1 on the Quality site was filled in for event 9, so every answer box is
 * cleared before an event's answers go in: none of event 9's entries can carry over.
 */
function clearF01(form: WordForm): void {
  const clear = (t: number, cols: number[] | "all", fromRow = 1) => {
    if (t < 0) return;
    form.texts(t).forEach((cells, r) => {
      if (r < fromRow) return;
      (cols === "all" ? cells.map((_, i) => i) : cols).forEach((c) => form.put(t, r, c, ""));
    });
  };
  const head = form.find("Incident register ref");
  if (head >= 0) {
    [[0, 1], [0, 3], [1, 1], [1, 3], [2, 3]].forEach(([r, c]) => form.put(head, r, c, ""));
  }
  for (const t of form.findAll("Item", "Guidance", "Entry")) clear(t, [2]);
  for (const t of form.findAll("Ref", "Check", "Levels", "Done", "N/A")) {
    form.texts(t).forEach((cells, r) => {
      if (r === 0 || !CHECK_REF.test(cells[0] ?? "")) return;
      form.put(t, r, 3, EMPTY_BOX);
      form.put(t, r, 4, EMPTY_BOX);
      form.put(t, r, 5, "");
      form.put(t, r, 6, "");
    });
  }
  const levels = form.find("Level", "Indicators (tick any that apply)", "Tick");
  if (levels >= 0) form.texts(levels).forEach((_, r) => r > 0 && form.put(levels, r, 2, EMPTY_BOX));
  clear(form.find("Date / time", "Level set"), "all");
  clear(form.find("Interim controls in place (what, who, when)"), "all");
  clear(form.find("Decision / notification", "Decided by"), "all");
  clear(form.find("Milestone", "L1", "L2", "L3", "Target date"), [4, 5, 6]);
  clear(form.find("File section", "Contents", "Set up", "Location"), [2, 3]);
  clear(form.find("Role", "Name", "Signature", "Date", "Time"), [1, 2, 3, 4]);
}

function fillF01(form: WordForm, ctx: EventCtx, stamp: Date): void {
  const inc = ctx.incident;
  clearF01(form);
  fillHeader(form, ctx, inc.leadAppointedAt, stamp);
  fillItems(form, ctx, F01);
  fillChecks(form, ctx, F01);

  // 2 Classification: tick each level that has an indicator chosen.
  const levels = form.find("Level", "Indicators (tick any that apply)", "Tick");
  if (levels >= 0) {
    form.texts(levels).forEach((cells, r) => {
      const def = LEVELS.find((d) => (cells[0] ?? "").startsWith(`${d.level} `));
      if (r > 0 && def && def.indicators.some((i) => inc.indicators.includes(i))) form.tick(levels, r, 2);
    });
  }

  // Competence K1 to K3 are worked out from INV_Leads.
  const worked = workedOutK(ctx);
  for (const t of form.findAll("Ref", "Check", "Levels", "Done", "N/A")) {
    form.texts(t).forEach((cells, r) => {
      const result = worked[`F01-${cells[0]}` as keyof typeof worked];
      if (!result) return;
      form.setText(t, r, 3, result.value ? "Yes" : "No");
      form.setText(t, r, 6, result.why);
    });
  }

  // 3 Level decision and change log, from INV_Decisions.
  const levelSets = ctx.decisions
    .filter((d) => d.type === "Level set")
    .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0) || a.id - b.id);
  form.fillList(
    form.find("Date / time", "Level set"),
    levelSets.map((d) => [
      when(d.signedAt),
      /Level\s*(\d)/i.exec(d.outcome ?? "")?.[1] ?? /Level\s*(\d)/i.exec(d.detail ?? "")?.[1],
      d.detail,
      joined(d.signerName, d.signerRole),
      d.notifiedTo,
    ]),
  );

  // 6 The interim controls box.
  form.fillList(form.find("Interim controls in place (what, who, when)"), inc.interimControls ? [[inc.interimControls]] : []);

  // 7 Statutory decisions and notifications: RIDDOR first, then each notification row.
  const statutory: (string | undefined)[][] = [];
  if (inc.riddorDecision && inc.riddorDecision !== "Not decided") {
    statutory.push([
      inc.riddorDecision === "Reportable" && inc.riddorCategory ? `RIDDOR: ${inc.riddorCategory}` : "RIDDOR",
      inc.riddorDecidedBy,
      when(inc.riddorDecidedAt),
      joined(inc.riddorDecision, inc.riddorRef ? `HSE ref ${inc.riddorRef}` : undefined),
      inc.riddorDecision === "Reportable" && inc.riddorDue ? `Report due ${formatDay(inc.riddorDue)}` : undefined,
    ]);
  }
  for (const c of ctx.contacts.filter((x) => !isAuthorityType(x.type)).sort(byId)) {
    statutory.push([
      c.title && c.title !== c.type ? `${c.type}: ${c.title}` : c.type,
      c.doneBy,
      when(c.doneAt),
      joined(
        c.required === "No" ? "Not required" : c.required === "Not yet known" ? "Required: not yet known" : undefined,
        c.ref ? `Ref ${c.ref}` : undefined,
        c.summary,
      ),
      joined(c.nextStep, !c.doneAt && c.dueAt ? `Due ${formatDateTime(c.dueAt)}` : undefined),
    ]);
  }
  form.fillList(form.find("Decision / notification", "Decided by"), statutory);

  // 8 Timetable: the target, and any agreed new date, for each milestone.
  const timetable = form.find("Milestone", "L1", "L2", "L3", "Target date");
  if (timetable >= 0) {
    form.texts(timetable).forEach((cells, r) => {
      if (r === 0) return;
      const label = cells[0] ?? "";
      const no = /^(\d)\s/.exec(label)?.[1];
      const plan = ctx.plan.find(
        (p) => p.kind === "Milestone" && (no ? p.milestoneNo === Number(no) : label.startsWith("Effectiveness") && p.milestoneNo === 8),
      );
      if (!plan) return;
      form.setText(timetable, r, 4, plan.targetDate ? formatDay(plan.targetDate) : undefined);
      form.setText(
        timetable,
        r,
        5,
        plan.revisedDate ? `${formatDay(plan.revisedDate)}${plan.revisedReason ? `. ${plan.revisedReason}` : ""}` : undefined,
      );
      form.setText(timetable, r, 6, plan.revisedApprovedBy);
    });
  }

  // 9 Investigation file index: the app makes every section when it makes the event's folder.
  // Each section is the folder of that name in the event's folder; signed statements are kept
  // in the restricted statements library instead.
  const index = form.find("File section", "Contents", "Set up", "Location");
  if (index >= 0 && isEventFolder(inc.folderLink, inc.ref)) {
    form.texts(index).forEach((cells, r) => {
      const section = r > 0 ? FILE_SECTIONS.find((x) => (cells[0] ?? "").startsWith(`${x.no} `)) : undefined;
      if (!section) return;
      form.setText(index, r, 2, "Yes");
      form.setText(index, r, 3, KEPT_OUT_OF_FOLDER.some((code) => section.forms.includes(code)) ? "INV_StatementFiles (restricted)" : eventFolderPlace(inc.ref));
    });
  }

  // 10 Approval: who confirmed the level and when the lead accepted, from INV_Decisions.
  const approval = form.find("Role", "Name", "Signature", "Date", "Time");
  if (approval >= 0) {
    const accepted = ctx.decisions
      .filter((d) => d.type === "Lead accepted" && (!inc.leadAppointedAt || !d.signedAt || d.signedAt >= inc.leadAppointedAt))
      .sort((a, b) => (b.signedAt?.getTime() ?? 0) - (a.signedAt?.getTime() ?? 0))[0];
    form.texts(approval).forEach((cells, r) => {
      const d = (cells[0] ?? "").startsWith("HSE Lead") ? levelSets[0] : (cells[0] ?? "").startsWith("Lead investigator") ? accepted : undefined;
      if (r === 0 || !d) return;
      const [day, time] = dateAndTime(d.signedAt);
      form.setText(approval, r, 1, joined(d.signerName, d.signerRole));
      form.setText(approval, r, 3, day);
      form.setText(approval, r, 4, time);
    });
  }
}

const F01: FormDef = {
  code: "F1",
  no: "F01",
  title: "Investigation File Opening and Level Confirmation",
  stage: "1",
  template: TEMPLATES.F01,
  fill: fillF01,
  kept: f01Kept,
};

// ---------------------------------------------------------------- F4

function yesNo(value: string | undefined): string | undefined {
  return value === "Yes" ? "Y" : value === "No" ? "N" : value;
}

/** Where the event's folder is, short enough for a narrow column: "Investigations > INC-014". */
function eventFolderPlace(ref: string): string {
  return displayPath(eventFolderPathOf(ref)).replace(/^Reporting Form Library > /, "");
}

/** F4 "Filename / location saved": the file's name, then where it is, as words rather than a web address. */
function savedAs(e: EvidenceRow): string | undefined {
  const link = rawText(e, "FileLink");
  const path = pathFromUrl(link);
  if (!path) return link ?? e.storedWhere;
  const name = fileNameOf(path);
  const folder = displayPath(path.split("/").slice(0, -1).join("/"));
  return joined(name, e.storedWhere ?? folder);
}

function fillF04(form: WordForm, ctx: EventCtx, stamp: Date): void {
  fillHeader(form, ctx, earliest(...ctx.evidence.map((e) => e.collectedAt)) ?? ctx.incident.leadAppointedAt, stamp);
  const evidence = [...ctx.evidence].sort(byId);
  form.fillList(
    form.find("Ref", "Category (PE/PS/PT/PR)"),
    evidence.map((e) => [
      e.ref,
      e.category,
      joined(e.kind, e.description),
      e.foundWhere,
      rawText(e, "CollectedBy"),
      when(e.collectedAt),
      rawText(e, "OriginalOrCopy"),
      e.storedWhere,
      rawText(e, "RelevantTo"),
      e.status,
    ]),
  );
  const description = new Map(ctx.evidence.map((e) => [e.ref, e.description]));
  form.fillList(
    form.find("Evidence ref", "Description", "Condition at handover"),
    [...ctx.custody]
      .sort((a, b) => (a.handoverAt?.getTime() ?? 0) - (b.handoverAt?.getTime() ?? 0) || a.id - b.id)
      .map((c) => [c.ref, description.get(c.ref), c.condition, c.from, c.to, when(c.handoverAt), c.newLocation, c.sealNo]),
  );
  form.fillList(
    form.find("Photo / video no.", "Date and time"),
    evidence
      .filter((e) => e.kind === KIND_PHOTO)
      .map((e) => [
        e.ref,
        when(e.collectedAt),
        e.description,
        rawText(e, "DirectionFacing"),
        yesNo(rawText(e, "ScaleUsed")),
        joined(rawText(e, "CollectedBy"), deviceOf(rawText(e, "EvidenceNotes"))),
        savedAs(e),
        e.ref,
      ]),
  );
  // The documents list is printed on the form: each line the app chased goes beside its name.
  const docs = form.find("Document / data", "Source (who holds it)");
  if (docs >= 0) {
    form.texts(docs).forEach((cells, r) => {
      const e = r > 0 ? evidence.find((x) => norm(x.description ?? "") === cells[0]) : undefined;
      if (!e) return;
      form.setText(docs, r, 1, e.foundWhere);
      form.setText(docs, r, 2, e.requestedAt ? formatDay(londonDayKey(e.requestedAt)) : undefined);
      form.setText(docs, r, 3, e.receivedAt ? formatDay(londonDayKey(e.receivedAt)) : undefined);
      form.setText(docs, r, 4, e.ref);
      form.setText(docs, r, 5, rawText(e, "EvidenceNotes"));
    });
  }
  form.fillList(
    form.find("Evidence ref", "Test or examination wanted"),
    evidence
      .filter((e) => e.kind === KIND_SAMPLE && (rawText(e, "TestWanted") || rawText(e, "TestBy")))
      .map((e) => [e.ref, rawText(e, "TestWanted"), undefined, rawText(e, "TestBy"), undefined, rawText(e, "TestReportRef"), undefined]),
  );
}

// ---------------------------------------------------------------- F5 and F6 (one per statement)

const TOPIC_COLUMNS = [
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
];
const TOLD_COLUMNS = ["ToldPurpose", "ToldUse", "ToldDisclosure", "ToldCompanion", "FitAndWilling"];

function personOf(ctx: EventCtx, statement: StatementRow | undefined): PersonRow | undefined {
  return statement ? ctx.people.find((p) => p.id === statement.personId) : undefined;
}

function statementSources(ctx: EventCtx, statement?: StatementRow): Sources {
  if (!statement) return {};
  const parsed: Record<string, unknown> = {
    Title: statement.ref,
    PersonName: statement.personName,
    InterviewAt: statement.interviewAt,
    InterviewStatus: statement.status,
    ReadBack: statement.readBack,
    SignedStatus: statement.signedStatus,
    DeclinedReason: statement.declinedReason,
  };
  const known = Object.fromEntries(Object.entries(parsed).filter(([, v]) => v !== undefined && v !== ""));
  return { INV_Statements: { ...statement.raw, ...known }, INV_People: personOf(ctx, statement)?.raw };
}

/** F5 Q1 to Q10 are done once the statement records that topic; F6 E1 to E5 repeat the statement's Yes/No. */
function statementWorked(_ctx: EventCtx, key: string, statement?: StatementRow): string | undefined {
  if (!statement) return undefined;
  const topic = /^F05-Q(\d{1,2})$/.exec(key);
  if (topic) return rawText(statement, TOPIC_COLUMNS[Number(topic[1]) - 1] ?? "") ? "Done" : undefined;
  const told = /^F06-E(\d)$/.exec(key);
  if (told) return rawText(statement, TOLD_COLUMNS[Number(told[1]) - 1] ?? "");
  return undefined;
}

function fillF05(form: WordForm, ctx: EventCtx, stamp: Date, statement?: StatementRow): void {
  fillHeader(form, ctx, firstAnswerAt(ctx, "F05") ?? statement?.savedAt ?? ctx.incident.leadAppointedAt, stamp);
  form.fillList(
    form.find("No.", "Name and role"),
    statementsOf(ctx).map((st) => {
      const p = personOf(ctx, st);
      return [
        st.ref,
        st.personName ?? joined(p?.name, p?.role),
        p?.group,
        p?.interviewPriority !== undefined ? String(p.interviewPriority) : undefined,
        rawText(st, "ArrangedThrough"),
        joined(when(st.interviewAt), rawText(st, "InterviewPlace")),
        joined(rawText(st, "Interviewer"), rawText(st, "NoteTaker")),
        st.status,
      ];
    }),
  );
  fillItems(form, ctx, F05, statement);
  fillChecks(form, ctx, F05, statement);
  const box = (label: string, column: string) => {
    const t = form.find(label);
    const text = statement ? rawText(statement, column) : undefined;
    if (t >= 0 && text) form.fillList(t, [[text]]);
  };
  box("Specific questions for this person (open and neutral; no leading questions)", "SpecificQuestions");
  box("Issues to handle with care (sensitivities, conflicts, possible conduct concerns to pass to HSE Lead)", "HandleWithCare");
}

function fillF06(form: WordForm, ctx: EventCtx, stamp: Date, statement?: StatementRow): void {
  fillHeader(form, ctx, statement?.interviewAt ?? ctx.incident.leadAppointedAt, stamp);
  fillItems(form, ctx, F06, statement);
  fillChecks(form, ctx, F06, statement);
  if (!statement) return;
  // The free account goes on the form's lined box, in the person's own words.
  const lined = form.findAll("");
  const account = rawText(statement, "FreeAccount");
  if (lined.length > 0 && account) form.setText(lined[0], 0, 0, account);
  const signatures = form.find("Role", "Name", "Signature", "Date", "Time");
  if (signatures >= 0) {
    form.texts(signatures).forEach((cells, r) => {
      if (cells[0] === "Person giving the statement") form.setText(signatures, r, 1, statement.personName);
      if (cells[0] === "Taken by") form.setText(signatures, r, 1, rawText(statement, "Interviewer"));
    });
  }
  const declined = form.find("Reason and witness");
  if (declined >= 0 && statement.declinedReason) form.fillList(declined, [[statement.declinedReason]]);
  const observations = form.find("Demeanour, welfare, language or other observations, follow-up needed, safety issues raised");
  const noted = joined(rawText(statement, "IssuesArising"), rawText(statement, "FollowUp"));
  if (observations >= 0 && noted) form.fillList(observations, [[noted]]);
}

// ---------------------------------------------------------------- F13

function contactSource(c: ContactRow | undefined): Record<string, unknown> | undefined {
  if (!c) return undefined;
  return {
    Title: c.title,
    DoneAt: c.doneAt,
    ContactMethod: c.method,
    ContactSummary: c.summary,
    DoneBy: c.doneBy,
    InformedWho: c.informedWho,
    LegalAdvice: c.legalAdvice,
    Attendees: c.attendees,
    ItemsTaken: c.itemsTaken,
    AdviceGiven: c.adviceGiven,
  };
}

function ofType(ctx: EventCtx, type: string): ContactRow[] {
  return ctx.contacts.filter((c) => c.type === type).sort(byId);
}

function fillF13(form: WordForm, ctx: EventCtx, stamp: Date): void {
  const first = authorityContact(ctx);
  fillHeader(form, ctx, first?.doneAt ?? ctx.incident.leadAppointedAt, stamp);
  const items = form.findAll("Item", "Guidance", "Entry");
  // Part A is the first contact; Part C the first visit record.
  const withSource = (c: ContactRow | undefined): FormDef => ({ ...F13, sources: () => ({ INV_Contacts: contactSource(c) }) });
  if (items[0] !== undefined) fillItems(form, ctx, withSource(first), undefined, [items[0]]);
  if (items[1] !== undefined) fillItems(form, ctx, withSource(ofType(ctx, "Authority visit")[0]), undefined, items.slice(1));
  if (first) {
    for (const t of form.findAll("Ref", "Check", "Levels", "Done", "N/A")) {
      form.texts(t).forEach((cells, r) => {
        if (r === 0 || !CHECK_REF.test(cells[0] ?? "")) return;
        const answer = currentAnswer(ctx, `F13-${cells[0]}`, contactRef(first));
        if (!answer?.value) return;
        form.tick(t, r, answer.value === "N/A" ? 4 : 3);
        form.setText(t, r, 5, answeredLine(answer));
      });
    }
  }
  form.fillList(
    form.find("Ref", "Document / item"),
    ofType(ctx, "Authority document").map((c, i) => [String(i + 1), c.title, when(c.doneAt), c.doneBy, undefined, c.fileLink, c.summary]),
  );
  form.fillList(
    form.find("Person (role)", "Date and place"),
    ofType(ctx, "Authority interview").map((c) => [c.title, when(c.doneAt), c.underCaution, c.legalAdvice, c.attendees, undefined, c.summary]),
  );
  form.fillList(
    form.find("Date", "Notice / request / outcome"),
    ofType(ctx, "Authority notice").map((c) => [
      c.doneAt ? formatDay(londonDayKey(c.doneAt)) : undefined,
      c.title,
      c.ref,
      c.complianceDate ? formatDay(c.complianceDate) : undefined,
      c.nextStep,
      undefined,
      c.summary,
    ]),
  );
}

// ---------------------------------------------------------------- F15

/** The checklist ticks the app works out from the lists, for the stages built so far. */
function f15Worked(ctx: EventCtx, key: string): string | undefined {
  if (/^F15-1\./.test(key)) {
    const check = stageOneChecks(ctx).find((c) => c.row.key === key);
    return check?.done ? "Done" : undefined;
  }
  const result = workedCheck(ctx, key);
  if (!result) return undefined;
  return result.state === "done" ? "Done" : result.state === "na" ? "N/A" : undefined;
}

/** F15 Part F, file closure: kept on INV_Incidents, INV_Actions and the File closed decision. */
function f15Kept(ctx: EventCtx): Record<string, string | undefined> {
  const inc = ctx.incident;
  const allChecked = workedCheck(ctx, "F15-8.1")?.state === "done";
  const last = lastCheckDay(ctx);
  const closed = latestOf(ctx.decisions.filter((d) => d.type === "File closed"));
  return {
    "F15-Q38": allChecked && last ? formatDay(last) : undefined,
    "F15-Q39": inc.retentionUntil
      ? joined(
          `Keep until ${formatDay(inc.retentionUntil)}`,
          isEventFolder(inc.folderLink, inc.ref) ? displayPath(eventFolderPathOf(inc.ref)) : folderUrl(inc.folderLink),
        )
      : undefined,
    "F15-Q40": closed ? joined(closed.signerName, closed.signerRole, when(closed.signedAt)) : when(inc.closedAt),
  };
}

const PRESENT = "Y";
const ABSENT = "N";
const NOT_NEEDED = "N/A";

/** F15 Part B: what the investigation file holds, worked out from the records. */
function fileCompleteness(ctx: EventCtx): Record<string, (string | undefined)[]> {
  const inc = ctx.incident;
  const needed = new Set(formsForEvent(ctx).map((f) => f.def.code));
  const folder = folderUrl(inc.folderLink);
  const where = folder ? "Event folder" : "Investigations";
  // In the app's own folder each form has its F1 file section; F5 and F6 stay in the app.
  const appFolder = isEventFolder(inc.folderLink, inc.ref);
  const whereFor = (code: string) => {
    if (!appFolder) return where;
    if (KEPT_OUT_OF_FOLDER.includes(code)) return "Investigations";
    const section = sectionFor(code);
    return section ? `Event folder, ${section.name}` : where;
  };
  const row = (code: string, present: boolean, date?: string, comment?: string): (string | undefined)[] =>
    needed.has(code) ? [present ? PRESENT : ABSENT, present ? date : undefined, present ? whereFor(code) : undefined, comment] : [NOT_NEEDED];
  const level = latestOf(ctx.decisions.filter((d) => d.type === "Level set"));
  const f02 = ctx.answers.filter((a) => a.key.startsWith("F02-") && (a.text || a.value));
  const statements = ctx.statements;
  const version = latestVersion(ctx);
  const so = signOffState(ctx);
  const checkedActions = closedActionsOf(ctx).filter((a) => a.checkResult && a.checkResult !== "Not checked");
  const told = ctx.people.some((p) => !!p.feedbackAt) || ctx.contacts.some((c) => !!c.doneAt && !isAuthorityType(c.type));
  const files = ctx.evidence.filter((e) => !!rawText(e, "FileLink"));
  const lastCheck = lastCheckDay(ctx);
  const closedActions = closedActionsOf(ctx);
  return {
    "F0 report form": [
      inc.reportedAt || inc.sourceReportId ? PRESENT : ABSENT,
      dayText(inc.reportedAt),
      inc.sourceReportId ? "Reporting form list" : undefined,
    ],
    "F1 opening and level": row("F1", !!level, dayText(level?.signedAt)),
    "F2 terms of reference and plan": row("F2", f02.length > 0, dayText(latestAt(f02.map((a) => a.answeredAt)))),
    "F3 preservation instruction and register": row("F3", !!inc.instructionIssuedAt, dayText(inc.instructionIssuedAt)),
    "F4 evidence log, custody, photographs": row("F4", ctx.evidence.length > 0, lastModified(ctx.evidence)),
    "F5 interview plans":
      statements === null && needed.has("F5")
        ? [undefined, undefined, undefined, "Statements are restricted"]
        : row("F5", (statements ?? []).length > 0, lastModified(statements ?? [])),
    "F6 statements (count: ___)":
      statements === null
        ? [undefined, undefined, undefined, "Statements are restricted"]
        : row("F6", statements.length > 0, lastModified(statements), `Count: ${statements.length}`),
    "F7 timeline": row("F7", builtTimeline(ctx).length > 0, lastModified(ctx.timeline)),
    "F8 analysis": row("F8", ctx.analysis.length + ctx.causes.length > 0, lastModified([...ctx.analysis, ...ctx.causes])),
    "F9 action plan and log": row("F9", ctx.actions.length > 0, lastModified(ctx.actions)),
    "F10 report (final and circulation version)": row(
      "F10",
      !!version,
      version ? joined(`Version ${version.no}`, dayText(version.decision.signedAt)) : undefined,
      version ? (so.complete ? "Signed off" : so.changed ? `Changed since version ${version.no}` : "Not signed off yet") : undefined,
    ),
    "F11 communication record": row("F11", told, undefined),
    "F12 effectiveness checks": row(
      "F12",
      checkedActions.length > 0,
      lastCheck ? formatDay(lastCheck) : undefined,
      closedActions.length ? `${checkedActions.length} of ${closedActions.length} closed actions checked` : undefined,
    ),
    "F13 authority log (if any)": needed.has("F13") ? row("F13", true, dayText(authorityContact(ctx)?.doneAt)) : [NOT_NEEDED],
    "F14 briefings (if any)":
      briefingsOf(ctx).length > 0
        ? [PRESENT, dayText(latestOf(briefingsOf(ctx))?.signedAt), whereFor("F14"), `Count: ${briefingsOf(ctx).length}`]
        : ctx.level === 3
          ? [ABSENT]
          : [NOT_NEEDED],
    "Photographs, documents, data, correspondence": [
      files.length > 0 || ctx.evidence.length > 0 ? PRESENT : ABSENT,
      undefined,
      folder ?? (ctx.evidence.length ? "Evidence log (F4)" : undefined),
      files.length ? `${files.length} ${files.length === 1 ? "file" : "files"} linked in the evidence log` : undefined,
    ],
  };
}

function fillF15(form: WordForm, ctx: EventCtx, stamp: Date): void {
  fillHeader(form, ctx, ctx.incident.leadAppointedAt, stamp);
  fillItems(form, ctx, F15);
  fillChecks(form, ctx, F15);
  const file = form.find("Item", "Present", "Version / date", "Location", "Comment");
  if (file >= 0) {
    const items = fileCompleteness(ctx);
    form.texts(file).forEach((cells, r) => {
      const entry = r > 0 ? items[cells[0] ?? ""] : undefined;
      entry?.forEach((text, i) => form.setText(file, r, i + 1, text));
    });
  }
  fillSignOff(form, ctx, form.find("Role", "Name", "Signature", "Date", "Time"));
  const milestones = ctx.plan.filter((p) => p.kind === "Milestone").sort((a, b) => (a.milestoneNo ?? 0) - (b.milestoneNo ?? 0));
  form.fillList(
    form.find("Milestone", "Target date", "Actual date"),
    milestones.map((m) => {
      const due = effectiveDue(m);
      return [
        m.title,
        m.targetDate ? formatDay(m.targetDate) : undefined,
        m.actualDate ? formatDay(m.actualDate) : undefined,
        m.actualDate && due ? (m.actualDate <= due ? "Y" : "N") : undefined,
        m.revisedDate
          ? joined(`${formatDay(m.revisedDate)}${m.revisedReason ? `. ${m.revisedReason}` : ""}`, m.revisedApprovedBy)
          : undefined,
      ];
    }),
  );
}

// ---------------------------------------------------------------- F7

/** The first time a list's rows were saved: the date the form was started. */
function firstSaved(rows: { raw: Record<string, unknown> }[]): Date | undefined {
  return earliest(...rows.map((r) => parseInstant(r.raw.Created)));
}

const confidence = (row: { raw: Record<string, unknown> }) => choice(row.raw.Confidence);
const approx = (row: { raw: Record<string, unknown> }) => choice(row.raw.ExactOrApprox);

function keyTimeNotes(row: TimelineRow): string | undefined {
  return joined(rawText(row, "WhoInvolved"), approx(row) === "Approx" ? "Approximate" : undefined, rawText(row, "Deviation"));
}

function f07Kept(ctx: EventCtx): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const r of promptRows(ctx, KEY_TIME_RULE)) {
    const t = keyTimeFor(ctx, r.key);
    out[r.key] = t?.happenedAt
      ? joined(formatDateTime(t.happenedAt), t.sourceRefs ? `source ${t.sourceRefs}` : undefined)
      : answeredNA(ctx, r.key)
        ? "N/A"
        : undefined;
  }
  const changes = analysisOf(ctx, A_CHANGE);
  for (const r of promptRows(ctx, CHANGE_RULE)) {
    const row = rowForPrompt(changes, r.prompt);
    out[r.key] = row
      ? joined(rawText(row, "AsPlanned"), rawText(row, "AsDone"), rawText(row, "Difference"))
      : answeredNA(ctx, r.key)
        ? NO_CHANGE
        : undefined;
  }
  return out;
}

function fillF07(form: WordForm, ctx: EventCtx, stamp: Date): void {
  fillHeader(form, ctx, firstSaved([...ctx.timeline, ...analysisOf(ctx, A_CHANGE)]), stamp);

  // Part A: key times, on the lines the form names.
  const keys = promptRows(ctx, KEY_TIME_RULE);
  const a = form.find("Event", "Date and time", "Source", "Confidence", "Notes");
  if (a >= 0) {
    form.texts(a).forEach((cells, r) => {
      const key = r > 0 ? keys.find((k) => norm(k.prompt) === cells[0]) : undefined;
      const t = key ? keyTimeFor(ctx, key.key) : undefined;
      if (!t) {
        if (key && answeredNA(ctx, key.key)) form.setText(a, r, 1, "N/A");
        return;
      }
      form.setText(a, r, 1, t.happenedAt ? formatDateTime(t.happenedAt) : undefined);
      form.setText(a, r, 2, t.sourceRefs ?? rawText(t, KNOWN_FROM));
      form.setText(a, r, 3, confidence(t));
      form.setText(a, r, 4, keyTimeNotes(t));
    });
  }

  // Part B: the detailed timeline, in time order.
  const entries = timelineEntries(ctx).filter((t) => t.type === ENTRY_EVENT);
  form.fillNumbered(
    form.find("Ref", "Date", "Time (24h)"),
    entries.map((t) => [
      t.ref,
      t.happenedAt ? formatDay(londonDayKey(t.happenedAt)) : undefined,
      t.happenedAt ? londonTime(t.happenedAt) : undefined,
      approx(t),
      t.what,
      rawText(t, "WhoInvolved"),
      t.sourceRefs,
      confidence(t)?.charAt(0),
      rawText(t, "Deviation"),
      undefined,
    ]),
  );

  // Part C: gaps and conflicts.
  form.fillNumbered(
    form.find("Ref", "Gap or conflict"),
    gapsOf(ctx).map((g) => [
      g.ref,
      g.what,
      g.sourceRefs,
      rawText(g, "WhyItMatters"),
      rawText(g, "HowToResolve"),
      rawText(g, "ResolvedAt"),
      rawText(g, "EffectOnAnalysis"),
    ]),
  );

  // Part D: change analysis, on the form's factor lines, then any added.
  const d = form.find("Factor", "Normal or planned", "On the day");
  const changes = analysisOf(ctx, A_CHANGE);
  const used = new Set<number>();
  const factors = promptRows(ctx, CHANGE_RULE);
  if (d >= 0) {
    form.texts(d).forEach((cells, r) => {
      const row = r > 0 ? changes.find((c) => norm(c.factor ?? "") === cells[0]) : undefined;
      if (!row) {
        const factor = r > 0 ? factors.find((f) => norm(f.prompt) === cells[0]) : undefined;
        if (factor && answeredNA(ctx, factor.key)) form.setText(d, r, 3, NO_CHANGE);
        return;
      }
      used.add(row.id);
      form.setText(d, r, 1, rawText(row, "AsPlanned"));
      form.setText(d, r, 2, rawText(row, "AsDone"));
      form.setText(d, r, 3, rawText(row, "Difference"));
      form.setText(d, r, 4, row.evidenceRefs);
    });
  }
  form.appendRows(
    d,
    changes
      .filter((c) => !used.has(c.id))
      .map((c) => [c.factor, rawText(c, "AsPlanned"), rawText(c, "AsDone"), rawText(c, "Difference"), c.evidenceRefs]),
  );
}

// ---------------------------------------------------------------- F8

const LEVEL_LETTER: Record<string, string> = { Immediate: "I", Underlying: "U", Root: "R" };
const CONTRIBUTED: Record<string, string> = { Contributed: "Y", "Did not contribute": "N", "Not known": "Not known" };

function levelDecisionLine(ctx: EventCtx): string | undefined {
  const latest = ctx.decisions
    .filter((d) => d.type === "Level set")
    .sort((a, b) => (b.signedAt?.getTime() ?? 0) - (a.signedAt?.getTime() ?? 0))[0];
  if (!latest) return undefined;
  return joined(latest.outcome ?? `Level ${ctx.level}`, latest.signerName, latest.signerRole, latest.signedAt ? formatDateTime(latest.signedAt) : undefined);
}

function f08Kept(ctx: EventCtx): Record<string, string | undefined> {
  const inc = ctx.incident;
  const out: Record<string, string | undefined> = {
    "F08-Q1": inc.actualOutcome,
    "F08-Q2": inc.worstCredible,
    "F08-Q3": joined(inc.likelihood ? `${inc.likelihood} ${LIKELIHOODS[inc.likelihood - 1]}` : undefined, inc.recurrenceReason),
    "F08-Q4": levelDecisionLine(ctx),
  };
  for (const [rule, type] of [
    [BARRIER_RULE, A_BARRIER],
    [HUMAN_RULE, A_HUMAN],
  ] as const) {
    const rows = analysisOf(ctx, type);
    for (const r of promptRows(ctx, rule)) {
      // The paper's "Other:" line holds barriers added by hand, if any.
      if (isOtherLine(r.prompt)) {
        const added = factorStates(ctx, type).filter((f) => !promptRows(ctx, rule).some((p) => p.prompt === f.prompt));
        out[r.key] = added.map((f) => f.prompt).join(", ") || "None added";
      } else out[r.key] = rowForPrompt(rows, r.prompt)?.finding;
    }
  }
  return out;
}

/** F8 Part J and F15 results the app works out, as the form ticks them. */
function workedTick(ctx: EventCtx, key: string): string | undefined {
  const result = workedCheck(ctx, key);
  if (!result) return undefined;
  return result.state === "done" ? "Done" : result.state === "na" ? "N/A" : undefined;
}

/** Part H: the causal tree as indented lines, each cause under the one it leads up to. */
function causalTree(ctx: EventCtx): string[] {
  const causes = causesInOrder(ctx);
  const refs = new Set(causes.map((c) => c.ref));
  const children = (ref: string) => causes.filter((c) => (c.parent ?? "").toUpperCase() === ref.toUpperCase());
  const lines: string[] = [];
  const seen = new Set<string>();
  const walk = (ref: string, depth: number) => {
    const c = causes.find((x) => x.ref === ref);
    if (!c || seen.has(ref)) return;
    seen.add(ref);
    lines.push(`${"    ".repeat(depth)}${depth ? "because " : ""}${c.ref} ${c.level ?? ""}: ${c.statement ?? ""}`.trimEnd());
    for (const child of children(ref)) walk(child.ref, depth + 1);
  };
  for (const c of causes) if (!c.parent || !refs.has(c.parent.toUpperCase())) walk(c.ref, 0);
  for (const c of causes) walk(c.ref, 0);
  return lines;
}

function fillF08(form: WordForm, ctx: EventCtx, stamp: Date): void {
  const deep = ctx.level >= 2;
  fillHeader(form, ctx, firstSaved([...ctx.analysis, ...ctx.causes]), stamp);
  fillItems(form, ctx, F08);

  // Part A: the risk score on the 5 by 5 grid.
  const inc = ctx.incident;
  for (let t = 0; t < form.count; t += 1) {
    const first = form.texts(t)[0] ?? [];
    if (first[1] !== "1 Minor" || !inc.likelihood || !inc.severity) continue;
    const r = 6 - inc.likelihood;
    form.put(t, r, inc.severity, `☒ ${inc.likelihood * inc.severity}`);
  }

  // Part B: work as planned and as done.
  form.fillNumbered(
    form.find("Step", "As planned or permitted (source)"),
    [...analysisOf(ctx, A_WORK)].sort(byRef).map((w) => [
      joined(w.ref, w.factor)?.replace(", ", " "),
      rawText(w, "AsPlanned"),
      rawText(w, "AsDone"),
      rawText(w, "Difference"),
      w.reason,
      w.evidenceRefs,
      w.causeRef,
    ]),
  );

  if (deep) {
    // Part C: barriers on the form's lines; any added go on "Other:" and after.
    const c = form.find("Barrier (control)");
    const barriers = analysisOf(ctx, A_BARRIER);
    const usedB = new Set<number>();
    const barrierCells = (b: (typeof barriers)[number]) => [
      choice(b.raw.BarrierType),
      rawText(b, "AsPlanned"),
      b.finding,
      b.reason,
      b.evidenceRefs,
      b.causeRef,
    ];
    if (c >= 0) {
      const rows = form.texts(c);
      rows.forEach((cells, r) => {
        const b = r > 0 ? barriers.find((x) => norm(x.factor ?? "") === cells[0]) : undefined;
        if (!b) return;
        usedB.add(b.id);
        barrierCells(b).forEach((text, i) => form.setText(c, r, i + 1, text));
      });
      const extra = barriers.filter((b) => !usedB.has(b.id));
      const otherRow = rows.findIndex((cells, r) => r > 0 && cells[0] === "Other:");
      if (extra.length && otherRow > 0) {
        const [first, ...rest] = extra;
        form.put(c, otherRow, 0, `Other: ${first.factor ?? ""}`);
        barrierCells(first).forEach((text, i) => form.setText(c, otherRow, i + 1, text));
        form.appendRows(c, rest.map((b) => [`Other: ${b.factor ?? ""}`, ...barrierCells(b)]));
      } else form.appendRows(c, extra.map((b) => [b.factor, ...barrierCells(b)]));
    }

    // Part D: human factors.
    const h = form.find("Factor", "Contributed? (Y / N / not known)");
    const human = analysisOf(ctx, A_HUMAN);
    const usedH = new Set<number>();
    const humanCells = (x: (typeof human)[number]) => [CONTRIBUTED[x.finding ?? ""] ?? x.finding, rawText(x, "AsDone"), x.evidenceRefs, x.causeRef];
    if (h >= 0) {
      form.texts(h).forEach((cells, r) => {
        const x = r > 0 ? human.find((y) => norm(y.factor ?? "") === cells[0]) : undefined;
        if (!x) return;
        usedH.add(x.id);
        humanCells(x).forEach((text, i) => form.setText(h, r, i + 1, text));
      });
      form.appendRows(h, human.filter((x) => !usedH.has(x.id)).map((x) => [x.factor, ...humanCells(x)]));
    }
  }

  // Part E: five whys, one chain to a line.
  form.fillList(
    form.find("Chain", "Why 1: why did the event happen?"),
    analysisOf(ctx, A_WHYS).map((w) => [w.ref, whyText(w, 1), whyText(w, 2), whyText(w, 3), whyText(w, 4), whyText(w, 5), w.evidenceRefs]),
  );

  // Part F: the cause register, with the actions F9 gives each cause.
  form.fillNumbered(
    form.find("Ref", "Level (I / U / R)", "Cause statement"),
    causesInOrder(ctx).map((cause) => [
      cause.ref,
      LEVEL_LETTER[cause.level ?? ""],
      cause.statement,
      cause.evidenceRefs,
      rawText(cause, "TestedHow"),
      rawText(cause, "CauseConfidence"),
      cause.parent,
      actionsForCause(ctx, cause.ref)
        .map((a) => a.ref)
        .join(", ") || undefined,
    ]),
  );

  if (deep) {
    // Part G: individual actions, by role.
    form.fillList(
      form.find("Role (not name) / action"),
      analysisOf(ctx, A_INDIVIDUAL).map((x) => [
        x.factor,
        rawText(x, "AsPlanned"),
        rawText(x, "AsDone"),
        rawText(x, "Difference"),
        x.finding,
        x.reason,
        rawText(x, "ActionOwner"),
      ]),
    );
    // Part H: the causal tree, from the cause register's links.
    const tree = form.find("Draw or paste the causal tree here. Show how the contributing causes combined. Reference C- numbers.");
    form.fillList(tree, causalTree(ctx).map((line) => [line]));
    // Part I: hypotheses considered and rejected.
    form.fillList(
      form.find("Hypothesis", "Why considered"),
      analysisOf(ctx, A_HYPOTHESIS).map((x) => [x.factor, x.reason, x.evidenceRefs, rawText(x, "ActionOwner"), rawText(x, "AsDone")]),
    );
  }

  // Part J: the quality gate, and who reviewed it.
  fillChecks(form, ctx, F08);
  const sign = form.find("Role", "Name", "Signature", "Date", "Time");
  if (sign >= 0) {
    const review = ctx.decisions
      .filter((x) => x.type === "Analysis reviewed")
      .sort((a, b) => (b.signedAt?.getTime() ?? 0) - (a.signedAt?.getTime() ?? 0))[0];
    form.texts(sign).forEach((cells, r) => {
      if (cells[0] === "Lead investigator") form.setText(sign, r, 1, ctx.incident.leadName);
      if (cells[0] === "HSE Lead (reviewed)" && review) {
        const [day, time] = dateAndTime(review.signedAt);
        form.setText(sign, r, 1, review.signerName);
        form.setText(sign, r, 3, day);
        form.setText(sign, r, 4, time);
      }
    });
  }
}

// ---------------------------------------------------------------- F9

function f09Line(ctx: EventCtx): string {
  const open = ctx.actions.filter((a) => a.status !== ACTION_CLOSED).length;
  const late = ctx.actions.filter((a) => actionLate(a, ctx.today)).length;
  const learning = learningRows(ctx);
  const answered = learning.filter((r) => !!currentAnswer(ctx, r.key)?.value).length;
  return `${ctx.actions.length} ${ctx.actions.length === 1 ? "action" : "actions"}, ${open} open, ${late} late. ${answered} of ${learning.length} wider learning checks answered.`;
}

function statusOf(a: ActionRow, today: DayKey): string | undefined {
  if (actionLate(a, today)) return "Overdue";
  return a.status;
}

/** "Open actions 2; overdue 0; closed 1", as an action review keeps it. */
function reviewCounts(options: string | undefined): [string | undefined, string | undefined, string | undefined] {
  const m = /Open actions (\d+); overdue (\d+); closed (\d+)/.exec(options ?? "");
  return m ? [m[1], m[2], m[3]] : [undefined, undefined, undefined];
}

function fillF09(form: WordForm, ctx: EventCtx, stamp: Date): void {
  const actions = [...ctx.actions].sort(byRef);
  fillHeader(form, ctx, firstSaved(ctx.actions), stamp);

  // Part A: what each action is.
  form.fillNumbered(
    form.find("Ref", "Linked cause ref (F8)"),
    actions.map((a) => [
      a.ref,
      a.causeRefs,
      a.text,
      a.interim,
      a.hierarchy,
      a.priority,
      a.owner,
      rawText(a, "ManagerAgreed"),
      a.resourceApproval,
      a.due ? formatDay(a.due) : undefined,
      a.completionEvidence,
    ]),
  );

  // Part B: tracking and closure.
  form.fillList(
    form.find("Ref", "Start", "Progress notes and date"),
    actions.map((a) => {
      const started = parseInstant(a.raw.Created);
      return [
        a.ref,
        started ? formatDay(londonDayKey(started)) : undefined,
        rawText(a, "ProgressNotes"),
        statusOf(a, ctx.today),
        a.revisedDue ? joined(formatDay(a.revisedDue), rawText(a, "RevisedReason")) : undefined,
        a.closedAt ? formatDay(a.closedAt) : undefined,
        rawText(a, "ClosureEvidence"),
        a.checkDue ? formatDay(a.checkDue) : undefined,
        a.checkedAt ? joined(`F12 ${formatDay(a.checkedAt)}`, a.checkResult) : undefined,
        a.reopenedAs,
      ];
    }),
  );

  // Part C: every cause and the actions that answer it.
  form.fillList(
    form.find("Cause ref (F8)", "Level (I / U / R)"),
    causesInOrder(ctx).map((cause) => {
      const linked = actionsForCause(ctx, cause.ref);
      const needs = cause.level === "Underlying" || cause.level === "Root";
      return [
        cause.ref,
        LEVEL_LETTER[cause.level ?? ""],
        cause.statement && cause.statement.length > 90 ? `${cause.statement.slice(0, 89).trimEnd()}…` : cause.statement,
        linked.map((a) => a.ref).join(", ") || undefined,
        needs ? (linked.length ? "Y" : "N") : "N/A",
        linked.length ? (linked.some((a) => strongControl(a.hierarchy)) ? "Y" : "N") : undefined,
        needs && !linked.length ? "No action yet" : undefined,
      ];
    }),
  );

  // Part D: wider learning.
  fillChecks(form, ctx, F09);

  // Part E: overdue actions and escalation.
  form.fillList(
    form.find("Action ref", "Original due", "Days overdue"),
    actions
      .filter((a) => actionLate(a, ctx.today) || !!a.raw.EscalatedAt)
      .map((a) => {
        const due = actionDue(a);
        const overdue = due && a.status !== ACTION_CLOSED && due < ctx.today ? String(Math.round((Date.parse(ctx.today) - Date.parse(due)) / 86_400_000)) : undefined;
        const escalated = parseInstant(a.raw.EscalatedAt) ?? undefined;
        return [
          a.ref,
          a.due ? formatDay(a.due) : undefined,
          overdue,
          rawText(a, "RevisedReason"),
          undefined,
          escalated ? formatDay(londonDayKey(escalated)) : typeof a.raw.EscalatedAt === "string" ? show(a.raw.EscalatedAt) : undefined,
          a.revisedDue ? joined(formatDay(a.revisedDue), rawText(a, "RevisedReason")) : undefined,
          rawText(a, "ProgressNotes"),
        ];
      }),
  );

  // Part F: reviews by the Technical Director.
  form.fillList(
    form.find("Review date", "Open actions"),
    ctx.decisions
      .filter((x) => x.type === "Action review")
      .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0))
      .map((x) => {
        const [open, overdue, closed] = reviewCounts(x.options);
        return [x.signedAt ? formatDay(londonDayKey(x.signedAt)) : undefined, open, overdue, closed, x.outcome, x.detail, joined(x.signerName, x.signerRole)];
      }),
  );
}

// ---------------------------------------------------------------- F14

function f14Kept(ctx: EventCtx, _statement?: StatementRow, briefing?: DecisionRow): Record<string, string | undefined> {
  const progress = briefingProgress(ctx);
  const out: Record<string, string | undefined> = {
    "F14-Q1": briefing ? joined(briefing.title, briefing.signedAt ? formatDateTime(briefing.signedAt) : undefined) : undefined,
    "F14-Q2": briefing ? `By ${joined(briefing.signerName, briefing.signerRole) ?? ""}. To ${briefing.notifiedTo ?? ""}`.trim() : undefined,
    "F14-Q3": ctx.incident.summary,
    "F14-Q6": ctx.incident.interimControls,
  };
  for (const [key, p] of Object.entries(progress)) out[key] = `Planned ${p.planned}; done ${p.done}; outstanding ${p.outstanding}`;
  return out;
}

function fillF14(form: WordForm, ctx: EventCtx, stamp: Date, _statement?: StatementRow, briefing?: DecisionRow): void {
  fillHeader(form, ctx, briefing?.signedAt, stamp);
  fillItems(form, ctx, F14, undefined, form.findAll("Item", "Guidance", "Entry"), briefing);

  // Section 2: the notifications, as Stage 1 keeps them.
  form.fillList(
    form.find("Notification", "Required? (Y/N/not yet known)"),
    [...ctx.contacts]
      .filter((c) => !isAuthorityType(c.type))
      .sort((a, b) => a.id - b.id)
      .map((c) => [
        c.type && c.title && c.title !== c.type ? `${c.type}, ${c.title}` : (c.type ?? c.title),
        c.required,
        c.doneAt ? formatDateTime(c.doneAt) : undefined,
        c.doneBy,
        c.ref,
        c.nextStep,
      ]),
  );

  // Section 3: progress, worked out from the lists.
  const progress = briefingProgress(ctx);
  const p = form.find("Workstream", "Planned", "Done");
  if (p >= 0) {
    form.texts(p).forEach((cells, r) => {
      const row = r > 0 ? ctx.lib.rows.find((x) => x.formNo === "F14" && norm(x.prompt) === cells[0]) : undefined;
      const line = row ? progress[row.key] : undefined;
      if (!line) return;
      form.setText(p, r, 1, line.planned);
      form.setText(p, r, 2, line.done);
      form.setText(p, r, 3, line.outstanding);
      form.setText(p, r, 4, line.status);
    });
  }

  // Sections 4 and 7: the typed boxes under their headings.
  const answerFor = (key: string) => (briefing ? currentAnswer(ctx, key, briefing.title)?.text : undefined);
  const picture = form.find("What the evidence so far suggests. Mark clearly as provisional. Do not state conclusions or blame.");
  if (picture >= 0) form.setText(picture, 1, 0, answerFor("F14-Q14"));
  const next = form.find("Planned activities, dates, next briefing date");
  if (next >= 0) form.setText(next, 1, 0, answerFor("F14-Q15"));

  // Section 5: risks and issues; section 6: decisions requested.
  form.fillList(
    form.find("Issue or risk", "Effect"),
    analysisOf(ctx, A_RISK).map((r) => [r.factor, rawText(r, "Difference"), r.reason, rawText(r, "ActionOwner"), undefined]),
  );
  form.fillList(
    form.find("Decision needed", "Options"),
    ctx.decisions.filter((d) => d.type === "Decision requested").map((d) => [d.detail, d.options, d.outcome, undefined]),
  );

  // Sign-off: who gave the briefing, and when.
  const sign = form.find("Role", "Name", "Signature", "Date", "Time");
  if (sign >= 0 && briefing) {
    form.texts(sign).forEach((cells, r) => {
      if (cells[0] !== "Briefed by") return;
      const [day, time] = dateAndTime(briefing.signedAt);
      form.setText(sign, r, 1, joined(briefing.signerName, briefing.signerRole));
      form.setText(sign, r, 3, day);
      form.setText(sign, r, 4, time);
    });
  }
}

// ---------------------------------------------------------------- shared by F10, F12 and F15

function dayText(at: Date | undefined): string | undefined {
  return at ? formatDay(londonDayKey(at)) : undefined;
}

function latestAt(dates: (Date | undefined)[]): Date | undefined {
  return dates.filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime()).pop();
}

/** The latest decision of a set, by when it was signed. */
function latestOf(decisions: DecisionRow[]): DecisionRow | undefined {
  return [...decisions].sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0)).pop();
}

/** The day a list's rows last changed. */
function lastModified(rows: { raw: Record<string, unknown> }[]): string | undefined {
  return dayText(latestAt(rows.map((r) => parseInstant(r.raw.Modified) ?? parseInstant(r.raw.Created))));
}

/**
 * A typed box on the form's ruled lines: a paragraph a line, and anything
 * longer than the lines allow in the last one, so the box never grows a page.
 */
function fillLines(form: WordForm, table: number, text: string | undefined, from = 1): void {
  if (table < 0 || !text?.trim()) return;
  const slots = form.texts(table).length - from;
  if (slots <= 0) return;
  const paragraphs = text
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  paragraphs.slice(0, slots - 1).forEach((p, i) => form.setText(table, from + i, 0, p));
  const rest = paragraphs.slice(slots - 1);
  if (rest.length) form.setText(table, from + Math.min(slots - 1, paragraphs.length - 1), 0, rest.join("\n"));
}

const SIGNED_IN_APP = "Signed in the app";

/**
 * "Role | Name | Signature | Date | Time": the signatures on the latest report
 * version. A report changed since then has no valid signatures, so none print.
 */
function fillSignOff(form: WordForm, ctx: EventCtx, table: number): void {
  if (table < 0) return;
  const so = signOffState(ctx);
  if (!so.version || so.changed) return;
  const no = so.version.no;
  form.texts(table).forEach((cells, r) => {
    if (r === 0) return;
    const role = (cells[0] ?? "").replace(/\s*\((?:Level 3|checked)\)$/, "");
    const signed = so.signed.get(role);
    if (!signed) return;
    const [day, time] = dateAndTime(signed.signedAt);
    form.setText(table, r, 1, signed.signerName);
    form.setText(table, r, 2, `${SIGNED_IN_APP}, version ${no}`);
    form.setText(table, r, 3, day);
    form.setText(table, r, 4, time);
  });
}

// ---------------------------------------------------------------- F10

const MET_ON_PAPER: Record<string, string> = { Yes: "Y", No: "N", Partly: "partly", "N/A": "n/a" };
/** A change analysis factor with nothing different on the day, as F7 Part D writes it. */
const NO_CHANGE = "No change";
const AFFECTED_GROUPS = ["Involved", "Patient or public"];
/** Not for F10 section 16: told to people, not organisations, or logged on F13. */
const NOT_STATUTORY = new Set([
  "Family",
  "People involved",
  "All staff lessons",
  "Media, liability or compensation",
  "Authority visit",
  "Authority document",
  "Authority interview",
  "Authority notice",
]);

function personLine(p: PersonRow): string {
  return p.role ? `${p.name} (${p.role})` : p.name;
}

function contactName(c: ContactRow): string {
  return c.type && c.title && c.title !== c.type ? `${c.type}, ${c.title}` : (c.type ?? c.title);
}

function versionStatus(ctx: EventCtx): string {
  const so = signOffState(ctx);
  if (!so.version) return "Draft. Not saved as a version yet.";
  const at = dayText(so.version.decision.signedAt);
  const which = `Version ${so.version.no}${at ? `, ${at}` : ""}`;
  if (so.changed) return `Draft: changed since ${which}.`;
  return so.complete ? `${which}. Final: signed off.` : `${which}. Draft: awaiting sign-off.`;
}

function riddorText(inc: Incident): string | undefined {
  if (!inc.riddorDecision) return undefined;
  const decided = joined(inc.riddorDecidedBy, when(inc.riddorDecidedAt));
  return [
    inc.riddorDecision,
    inc.riddorCategory ? `Category: ${inc.riddorCategory}` : undefined,
    inc.riddorDue ? `Due ${formatDay(inc.riddorDue)}` : undefined,
    inc.riddorRef ? `Reference ${inc.riddorRef}` : undefined,
    decided ? `Decided by ${decided}` : undefined,
  ]
    .filter(Boolean)
    .join(". ");
}

function notifiedText(ctx: EventCtx): string | undefined {
  const lines = [...ctx.contacts]
    .filter((c) => !NOT_STATUTORY.has(c.type ?? ""))
    .sort(byId)
    .map((c) => {
      if (c.doneAt) return `${contactName(c)}: done ${joined(formatDateTime(c.doneAt), c.doneBy, c.ref ? `ref ${c.ref}` : undefined)}`;
      if (c.required === "No") return `${contactName(c)}: not required`;
      if (c.required === "Not yet known") return `${contactName(c)}: not yet known`;
      return `${contactName(c)}: not done yet`;
    });
  return lines.length ? lines.join("\n") : undefined;
}

function f10Kept(ctx: EventCtx): Record<string, string | undefined> {
  const inc = ctx.incident;
  const affected = ctx.people.filter((p) => AFFECTED_GROUPS.includes(p.group ?? "")).sort(byId).map(personLine);
  const team = ctx.people.filter((p) => p.group === TEAM_GROUP).sort(byId).map(personLine);
  const version = latestVersion(ctx);
  const level = levelDecisionLine(ctx);
  return {
    "F10-Q1": `${inc.ref}, Level ${ctx.level}`,
    "F10-Q2": joined(when(inc.eventAt), inc.location, inc.projectNo, inc.clientName),
    "F10-Q3": [inc.eventType, affected.length ? `People involved: ${affected.join("; ")}` : undefined].filter(Boolean).join(". ") || undefined,
    "F10-Q4": [
      leadLine(ctx) ? `Lead investigator: ${leadLine(ctx)}` : undefined,
      team.length ? `Team: ${team.join("; ")}` : undefined,
      inc.leadAppointedAt ? `Started: ${dayText(inc.leadAppointedAt)}` : undefined,
      version ? `Report completed: ${dayText(version.decision.signedAt)} (version ${version.no})` : undefined,
    ]
      .filter(Boolean)
      .join("\n") || undefined,
    "F10-Q5": versionStatus(ctx),
    "F10-Q6": scopeFromF2(ctx),
    "F10-Q7": methodsUsed(ctx) || undefined,
    "F10-Q22": inc.actualOutcome,
    "F10-Q23": inc.worstCredible,
    "F10-Q24": [likelihoodText(inc), level ? `Level confirmed: ${level}` : `Level ${ctx.level}`].filter(Boolean).join("\n"),
    "F10-Q35": riddorText(inc),
    "F10-Q36": notifiedText(ctx),
  };
}

/** The appendices (F10-A1 to A7), worked out from the lists. */
function f10Worked(ctx: EventCtx, key: string): string | undefined {
  if (!/^F10-A\d$/.test(key)) return undefined;
  const result = workedCheck(ctx, key);
  return result?.state === "done" ? "Done" : result?.state === "na" ? "N/A" : undefined;
}

/** What each piece of evidence was used for: what it says it is relevant to, and the causes citing it. */
function usedFor(ctx: EventCtx, e: EvidenceRow): string | undefined {
  const citing = ctx.causes
    .filter((c) => (c.evidenceRefs ?? "").split(/[\s,;]+/).includes(e.ref))
    .sort(byRef)
    .map((c) => c.ref);
  return joined(rawText(e, "RelevantTo"), citing.length ? `Causes ${citing.join(", ")}` : undefined);
}

const LIMITED = new Set(["To get", "Requested", "Not available", STATUS_RELEASED]);

function fillF10(form: WordForm, ctx: EventCtx, stamp: Date): void {
  const inc = ctx.incident;
  const deep = ctx.level >= 2;
  const version = latestVersion(ctx);
  fillHeader(form, ctx, firstAnswerAt(ctx, "F10") ?? reportVersions(ctx)[0]?.decision.signedAt ?? inc.leadAppointedAt, stamp);
  const head = form.find("Incident register ref");
  if (head >= 0 && version) form.setText(head, 2, 3, `Version ${version.no}. Exported ${formatDateTime(stamp)}`);
  fillItems(form, ctx, F10);

  // 2 Executive summary; 6 Description of the event (Levels 2 and 3); 13 Conclusions; 15 Lessons.
  fillLines(form, boxHeaded(form, "What happened, the consequences"), inc.execSummary);
  if (deep) fillLines(form, boxHeaded(form, "Sequence of events, in plain language"), inc.eventNarrative);
  fillLines(form, blankBox(form), inc.conclusions, 0);
  fillLines(form, boxHeaded(form, "Key messages for other projects and teams"), inc.lessons);

  if (deep) {
    // 4 Investigation team and independence.
    const team = boxHeaded(form, "Names and roles, confirmation of independence");
    const lines = [
      leadLine(ctx) ? `Lead investigator: ${leadLine(ctx)}` : undefined,
      ...ctx.people
        .filter((p) => p.group === TEAM_GROUP)
        .sort(byId)
        .map((p) => {
          const independent = independence(p);
          return `${joined(p.name, p.role, p.organisation)}${independent ? `. Independent of the event: ${independent}` : ""}`;
        }),
    ].filter((l): l is string => !!l);
    if (team >= 0 && lines.length) form.fillList(team, lines.map((l) => [l]));

    // 7 Evidence reviewed.
    form.fillList(
      form.find("Ref", "Evidence", "Source", "Used for", "Limitations"),
      [...ctx.evidence].sort(byId).map((e) => [
        e.ref,
        joined(e.kind, e.description),
        joined(e.foundWhere, rawText(e, "CollectedBy")),
        usedFor(ctx, e),
        joined(e.status && LIMITED.has(e.status) ? e.status : undefined, rawText(e, "EvidenceNotes")),
      ]),
    );

    // 10 Causes.
    form.fillList(
      form.find("Ref", "Level", "Cause statement", "Evidence refs", "Confidence", "Action refs"),
      causesInOrder(ctx).map((c) => [
        c.ref,
        c.level,
        c.statement,
        c.evidenceRefs,
        rawText(c, "CauseConfidence"),
        actionsForCause(ctx, c.ref).map((a) => a.ref).join(", ") || undefined,
      ]),
    );

    // 12 Compliance check: the answer as the paper writes it, and any comment.
    const compliance = form.find("Requirement", "Met? (Y / N / partly / n/a)", "Evidence and comment");
    if (compliance >= 0) {
      const byPrompt = new Map(formRows(ctx, "F10").map((r) => [norm(r.prompt), r]));
      form.texts(compliance).forEach((cells, r) => {
        const row = r > 0 ? byPrompt.get(cells[0] ?? "") : undefined;
        const answer = row ? currentAnswer(ctx, row.key) : undefined;
        if (!answer) return;
        form.setText(compliance, r, 1, answer.value ? (MET_ON_PAPER[answer.value] ?? answer.value) : undefined);
        form.setText(compliance, r, 2, answer.text);
      });
    }

    // 18 Factual accuracy check.
    form.fillList(
      form.find("Person (role)", "Sections shared", "Date shared"),
      ctx.decisions
        .filter((d) => d.type === "Factual accuracy check")
        .sort((a, b) => (a.signedAt?.getTime() ?? 0) - (b.signedAt?.getTime() ?? 0))
        .map((d) => [d.notifiedTo, d.outcome, undefined, d.detail, dayText(d.signedAt), initials(d.signerName)]),
    );
  }

  // 14 Corrective actions.
  form.fillList(
    form.find("Ref", "Action", "Cause ref", "Priority", "Owner", "Due date"),
    [...ctx.actions].sort(byRef).map((a) => [
      a.ref,
      a.text,
      a.causeRefs,
      a.priority,
      a.owner,
      a.revisedDue ? `${formatDay(a.revisedDue)} (revised)` : a.due ? formatDay(a.due) : undefined,
    ]),
  );

  // 17 Appendices.
  fillChecks(form, ctx, F10);

  // 18 Versions, and 19 sign-off.
  form.fillList(
    form.find("Version", "Date", "Author", "Change", "Circulated to (roles)"),
    reportVersions(ctx).map((v) => [String(v.no), dayText(v.decision.signedAt), v.decision.signerName, v.decision.detail, v.decision.notifiedTo]),
  );
  fillSignOff(form, ctx, form.find("Role", "Name", "Signature", "Date", "Time"));
}

/** A one-column box whose first line is the form's own guidance, found by how that guidance starts. */
function boxHeaded(form: WordForm, start: string): number {
  for (let t = 0; t < form.count; t += 1) {
    const first = form.texts(t)[0] ?? [];
    if (first.length === 1 && first[0].startsWith(start)) return t;
  }
  return -1;
}

/** A one-column box with no heading in it at all (F10 section 13). */
function blankBox(form: WordForm): number {
  for (let t = 0; t < form.count; t += 1) {
    const rows = form.texts(t);
    if (rows.length > 1 && rows.every((cells) => cells.length === 1 && cells[0] === "")) return t;
  }
  return -1;
}

// ---------------------------------------------------------------- F11

const F13_ONLY = new Set(["Authority visit", "Authority document", "Authority interview", "Authority notice"]);
const ENQUIRY_TYPES = new Set(["Media, liability or compensation", "Enforcing authority"]);

function firstOfType(ctx: EventCtx, type: string): ContactRow | undefined {
  const rows = ofType(ctx, type);
  return rows.find((c) => !!c.doneAt) ?? rows[0];
}

function f11Kept(ctx: EventCtx): Record<string, string | undefined> {
  const family = firstOfType(ctx, "Family");
  const lessons = ofType(ctx, "All staff lessons");
  const issued = lessons.find((c) => !!c.doneAt);
  const audience = lessons
    .map((c) => joined(c.title && c.title !== c.type ? c.title : undefined, c.method))
    .filter((l): l is string => !!l);
  return {
    "F11-Q1": family?.doneAt ? joined(family.doneBy, formatDateTime(family.doneAt)) : undefined,
    "F11-Q2": family?.summary,
    "F11-Q3": family?.nextStep,
    "F11-Q4": ctx.incident.lessons,
    "F11-Q5": audience.length ? audience.join("\n") : undefined,
    "F11-Q7": ctx.incident.lessonsIssuedAt
      ? joined(formatDay(ctx.incident.lessonsIssuedAt), issued?.doneBy, issued?.ref ? `ref ${issued.ref}` : undefined)
      : undefined,
  };
}

function fillF11(form: WordForm, ctx: EventCtx, stamp: Date): void {
  fillHeader(form, ctx, ctx.incident.leadAppointedAt, stamp);
  fillItems(form, ctx, F11);
  const contacts = [...ctx.contacts].sort(byId);
  const told = feedbackPeople(ctx).filter((p) => p.feedbackNeeded === "Yes");

  // Part A: the plan. People told in person first, then each organisation and audience.
  const plan: (string | undefined)[][] = [];
  if (told.length) {
    const by = Array.from(new Set(told.map((p) => p.feedbackBy).filter((b): b is string => !!b)));
    const allTold = told.every((p) => !!p.feedbackAt);
    const lastTold = told.map((p) => p.feedbackAt).filter((d): d is DayKey => !!d).sort().pop();
    plan.push([
      `People involved, witnesses and reporter (${told.length})`,
      "Findings and actions (Part C)",
      by.join(", ") || undefined,
      undefined,
      undefined,
      allTold && lastTold ? formatDay(lastTold) : undefined,
    ]);
  }
  for (const c of contacts.filter((x) => !isAuthorityType(x.type) && !ENQUIRY_TYPES.has(x.type ?? "") && x.required !== "No")) {
    plan.push([contactName(c), c.summary, c.doneBy, c.method, dayText(c.dueAt), dayText(c.doneAt)]);
  }
  form.fillList(form.find("Audience", "What is shared", "Who", "Method", "Due", "Done (date)"), plan);

  // Part B: everything said or sent, in time order.
  form.fillList(
    form.find("Date / time", "To (organisation, role)", "From"),
    contacts
      .filter((c) => !!c.doneAt && !F13_ONLY.has(c.type ?? ""))
      .sort((a, b) => (a.doneAt?.getTime() ?? 0) - (b.doneAt?.getTime() ?? 0))
      .map((c) => [when(c.doneAt), contactName(c), c.doneBy, c.method, c.summary, c.approvedBy, c.ref]),
  );

  // Part C: each person told the outcome.
  form.fillList(
    form.find("Person (role)", "Role in event"),
    told.map((p) => [
      personLine(p),
      p.group,
      p.feedbackAt ? "Yes" : undefined,
      p.feedbackAt ? "Yes" : undefined,
      rawText(p, "FeedbackQuestions"),
      rawText(p, "WelfareCheck"),
      joined(p.feedbackBy, p.feedbackAt ? formatDay(p.feedbackAt) : undefined),
    ]),
  );

  // Part F: enquiries from outside.
  form.fillList(
    form.find("Date", "From", "Enquiry", "Referred to", "Response and date"),
    contacts
      .filter((c) => ENQUIRY_TYPES.has(c.type ?? "") && (!!c.doneAt || !!c.summary))
      .map((c) => [dayText(c.doneAt ?? c.dueAt), c.title && c.title !== c.type ? c.title : c.type, c.summary, c.approvedBy, c.nextStep]),
  );
}

// ---------------------------------------------------------------- F12 (one per closed action)

/** "RJ 17 Dec 2026", as the Initials / date column is filled on paper. */
function initialsAndDay(name: string | undefined, day: DayKey | undefined): string | undefined {
  return [initials(name), day ? formatDay(day) : undefined].filter(Boolean).join(" ") || undefined;
}

function checked(action: ActionRow): string | undefined {
  return action.checkResult && action.checkResult !== "Not checked" ? action.checkResult : undefined;
}

/** The Technical Director's review recorded on or after the check. */
function reviewAfter(ctx: EventCtx, day: DayKey | undefined): DecisionRow | undefined {
  if (!day) return undefined;
  return latestOf(ctx.decisions.filter((d) => d.type === "Effectiveness reviewed" && d.signedAt && londonDayKey(d.signedAt) >= day));
}

function f12Kept(ctx: EventCtx, _statement?: StatementRow, _briefing?: DecisionRow, action?: ActionRow): Record<string, string | undefined> {
  if (!action) return {};
  const causes = (action.causeRefs ?? "")
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((ref) => {
      const cause = ctx.causes.find((c) => c.ref === ref);
      return cause?.statement ? `${ref}: ${cause.statement}` : ref;
    });
  const seen = rawText(action, "WhatWasSeen");
  return {
    "F12-Q1": action.text ? `${action.ref}: ${action.text}` : action.ref,
    "F12-Q2": causes.length ? causes.join("\n") : undefined,
    "F12-Q3": action.closedAt ? formatDay(action.closedAt) : undefined,
    "F12-Q4": action.checkDue ? formatDay(action.checkDue) : undefined,
    "F12-Q5": rawText(action, "SuccessMeasure"),
    "F12-Q6": rawText(action, "CheckMethod"),
    "F12-Q7": action.checkedBy ? `${action.checkedBy}${action.owner ? `. Not the action owner (${action.owner}).` : ""}` : undefined,
    "F12-Q8": action.checkedAt ? formatDay(action.checkedAt) : undefined,
    "F12-Q9": seen,
    // One box in the app holds what was seen and who was spoken to.
    "F12-Q10": seen ? "See the entry above." : undefined,
    "F12-Q11": rawText(action, "RepeatEvents"),
    "F12-Q12": rawText(action, "ClosureEvidence") ?? action.completionEvidence,
  };
}

function fillF12(form: WordForm, ctx: EventCtx, stamp: Date, _statement?: StatementRow, _briefing?: DecisionRow, action?: ActionRow): void {
  fillHeader(form, ctx, undefined, stamp);
  if (!action) return;
  const head = form.find("Incident register ref");
  if (head >= 0) {
    form.setText(head, 1, 1, action.checkedBy);
    form.setText(head, 1, 3, action.closedAt ? formatDay(action.closedAt) : undefined);
  }
  fillItems(form, ctx, F12, undefined, undefined, undefined, action);

  const result = checked(action);
  const reopened = !!result && REOPEN_RESULTS.includes(result);
  if (result) {
    form.tickLine(result);
    fillLines(form, form.find("Findings"), `Result: ${result}.${reopened && action.reopenedAs ? ` Reopened as ${action.reopenedAs}.` : ""}`);
  }

  // Part C: the decision, ticked from the result.
  const review = reviewAfter(ctx, action.checkedAt);
  const by = initialsAndDay(action.checkedBy, action.checkedAt);
  const ticks = form.find("Ref", "Check", "Levels", "Done", "N/A");
  if (ticks >= 0 && result) {
    form.texts(ticks).forEach((cells, r) => {
      switch (cells[0]) {
        case "R1":
          if (result === "Worked") {
            form.tick(ticks, r, 3);
            form.setText(ticks, r, 5, by);
          }
          break;
        case "R2":
          if (reopened && action.reopenedAs) {
            form.tick(ticks, r, 3);
            form.setText(ticks, r, 5, by);
            form.setText(ticks, r, 6, action.reopenedAs);
          } else if (result === "Worked") form.tick(ticks, r, 4);
          break;
        case "R3":
          form.tick(ticks, r, 4);
          break;
        case "R4":
          if (review) {
            form.tick(ticks, r, 3);
            form.setText(ticks, r, 5, initialsAndDay(review.signerName, review.signedAt ? londonDayKey(review.signedAt) : undefined));
          }
          break;
      }
    });
  }

  // Sign-off: who checked, and the Technical Director's review when the action reopened.
  const sign = form.find("Role", "Name", "Signature", "Date", "Time");
  if (sign >= 0) {
    form.texts(sign).forEach((cells, r) => {
      if (cells[0] === "Checked by (HSE Lead)" && action.checkedBy) {
        form.setText(sign, r, 1, action.checkedBy);
        form.setText(sign, r, 3, action.checkedAt ? formatDay(action.checkedAt) : undefined);
      }
      if (cells[0] === "Reviewed by (Technical Director if reopened)" && reopened && review?.signerRole === "Technical Director") {
        const [day, time] = dateAndTime(review.signedAt);
        form.setText(sign, r, 1, review.signerName);
        form.setText(sign, r, 2, SIGNED_IN_APP);
        form.setText(sign, r, 3, day);
        form.setText(sign, r, 4, time);
      }
    });
  }

  // Summary: every closed action, so any one sheet shows where the checks stand.
  form.fillList(
    form.find("Action ref", "Method", "Date", "Result"),
    closedActionsOf(ctx).map((a) => [
      a.ref,
      rawText(a, "CheckMethod"),
      a.checkedAt ? formatDay(a.checkedAt) : undefined,
      checked(a) ?? "Not checked yet",
      a.reopenedAs,
      a.checkedBy,
      checked(a) ? undefined : a.checkDue ? `Check due ${formatDay(a.checkDue)}` : undefined,
    ]),
  );
}

// ---------------------------------------------------------------- the forms

const F02: FormDef = {
  code: "F2",
  no: "F02",
  title: "Terms of Reference, Scope and Investigation Plan",
  stage: "1",
  template: TEMPLATES.F02,
  fill: fillF02,
  kept: f02Kept,
};

const F03: FormDef = {
  code: "F3",
  no: "F03",
  title: "Evidence Preservation Instruction and Register",
  stage: "1",
  template: TEMPLATES.F03,
  fill: fillF03,
  kept: f03Kept,
};

const F04: FormDef = {
  code: "F4",
  no: "F04",
  title: "Evidence Log, Chain of Custody and Photograph Register",
  stage: "2",
  template: TEMPLATES.F04,
  fill: fillF04,
  line: (ctx) => {
    const photos = ctx.evidence.filter((e) => e.kind === KIND_PHOTO).length;
    return `${ctx.evidence.length} evidence ${ctx.evidence.length === 1 ? "line" : "lines"}, ${photos} ${photos === 1 ? "photo" : "photos"}, ${ctx.custody.length} ${ctx.custody.length === 1 ? "handover" : "handovers"}.`;
  },
};

const F05: FormDef = {
  code: "F5",
  no: "F05",
  title: "Interview Plan, Schedule and Conduct Record",
  stage: "3",
  template: TEMPLATES.F05,
  perStatement: true,
  fill: fillF05,
  worked: statementWorked,
  sources: statementSources,
};

const F06: FormDef = {
  code: "F6",
  no: "F06",
  title: "Witness Statement",
  stage: "3",
  template: TEMPLATES.F06,
  perStatement: true,
  fill: fillF06,
  worked: statementWorked,
  sources: statementSources,
};

const F13: FormDef = {
  code: "F13",
  no: "F13",
  title: "Enforcing Authority Contact and Visit Log",
  stage: "Any",
  template: TEMPLATES.F13,
  appliesTo: "Authority",
  fill: fillF13,
  // Part A answers come from the first contact; the ticks are kept against it.
  sources: (ctx) => ({ INV_Contacts: contactSource(authorityContact(ctx)) }),
  worked: (ctx, key) => {
    const first = authorityContact(ctx);
    return first && /^F13-V\d$/.test(key) ? currentAnswer(ctx, key, contactRef(first))?.value : undefined;
  },
};

const F15: FormDef = {
  code: "F15",
  no: "F15",
  title: "Investigation Checklist, File Completeness and Sign-Off",
  stage: "1 to close",
  template: TEMPLATES.F15,
  fill: fillF15,
  kept: f15Kept,
  worked: f15Worked,
};

const F07: FormDef = {
  code: "F7",
  no: "F07",
  title: "Timeline and Change Analysis",
  stage: "4",
  template: TEMPLATES.F07,
  fill: fillF07,
  kept: f07Kept,
};

const F08: FormDef = {
  code: "F8",
  no: "F08",
  title: "Cause Analysis, Barrier Check and Human Factors",
  stage: "4",
  template: TEMPLATES.F08,
  fill: fillF08,
  kept: f08Kept,
  worked: workedTick,
};

const F09: FormDef = {
  code: "F9",
  no: "F09",
  title: "Corrective Action Plan and Tracking Log",
  stage: "5",
  template: TEMPLATES.F09,
  fill: fillF09,
  line: f09Line,
};

const F14: FormDef = {
  code: "F14",
  no: "F14",
  title: "Interim Briefing and Situation Report",
  stage: "4",
  template: TEMPLATES.F14,
  appliesTo: "Briefing",
  perBriefing: true,
  fill: fillF14,
  kept: f14Kept,
};

const F10: FormDef = {
  code: "F10",
  no: "F10",
  title: "Investigation Report",
  stage: "6",
  template: TEMPLATES.F10,
  fill: fillF10,
  kept: f10Kept,
  worked: f10Worked,
};

const F11: FormDef = {
  code: "F11",
  no: "F11",
  title: "Feedback, Communication and Learning Record",
  stage: "7",
  template: TEMPLATES.F11,
  fill: fillF11,
  kept: f11Kept,
  notApplicable: (ctx, row) => /^F11-Q[123]$/.test(row.key) && !familyContactApplies(ctx),
};

const F12: FormDef = {
  code: "F12",
  no: "F12",
  title: "Effectiveness Check",
  stage: "8",
  template: TEMPLATES.F12,
  perAction: true,
  fill: fillF12,
  kept: f12Kept,
};

export const FORMS: FormDef[] = [
  { code: "F0", no: "F00", title: "Incident and Near-Miss Report", stage: "Before 1", waiting: "There is no blank F0 on the Quality site yet." },
  F01,
  F02,
  F03,
  F04,
  F05,
  F06,
  F07,
  F08,
  F09,
  F10,
  F11,
  F12,
  F13,
  F14,
  F15,
];

export interface EventForm {
  def: FormDef;
  /** Why the event needs it, as policy E16 puts it. */
  note?: string;
}

const LEVEL_1 = ["F0", "F1", "F2", "F3", "F4", "F6", "F7", "F8", "F9", "F10", "F11", "F12", "F15"];
const SHORT_AT_LEVEL_1: Record<string, string> = {
  F2: "Short form at Level 1",
  F8: "Level 1: Parts A, B, E, F and J",
  F10: "Short form at Level 1",
};

/** The forms policy E16 asks for at the event's level, in form order. */
export function formsForEvent(ctx: Pick<EventCtx, "level" | "incident" | "contacts">): EventForm[] {
  const authority =
    ctx.incident.authorityContact === "Yes" || ctx.contacts.some((c) => (c.type ?? "").startsWith("Authority") || c.type === "Enforcing authority");
  const out: EventForm[] = [];
  for (const def of FORMS) {
    if (def.code === "F13") {
      if (authority) out.push({ def, note: "An enforcing authority made contact" });
      continue;
    }
    if (ctx.level === 3) out.push({ def });
    else if (ctx.level === 2) {
      if (def.code === "F14") out.push({ def, note: "Only if the Technical Director asks" });
      else if (LEVEL_1.includes(def.code) || def.code === "F5") out.push({ def });
    } else if (LEVEL_1.includes(def.code)) out.push({ def, note: SHORT_AT_LEVEL_1[def.code] });
  }
  return out;
}

export function fileNameFor(
  def: FormDef,
  ctx: Pick<EventCtx, "incident">,
  statement?: StatementRow,
  briefing?: DecisionRow,
  action?: ActionRow,
): string {
  const which = statement?.ref ?? briefing?.title ?? action?.ref;
  return `${ctx.incident.ref} ${def.code} ${def.title}${which ? ` ${which}` : ""}.docx`;
}

/** Why a form can't be made for this event right now, or undefined when it can. */
export function formBlock(def: FormDef, ctx: EventCtx): string | undefined {
  if (!def.fill || !def.template) return def.waiting ?? "The app doesn't fill this form yet.";
  if (def.perStatement && ctx.statements === null) return "Only the HSE Lead and the lead investigator can open statements.";
  if (def.perStatement && statementsOf(ctx).length === 0) {
    return ctx.people.length > 0 && needsStatement(ctx).length === 0
      ? "Nobody on this event is marked as needing a statement, so there is no statement form to make."
      : "No statements planned yet. Mark who needs a statement in Stage 3.";
  }
  if (def.perBriefing && briefingsOf(ctx).length === 0) return "No briefing recorded yet. Add one in Stage 4.";
  if (def.perAction && closedActionsOf(ctx).length === 0) return "No action has closed yet. Each closed action gets its own check sheet.";
  return undefined;
}

/** Fills a blank form with the event's saved answers and returns the Word file. */
export async function fillForm(
  def: FormDef,
  template: ArrayBuffer,
  ctx: EventCtx,
  stamp = new Date(),
  statement?: StatementRow,
  briefing?: DecisionRow,
  action?: ActionRow,
): Promise<Uint8Array> {
  if (!def.fill) throw new Error(`Couldn't fill ${def.code}: the app doesn't fill it yet.`);
  const entries = await unzip(template);
  const body = entries.find((e) => e.name === "word/document.xml");
  if (!body) throw new Error(`Couldn't read the blank ${def.code}.`);
  const form = new WordForm(textOf(body));
  def.fill(form, ctx, stamp, statement, briefing, action);
  return zip(
    entries.map((e) => {
      if (e === body) return withText(e, form.toXml());
      // Every page's header carries the register reference (policy E16).
      if (/^word\/header\d*\.xml$/.test(e.name)) {
        const xml = textOf(e);
        const which = statement?.ref ?? action?.ref;
        const ref = which ? `${ctx.incident.ref} ${which}` : ctx.incident.ref;
        const next = xml.replace(/Event ref: _+/g, `Event ref: ${escapeXml(ref)}`);
        return next === xml ? e : withText(e, next);
      }
      return e;
    }),
    stamp,
  );
}

async function loadTemplate(def: FormDef): Promise<ArrayBuffer> {
  if (!def.template) throw new Error(`Couldn't fill ${def.code}: the app doesn't fill it yet.`);
  const response = await fetch(def.template);
  if (!response.ok) throw new Error(`Couldn't load the blank ${def.code}. Try again.`);
  return response.arrayBuffer();
}

function toBlob(bytes: Uint8Array, type: string): Blob {
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type });
}

/** The names of the Word files a form makes for this event. */
export function formFileNames(def: FormDef, ctx: EventCtx): string[] {
  if (formBlock(def, ctx)) return [];
  return scopesOf(def, ctx).map(({ statement, briefing, action }) => fileNameFor(def, ctx, statement, briefing, action));
}

/** Every Word file a form makes for this event: one, or one per statement. */
export async function formFiles(def: FormDef, ctx: EventCtx, stamp: Date): Promise<{ name: string; data: Uint8Array }[]> {
  const block = formBlock(def, ctx);
  if (block) throw new Error(`Couldn't make ${def.code}: ${block}`);
  const template = await loadTemplate(def);
  const files = [];
  for (const { statement, briefing, action } of scopesOf(def, ctx)) {
    files.push({
      name: fileNameFor(def, ctx, statement, briefing, action),
      data: await fillForm(def, template, ctx, stamp, statement, briefing, action),
    });
  }
  return files;
}

/** One form as a Word file, or a zip of one Word file per statement. */
export async function buildForm(def: FormDef, ctx: EventCtx, stamp = new Date()): Promise<{ blob: Blob; name: string }> {
  const files = await formFiles(def, ctx, stamp);
  if (files.length === 1) return { blob: toBlob(files[0].data, DOCX_TYPE), name: files[0].name };
  return { blob: toBlob(await zip(files, stamp), "application/zip"), name: `${ctx.incident.ref} ${def.code} ${def.title}.zip` };
}

/** Every form the app can make for this event, as one zip of Word files. */
export async function buildAllForms(defs: FormDef[], ctx: EventCtx, stamp = new Date()): Promise<Blob> {
  const files = [];
  for (const def of defs) files.push(...(await formFiles(def, ctx, stamp)));
  return toBlob(await zip(files, stamp), "application/zip");
}

/** Hands a file to the browser to save. */
export function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
