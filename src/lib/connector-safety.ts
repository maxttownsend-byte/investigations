// Shared connector-safety helpers. Every connector consumer imports these;
// nothing here logs or renders connector-derived values.

type DiagnosticBindingScope = "table" | "action";

export function diagnosticHttpStatus(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isInteger(value)) return undefined;
  return value >= 100 && value <= 599 ? value : undefined;
}

export function logConnectorFailure(
  operation: string,
  bindingScope: DiagnosticBindingScope,
  error: unknown,
): void {
  const fields =
    typeof error === "object" && error !== null
      ? (error as Record<string, unknown>)
      : {};
  console.error("connector operation failed", {
    operation,
    bindingScope,
    status: diagnosticHttpStatus(fields.status),
  });
}

export function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "Not set";
  if (typeof value === "string") return value.trim() || "Not set";
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "Unavailable";
}

export function optionalProtocolString(
  value: unknown,
  fieldName: string,
): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value !== "string") {
    throw new Error(`invalid ${fieldName}`);
  }
  if (value.trim() === "") return undefined;
  return value;
}

export function escapeODataStringLiteral(value: string): string {
  return value.replaceAll("'", "''");
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function calendarDay(value: unknown): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error("invalid date-only value");
    const utc = value.getTime() % 86_400_000 === 0;
    const [y, m, d] = utc
      ? [value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()]
      : [value.getFullYear(), value.getMonth(), value.getDate()];
    return `${pad(y, 4)}-${pad(m + 1)}-${pad(d)}`;
  }
  if (typeof value !== "string") throw new Error("invalid date-only value");
  const p = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?Z?)?$/.exec(value);
  const day = p ? `${p[1]}-${p[2]}-${p[3]}` : "";
  const check = new Date(0);
  if (p) check.setUTCFullYear(+p[1], +p[2] - 1, +p[3]);
  if (!p || calendarDay(check) !== day) throw new Error("invalid date-only value");
  return day;
}
