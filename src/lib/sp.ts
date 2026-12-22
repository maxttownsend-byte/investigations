// Reading and writing the INV_ lists through the generated SharePoint clients.
// Reads follow the connector's continuation token; every write is checked
// against the row SharePoint sends back before the app calls it saved.
import type { IOperationResult } from "@microsoft/managed-apps/data";
import type { IGetAllOptions } from "../../generated/models/CommonModels";
import { logConnectorFailure } from "@/lib/connector-safety";
import { isConnectorPolicyBlock, connectorErrorMessage } from "@/lib/connector-error";
import { parseDayValue, parseInstant, isDayKey } from "@/lib/dates";

type Continuation =
  | { kind: "none" }
  | { kind: "available"; cursor: string }
  | { kind: "invalid" };

function continuationOf(value: unknown): Continuation {
  if (value === null || value === undefined || value === "") return { kind: "none" };
  if (typeof value !== "string" || !/\S/.test(value)) return { kind: "invalid" };
  return { kind: "available", cursor: value };
}

export class IncompleteReadError extends Error {
  constructor(readonly listName: string) {
    super(`Couldn't read every row of ${listName}.`);
  }
}

/**
 * Reads every row the filter selects. The app's rules (deadlines, the
 * question bank, an event's records) need the whole set, so this follows the
 * continuation token until SharePoint says there is no more, up to `maxPages`.
 */
export async function readAll<Row>(
  listName: string,
  operation: string,
  getAll: (options: IGetAllOptions) => Promise<IOperationResult<Row[]>>,
  filter?: string,
  maxPages = 60,
): Promise<Row[]> {
  const rows: Row[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await getAll({ ...(filter ? { filter } : {}), ...(cursor ? { skipToken: cursor } : {}) });
    if (!result.success) {
      logConnectorFailure(operation, "table", result.error);
      throw result.error;
    }
    if (!Array.isArray(result.data)) throw new Error("Invalid connector row collection.");
    rows.push(...result.data);
    const next = continuationOf(result.skipToken);
    if (next.kind === "none") return rows;
    if (next.kind === "invalid") throw new IncompleteReadError(listName);
    cursor = next.cursor;
  }
  throw new IncompleteReadError(listName);
}

export class SaveError extends Error {
  constructor(
    message: string,
    readonly kind: "connector" | "mismatch" | "unconfirmed",
    readonly fields: string[] = [],
    readonly connectorError?: unknown,
  ) {
    super(message);
  }
}

export function saveErrorMessage(error: unknown): string {
  if (error instanceof SaveError) {
    if (error.kind === "connector") {
      if (isConnectorPolicyBlock(error.connectorError)) {
        return connectorErrorMessage(error.connectorError, "SharePoint");
      }
      return "SharePoint didn't accept the change. Nothing was saved. Try again.";
    }
    if (error.kind === "mismatch") {
      return `SharePoint accepted the change but didn't store ${error.fields.join(", ")}. Try again.`;
    }
    return "Saved, but SharePoint didn't send the row back to confirm it. Refresh to check.";
  }
  if (isConnectorPolicyBlock(error)) return connectorErrorMessage(error, "SharePoint");
  if (error instanceof Error && error.message.startsWith("Couldn't")) return error.message;
  return "Something went wrong while saving. Try again.";
}

function normaliseText(value: string): string {
  return value.replace(/\r\n/g, "\n").trim();
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  if (typeof value === "object" && "Value" in (value as object)) {
    return isEmpty((value as { Value?: unknown }).Value);
  }
  return false;
}

type Mismatch = "dropped" | "changed";

function compareField(sent: unknown, read: unknown): Mismatch | undefined {
  if (sent === undefined) return undefined;
  if (isEmpty(sent)) return isEmpty(read) ? undefined : "changed";
  if (isEmpty(read)) return "dropped";
  if (typeof sent === "number") {
    const back = typeof read === "number" ? read : Number(read);
    return back === sent ? undefined : "changed";
  }
  if (typeof sent === "object" && sent !== null && "Value" in sent) {
    const want = (sent as { Value: unknown }).Value;
    const got = typeof read === "object" && read !== null && "Value" in read
      ? (read as { Value: unknown }).Value
      : read;
    return got === want ? undefined : "changed";
  }
  if (typeof sent === "string") {
    if (isDayKey(sent)) return parseDayValue(read) === sent ? undefined : "changed";
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(sent)) {
      const a = parseInstant(sent);
      const b = parseInstant(read);
      if (!a || !b) return "changed";
      return Math.abs(a.getTime() - b.getTime()) < 1000 ? undefined : "changed";
    }
    if (typeof read !== "string") return "changed";
    return normaliseText(read) === normaliseText(sent) ? undefined : "changed";
  }
  return undefined;
}

function verify(operation: string, sent: Record<string, unknown>, read: unknown): void {
  const back = (read ?? {}) as Record<string, unknown>;
  const problems: { field: string; kind: Mismatch }[] = [];
  for (const [field, value] of Object.entries(sent)) {
    const kind = compareField(value, back[field]);
    if (kind) problems.push({ field, kind });
  }
  if (problems.length > 0) {
    // Field names and mismatch kinds only: the values can be personal data.
    console.error("SharePoint write did not store every field", {
      operation,
      problems,
    });
    throw new SaveError("mismatch", "mismatch", problems.map((p) => p.field));
  }
}

export async function createChecked<Write extends object, Read extends { ID?: number }>(
  operation: string,
  create: (record: Write) => Promise<IOperationResult<Read>>,
  record: Write,
): Promise<Read & { ID: number }> {
  const result = await create(record);
  if (!result.success) {
    logConnectorFailure(operation, "table", result.error);
    throw new SaveError("connector", "connector", [], result.error);
  }
  if (!result.data || typeof result.data.ID !== "number") {
    throw new SaveError("unconfirmed", "unconfirmed");
  }
  verify(operation, record as Record<string, unknown>, result.data);
  return result.data as Read & { ID: number };
}

export async function updateChecked<Write extends object, Read>(
  operation: string,
  update: (id: string, changed: Partial<Write>) => Promise<IOperationResult<Read>>,
  id: number,
  changed: Partial<Write>,
): Promise<Read | undefined> {
  const result = await update(String(id), changed);
  if (!result.success) {
    logConnectorFailure(operation, "table", result.error);
    throw new SaveError("connector", "connector", [], result.error);
  }
  if (!result.data) throw new SaveError("unconfirmed", "unconfirmed");
  verify(operation, changed as Record<string, unknown>, result.data);
  return result.data;
}

/** Runs async jobs a few at a time, in order of the list. */
export async function runLimited<T>(jobs: (() => Promise<T>)[], limit = 4): Promise<T[]> {
  const results: T[] = new Array(jobs.length);
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const index = next;
      next += 1;
      results[index] = await jobs[index]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, () => worker()));
  return results;
}
