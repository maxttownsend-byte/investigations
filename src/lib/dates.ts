// Dates for the investigation records. Everything is shown and counted in
// London time: UK dates ("16 Dec 2026"), 24-hour clock, and working days that
// skip weekends and the bank holidays held in INV_Library.

export type DayKey = string; // YYYY-MM-DD, a London calendar day

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const LONDON = "Europe/London";

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: LONDON,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

interface LondonParts {
  y: number;
  m: number;
  d: number;
  hh: number;
  mi: number;
  ss: number;
}

function londonParts(instant: Date): LondonParts {
  const parts = partsFormatter.formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? NaN);
  let hh = get("hour");
  if (hh === 24) hh = 0;
  return { y: get("year"), m: get("month"), d: get("day"), hh, mi: get("minute"), ss: get("second") };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

export function keyOf(y: number, m: number, d: number): DayKey {
  return `${String(y).padStart(4, "0")}-${pad2(m)}-${pad2(d)}`;
}

// Calendar arithmetic on day numbers (days since 1 Jan 1970), so no Date
// object's time zone can move a day.
function dayNumber(y: number, m: number, d: number): number {
  const yy = y - (m <= 2 ? 1 : 0);
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function fromDayNumber(n: number): { y: number; m: number; d: number } {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return { y: yoe + era * 400 + (m <= 2 ? 1 : 0), m, d };
}

export function isDayKey(value: unknown): value is DayKey {
  if (typeof value !== "string") return false;
  const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!p) return false;
  const back = fromDayNumber(dayNumber(+p[1], +p[2], +p[3]));
  return back.y === +p[1] && back.m === +p[2] && back.d === +p[3];
}

function parts(key: DayKey) {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m, d };
}

function keyNumber(key: DayKey): number {
  const { y, m, d } = parts(key);
  return dayNumber(y, m, d);
}

export function londonDayKey(instant: Date): DayKey {
  const p = londonParts(instant);
  return keyOf(p.y, p.m, p.d);
}

export function londonTime(instant: Date): string {
  const p = londonParts(instant);
  return `${pad2(p.hh)}:${pad2(p.mi)}`;
}

export function todayKey(now: Date = new Date()): DayKey {
  return londonDayKey(now);
}

export function addDays(key: DayKey, n: number): DayKey {
  const { y, m, d } = fromDayNumber(keyNumber(key) + n);
  return keyOf(y, m, d);
}

/** The same day n calendar months on, or the month's last day when it is shorter. */
export function addMonths(key: DayKey, n: number): DayKey {
  const { y, m, d } = parts(key);
  const month = m - 1 + n;
  const year = y + Math.floor(month / 12);
  const mm = (((month % 12) + 12) % 12) + 1;
  const last = [31, (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mm - 1];
  return keyOf(year, mm, Math.min(d, last));
}

/** Calendar days from `from` to `to` (positive when `to` is later). */
export function dayDiff(from: DayKey, to: DayKey): number {
  return keyNumber(to) - keyNumber(from);
}

export function isWorkingDay(key: DayKey, holidays: ReadonlySet<DayKey>): boolean {
  // Day 0 (1 Jan 1970) was a Thursday; 0 = Sunday, 6 = Saturday.
  const weekday = (((keyNumber(key) + 4) % 7) + 7) % 7;
  return weekday !== 0 && weekday !== 6 && !holidays.has(key);
}

/** The reported day is day 0; each later working day counts one. */
export function addWorkingDays(start: DayKey, n: number, holidays: ReadonlySet<DayKey>): DayKey {
  let key = start;
  let counted = 0;
  while (counted < n) {
    key = addDays(key, 1);
    if (isWorkingDay(key, holidays)) counted += 1;
  }
  return key;
}

export function formatDay(key: DayKey): string {
  const { y, m, d } = parts(key);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function formatDayShort(key: DayKey): string {
  const { m, d } = parts(key);
  return `${d} ${MONTHS[m - 1]}`;
}

export function formatDateTime(instant: Date): string {
  return `${formatDay(londonDayKey(instant))} ${londonTime(instant)}`;
}

function londonOffsetMs(instant: Date): number {
  const p = londonParts(instant);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mi, p.ss);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

export const TIME_PATTERN = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** A London wall-clock day and time ("09:30") as an instant. */
export function londonToInstant(key: DayKey, hhmm: string): Date | undefined {
  const t = TIME_PATTERN.exec(hhmm.trim());
  if (!t || !isDayKey(key)) return undefined;
  const { y, m, d } = parts(key);
  const wall = Date.UTC(y, m - 1, d, Number(t[1]), Number(t[2]));
  const first = wall - londonOffsetMs(new Date(wall));
  const second = wall - londonOffsetMs(new Date(first));
  return new Date(second);
}

/** ISO text for a SharePoint date-and-time column, whole seconds. */
export function toSharePointInstant(instant: Date): string {
  return new Date(Math.floor(instant.getTime() / 1000) * 1000).toISOString();
}

export function parseInstant(value: unknown): Date | undefined {
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const t = Date.parse(value);
  return Number.isNaN(t) ? undefined : new Date(t);
}

/** A SharePoint date-only value as its London calendar day. */
export function parseDayValue(value: unknown): DayKey | undefined {
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const text = value.trim();
  if (isDayKey(text)) return text;
  const midnight = /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.0+)?Z?$/.exec(text);
  if (midnight && isDayKey(midnight[1])) return midnight[1];
  const instant = parseInstant(text);
  return instant ? londonDayKey(instant) : undefined;
}

export function plural(n: number, word: string, many?: string): string {
  return `${n} ${n === 1 ? word : (many ?? `${word}s`)}`;
}
