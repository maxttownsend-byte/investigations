// Where an event's files live. The spec: "Other files go in Reporting Form
// Library > Investigations, with one folder per event", named by reference,
// with the ten file sections from F1 section 9. This module is the naming and
// paths only; the SharePoint calls are in files.ts.
import { londonDayKey, londonTime, toSharePointInstant } from "@/lib/dates";
import { KIND_PHOTO, STATUS_HELD } from "@/lib/records";

export const SITE_URL = "https://contoso.sharepoint.com/sites/Quality";
/** The Reporting Form Library: its list id, and its folder name in the site. */
export const LIBRARY_ID = "c7f89fe8-e79f-a066-1ecc-927b0ec29510";
export const LIBRARY = "Reporting Form Library";
export const INVESTIGATIONS = "Investigations";
export const PHOTOS = "Photos";
/** Larger photos are added in SharePoint itself. */
export const MAX_PHOTO_BYTES = 25 * 1024 * 1024;

export interface FileSection {
  no: string;
  /** The folder name: the number and the section title, as F1 prints them. */
  name: string;
  /** F1's "Contents" column. */
  contents: string;
  /** The forms saved in this section. */
  forms: string[];
}

/** F1 section 9, "Investigation file index". */
export const FILE_SECTIONS: readonly FileSection[] = [
  { no: "01", name: "01 Report and register", contents: "F0, register entry, classification (F1)", forms: ["F1"] },
  { no: "02", name: "02 Scope and team", contents: "F2, appointment letters, access arrangements", forms: ["F2"] },
  {
    no: "03",
    name: "03 Evidence",
    contents: "F3 preservation instruction, F4 evidence log, photographs, documents, data",
    forms: ["F3", "F4"],
  },
  { no: "04", name: "04 Statements", contents: "F5 plans, F6 statements, interview notes (kept securely)", forms: ["F5", "F6"] },
  { no: "05", name: "05 Timeline and analysis", contents: "F7, F8, working papers, causal trees", forms: ["F7", "F8"] },
  { no: "06", name: "06 Actions", contents: "F9 action log, resourcing approvals", forms: ["F9"] },
  { no: "07", name: "07 Report", contents: "F10 drafts, comments, final, sign-off", forms: ["F10"] },
  { no: "08", name: "08 Communication", contents: "F11, client, insurer and Board correspondence", forms: ["F11", "F14"] },
  { no: "09", name: "09 Authorities", contents: "F13 and everything given to or received from authorities", forms: ["F13"] },
  { no: "10", name: "10 Effectiveness and close", contents: "F12, F15, closure record", forms: ["F12", "F15"] },
];

export const EVIDENCE_SECTION = FILE_SECTIONS[2];

/**
 * Forms the app never saves in the folder: F5 and F6 are made from the
 * restricted statements, and the folder is shared more widely than they are.
 * Signed statements go in INV_StatementFiles.
 */
export const KEPT_OUT_OF_FOLDER: readonly string[] = ["F5", "F6"];

export function sectionFor(code: string): FileSection | undefined {
  return FILE_SECTIONS.find((s) => s.forms.includes(code));
}

const NOT_IN_NAMES = '"*:<>?/\\|#%~&{}';

/** A name SharePoint accepts for a file or folder, from text people typed. */
export function safeName(text: string, max = 120): string {
  const cleaned = Array.from(text, (ch) => (ch.charCodeAt(0) < 32 || NOT_IN_NAMES.includes(ch) ? "-" : ch))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "");
  return cleaned.slice(0, max).trim() || "file";
}

/** "/Reporting Form Library/Investigations/INC-011": a path in the Quality site. */
export function eventFolderPath(ref: string): string {
  return `/${LIBRARY}/${INVESTIGATIONS}/${safeName(ref)}`;
}

export function sectionPath(ref: string, section: FileSection): string {
  return `${eventFolderPath(ref)}/${section.name}`;
}

export function photosPath(ref: string): string {
  return `${sectionPath(ref, EVIDENCE_SECTION)}/${PHOTOS}`;
}

/** A site path inside the library, as the library sees it ("Investigations/INC-011/01 …"). */
export function inLibrary(path: string): string {
  return path.replace(new RegExp(`^/?${LIBRARY}/?`), "");
}

/** The web address of a path in the Quality site. */
export function urlForPath(path: string): string {
  const segments = path.split("/").filter(Boolean).map((s) => encodeURIComponent(s));
  return `${SITE_URL}/${segments.join("/")}`;
}

export function eventFolderUrl(ref: string): string {
  return urlForPath(eventFolderPath(ref));
}

/** "Reporting Form Library > Investigations > INC-011 > 03 Evidence": how a path reads on paper. */
export function displayPath(path: string): string {
  return path.split("/").filter(Boolean).join(" > ");
}

/** The site path a Quality site link points at, or undefined for any other link. */
export function pathFromUrl(url: string | undefined): string | undefined {
  const t = url?.trim();
  if (!t || !t.toLowerCase().startsWith(`${SITE_URL.toLowerCase()}/`)) return undefined;
  const rest = t.slice(SITE_URL.length).split(/[?#]/)[0];
  try {
    return rest
      .split("/")
      .filter(Boolean)
      .map((s) => decodeURIComponent(s))
      .reduce((p, s) => `${p}/${s}`, "");
  } catch {
    return undefined;
  }
}

/** The last part of a link or path: the file's name. */
export function fileNameOf(urlOrPath: string | undefined): string | undefined {
  if (!urlOrPath) return undefined;
  const path = pathFromUrl(urlOrPath) ?? urlOrPath;
  const last = path.split(/[?#]/)[0].split("/").filter(Boolean).pop();
  if (!last) return undefined;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** Is this the folder the app makes for the event? */
export function isEventFolder(link: string | undefined, ref: string): boolean {
  const path = pathFromUrl(link);
  return !!path && path.toLowerCase() === eventFolderPath(ref).toLowerCase();
}

/** The web address of a saved Word file: opens it in Word in the browser. */
export function openUrl(url: string, name: string): string {
  return /\.(docx|xlsx|pptx)$/i.test(name) ? `${url}?web=1` : url;
}

export function isImageName(name: string | undefined): boolean {
  return !!name && /\.(jpe?g|png|gif|heic|heif|webp|bmp|tiff?)$/i.test(name);
}

function utcDayKey(instant: Date): string {
  return instant.toISOString().slice(0, 10);
}

const fold = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * The folders the Reporting form's own flow may have made for a report,
 * "<title>_<yyyy-mm-dd>", most likely first. Its title is used as typed,
 * trailing space and all.
 */
export function reportFolderCandidates(report: { rawTitle?: string; title?: string; createdAt?: Date }): string[] {
  if (!report.createdAt) return [];
  const titles = [report.rawTitle, report.title].filter((t): t is string => !!t && !!t.trim());
  const days = [utcDayKey(report.createdAt), londonDayKey(report.createdAt)];
  const out: string[] = [];
  for (const t of titles) for (const d of days) if (!t.includes("/")) out.push(`/${LIBRARY}/${t}_${d}`);
  return [...new Set(out)];
}

/** Picks the report's folder from the library's top-level folder names. */
export function matchReportFolder(names: string[], report: { title?: string; createdAt?: Date }): string | undefined {
  if (!report.createdAt || !fold(report.title)) return undefined;
  const days = new Set([utcDayKey(report.createdAt), londonDayKey(report.createdAt)]);
  return names.find((name) => {
    const m = /^(.*)_(\d{4}-\d{2}-\d{2})$/.exec(name);
    return !!m && days.has(m[2]) && fold(m[1]) === fold(report.title);
  });
}

// ---------------------------------------------------------------- photos

function extensionOf(name: string): string {
  const m = /(\.[a-z0-9]{1,5})$/i.exec(name);
  return m ? m[1].toLowerCase() : "";
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * A photo's name in the folder: when it was taken, then the name it came
 * with ("2026-12-16 14.32.05 IMG_2034.jpg"), so the folder reads in order.
 */
export function photoFileName(takenAt: Date | undefined, original: string): string {
  const ext = extensionOf(original) || ".jpg";
  const base = safeName(original.slice(0, original.length - extensionOf(original).length) || "photo", 80);
  const stamp = takenAt
    ? `${londonDayKey(takenAt)} ${londonTime(takenAt).replace(":", ".")}.${pad(takenAt.getUTCSeconds())}`
    : "";
  return `${safeName(`${stamp} ${base}`)}${ext}`;
}

/** The name, or the name with (2), (3)… when one like it is already in the folder. */
export function uniqueName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const ext = extensionOf(name);
  const base = name.slice(0, name.length - ext.length);
  for (let i = 2; i < 1000; i += 1) {
    const next = `${base} (${i})${ext}`;
    if (!used.has(next.toLowerCase())) return next;
  }
  return `${base} (${Date.now()})${ext}`;
}

/** Was this folder copy made from that original (its name ends with the original's)? */
export function copiedFrom(copy: string, original: string): boolean {
  const c = copy.toLowerCase();
  const o = photoFileName(undefined, original).toLowerCase();
  const ext = extensionOf(o);
  const stem = o.slice(0, o.length - ext.length);
  return c === o || c.endsWith(` ${o}`) || new RegExp(`(^| )${escapeRegExp(stem)} \\(\\d+\\)${escapeRegExp(ext)}$`).test(c);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const DEVICE_NOTE = /^Device: (.+)$/m;

/** The phone or camera a photo row says it was taken on. */
export function deviceOf(notes: string | undefined): string | undefined {
  return notes ? DEVICE_NOTE.exec(notes)?.[1]?.trim() || undefined : undefined;
}

export interface PhotoRecord {
  description: string;
  takenBy: string;
  takenAt?: Date;
  device?: string;
  direction?: string;
  scale?: "Yes" | "No";
  /** Where the photo came from, when not the person adding it ("Sent with the report by …"). */
  foundWhere?: string;
  /** A copy of a file kept elsewhere, such as the report's own folder. */
  copy?: boolean;
}

/** The F4 photograph register row for a photo saved in the event's Photos folder. */
export function photoEvidenceFields(ref: string, photo: PhotoRecord, fileUrl: string): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    Category: { Value: "PS Position" },
    ItemKind: { Value: KIND_PHOTO },
    ItemDescription: photo.description.trim(),
    OriginalOrCopy: { Value: photo.copy ? "Copy" : "Original" },
    StoredWhere: displayPath(photosPath(ref)),
    EvidenceStatus: { Value: STATUS_HELD },
    FileLink: fileUrl,
  };
  if (photo.takenBy.trim()) fields.CollectedBy = photo.takenBy.trim();
  if (photo.takenAt) fields.CollectedAt = toSharePointInstant(photo.takenAt);
  if (photo.direction?.trim()) fields.DirectionFacing = photo.direction.trim();
  if (photo.scale) fields.ScaleUsed = { Value: photo.scale };
  if (photo.foundWhere?.trim()) fields.FoundWhere = photo.foundWhere.trim();
  if (photo.device?.trim()) fields.EvidenceNotes = `Device: ${photo.device.trim()}`;
  return fields;
}
