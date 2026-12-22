// The event's folder in the Reporting Form Library: making it, reading what is
// in it, and saving photos and filled forms into it. Every call goes through
// the generated SharePoint client; nothing is kept in the browser.
import { SharePointService } from "../../generated";
import type { BlobMetadata, SPBlobMetadataResponse } from "../../generated/models/SharePointModel";
import { logConnectorFailure } from "@/lib/connector-safety";
import { parseInstant } from "@/lib/dates";
import {
  eventFolderPath,
  eventFolderUrl,
  FILE_SECTIONS,
  inLibrary,
  INVESTIGATIONS,
  LIBRARY,
  LIBRARY_ID,
  matchReportFolder,
  MAX_PHOTO_BYTES,
  photosPath,
  reportFolderCandidates,
  safeName,
  sectionFor,
  sectionPath,
  SITE_URL,
  uniqueName,
  urlForPath,
} from "@/lib/event-folder";
import { runLimited } from "@/lib/sp";

export interface FolderFile {
  /** The connector's file identifier, for its content or thumbnail. */
  id: string;
  name: string;
  /** The path in the Quality site. */
  path: string;
  url: string;
  isFolder: boolean;
  modifiedAt?: Date;
  size?: number;
}

function statusOf(error: unknown): number | undefined {
  const status = typeof error === "object" && error !== null ? (error as { status?: unknown }).status : undefined;
  return typeof status === "number" ? status : undefined;
}

function failed(operation: string, error: unknown, message: string): Error {
  logConnectorFailure(operation, "action", error);
  return new Error(message, { cause: error });
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);

function toFile(meta: BlobMetadata | SPBlobMetadataResponse, parent?: string): FolderFile | undefined {
  const id = str(meta.Id);
  const name = str(meta.Name) ?? str(meta.DisplayName);
  if (!id || !name) return undefined;
  const given = str(meta.Path)?.replace(/\/+$/, "");
  const path = given ?? (parent ? `${parent}/${name}` : `/${name}`);
  return {
    id,
    name,
    path,
    url: urlForPath(path),
    isFolder: meta.IsFolder === true,
    modifiedAt: parseInstant(meta.LastModified),
    size: typeof meta.Size === "number" ? meta.Size : undefined,
  };
}

/** The folder at a site path, or undefined when there is none. */
export async function folderAt(path: string): Promise<FolderFile | undefined> {
  const result = await SharePointService.GetFolderMetadataByPath(SITE_URL, path, true);
  if (!result.success) {
    if (statusOf(result.error) === 404) return undefined;
    throw failed("SharePointService.GetFolderMetadataByPath", result.error, "Couldn't read the event's folder in the Reporting Form Library.");
  }
  return result.data ? toFile(result.data, path.split("/").slice(0, -1).join("/")) : undefined;
}

async function listById(id: string, path: string): Promise<FolderFile[]> {
  const result = await SharePointService.ListFolder(SITE_URL, id);
  if (!result.success) {
    throw failed("SharePointService.ListFolder", result.error, "Couldn't read the event's folder in the Reporting Form Library.");
  }
  if (!Array.isArray(result.data)) throw new Error("Couldn't read the event's folder: SharePoint sent something unexpected.");
  return result.data.map((m) => toFile(m, path)).filter((f): f is FolderFile => !!f);
}

/** What is in a folder (one read, no paging), or [] when the folder isn't there yet. */
export async function listFolder(path: string): Promise<FolderFile[]> {
  const folder = await folderAt(path);
  return folder ? listById(folder.id, path) : [];
}

async function makeFolder(path: string): Promise<void> {
  const result = await SharePointService.CreateNewFolder(SITE_URL, LIBRARY_ID, { path: inLibrary(path) });
  if (result.success) return;
  // Someone else made it a moment ago, or SharePoint won't make one that is there: either is fine.
  if (await folderAt(path).catch(() => undefined)) return;
  throw failed("SharePointService.CreateNewFolder", result.error, "Couldn't make the event's folder in the Reporting Form Library.");
}

export interface EventFolder {
  url: string;
  path: string;
  /** The folders made this time, empty when everything was there. */
  made: string[];
}

/**
 * Makes Reporting Form Library > Investigations > the event's reference, with
 * the ten file sections from F1 section 9 and a Photos folder in 03 Evidence.
 * Only what is missing is made, so it is safe to run again.
 */
export async function ensureEventFolder(ref: string): Promise<EventFolder> {
  const base = eventFolderPath(ref);
  // A read that fails counts as "not there": asking for a folder that exists does no harm.
  const top = await folderAt(base).catch(() => undefined);
  const have = new Set<string>();
  let photos = false;
  if (top) {
    for (const f of await listById(top.id, base).catch(() => [])) if (f.isFolder) have.add(f.name.toLowerCase());
    if (have.has(FILE_SECTIONS[2].name.toLowerCase())) photos = !!(await folderAt(photosPath(ref)).catch(() => undefined));
  }
  const wanted = FILE_SECTIONS.filter((s) => !have.has(s.name.toLowerCase()) || (s.no === "03" && !photos)).map((s) =>
    s.no === "03" ? photosPath(ref) : sectionPath(ref, s),
  );
  if (wanted.length > 0) {
    // The first one makes Investigations and the event's folder; the rest go side by side.
    await makeFolder(wanted[0]);
    await runLimited(wanted.slice(1).map((path) => () => makeFolder(path)), 3);
  }
  return { url: eventFolderUrl(ref), path: base, made: wanted };
}

/** Makes the event's folder if needed and records its link on the event (FolderLink). */
export async function makeEventFolder(
  incident: { ref: string; folderLink?: string },
  saveLink: (url: string) => Promise<unknown>,
): Promise<EventFolder> {
  const folder = await ensureEventFolder(incident.ref);
  if (incident.folderLink?.trim() !== folder.url) await saveLink(folder.url);
  return folder;
}

// ---------------------------------------------------------------- files

function asBytes(data: unknown): Uint8Array | undefined {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return undefined;
}

/**
 * The generated client types a file's content as text; the runtime sends
 * bytes as a file, untouched, which is what an upload needs.
 */
const fileBody = (bytes: Uint8Array) => bytes as unknown as string;

/** Adds a new file to a folder. */
export async function createFile(folder: string, name: string, bytes: Uint8Array): Promise<FolderFile> {
  const result = await SharePointService.CreateFile(SITE_URL, folder, name, fileBody(bytes), true);
  if (!result.success) throw failed("SharePointService.CreateFile", result.error, `Couldn't save ${name} in the event's folder.`);
  const file = result.data ? toFile(result.data, folder) : undefined;
  if (!file) throw new Error(`Couldn't confirm ${name} was saved. Open the event's folder to check.`);
  return { ...file, path: `${folder}/${file.name}`, url: urlForPath(`${folder}/${file.name}`) };
}

/** Saves new content over a file already in the folder; SharePoint keeps the earlier version. */
export async function replaceFile(file: FolderFile, bytes: Uint8Array): Promise<FolderFile> {
  const result = await SharePointService.UpdateFile(SITE_URL, file.id, fileBody(bytes));
  if (!result.success) throw failed("SharePointService.UpdateFile", result.error, `Couldn't save ${file.name} in the event's folder.`);
  return { ...file, modifiedAt: parseInstant(result.data?.LastModified) ?? new Date() };
}

/** A file's content. */
export async function fileBytes(file: Pick<FolderFile, "id" | "name">): Promise<Uint8Array> {
  const result = await SharePointService.GetFileContent(SITE_URL, file.id, false);
  if (!result.success) throw failed("SharePointService.GetFileContent", result.error, `Couldn't open ${file.name}.`);
  const bytes = asBytes(result.data);
  if (!bytes) throw new Error(`Couldn't open ${file.name}: SharePoint sent something unexpected.`);
  return bytes;
}

// The connector names its thumbnail sizes; the first spelling it accepts is kept for the session.
const SIZES = ["Medium", "medium", "Large", "large"];
let workingSize: string | undefined;

/** A small picture of a photo, made by SharePoint. */
export async function thumbnailBytes(file: Pick<FolderFile, "id">): Promise<Uint8Array> {
  let last: unknown;
  for (const size of workingSize ? [workingSize] : SIZES) {
    const result = await SharePointService.GetFileThumbnail(SITE_URL, file.id, size);
    if (result.success) {
      const bytes = asBytes(result.data);
      if (bytes && bytes.byteLength > 0) {
        workingSize = size;
        return bytes;
      }
      break;
    }
    last = result.error;
    // A size spelled the way the connector doesn't want is refused; anything else won't change with the spelling.
    const status = statusOf(result.error);
    if (status !== undefined && status !== 400 && status < 500) break;
  }
  throw failed("SharePointService.GetFileThumbnail", last, "Couldn't show this photo.");
}

// ---------------------------------------------------------------- photos

/** Puts a photo in the event's Photos folder, under a name nothing else in it has. */
export async function uploadPhoto(ref: string, name: string, bytes: Uint8Array, taken: Iterable<string>): Promise<FolderFile> {
  if (bytes.byteLength > MAX_PHOTO_BYTES) {
    throw new Error(`Couldn't add ${name}: it is over 25 MB. Put it in the event's folder in SharePoint instead.`);
  }
  return createFile(photosPath(ref), uniqueName(safeName(name), taken), bytes);
}

/** The photos sent with the report, from the folder the Reporting form makes for it. */
export async function reportFolder(report: { rawTitle?: string; title?: string; createdAt?: Date }): Promise<FolderFile | undefined> {
  for (const path of reportFolderCandidates(report)) {
    const folder = await folderAt(path);
    if (folder) return folder;
  }
  // The flow may have tidied the title: look through the library's top folders.
  const names = (await listFolder(`/${LIBRARY}`)).filter((f) => f.isFolder);
  const name = matchReportFolder(
    names.map((f) => f.name).filter((n) => n !== INVESTIGATIONS),
    report,
  );
  return name ? names.find((f) => f.name === name) : undefined;
}

export async function reportFiles(report: { rawTitle?: string; title?: string; createdAt?: Date }): Promise<FolderFile[]> {
  const folder = await reportFolder(report);
  return folder ? listById(folder.id, folder.path) : [];
}

// ---------------------------------------------------------------- forms

export interface FormFile {
  code: string;
  name: string;
  data: Uint8Array;
}

export interface SavedForm {
  code: string;
  name: string;
  section: string;
  file: FolderFile;
  replaced: boolean;
}

/**
 * Saves filled forms in their F1 file sections of the event's folder, which
 * must be made first. A form saved before is replaced, and SharePoint keeps
 * the earlier version in its history.
 */
export async function saveForms(
  ref: string,
  files: FormFile[],
  onProgress: (done: number, total: number) => void = () => undefined,
): Promise<SavedForm[]> {
  const listings = new Map<string, Promise<FolderFile[]>>();
  const saved: SavedForm[] = [];
  let done = 0;
  for (const f of files) {
    const section = sectionFor(f.code);
    if (!section) throw new Error(`Couldn't save ${f.name}: it has no section in the event's folder.`);
    const path = sectionPath(ref, section);
    // What is there decides replace or add; if it can't be read, the form is added.
    if (!listings.has(path)) listings.set(path, listFolder(path).catch(() => []));
    const there = (await listings.get(path))!.find((x) => !x.isFolder && x.name.toLowerCase() === f.name.toLowerCase());
    const file = there ? await replaceFile(there, f.data) : await createFile(path, f.name, f.data);
    saved.push({ code: f.code, name: f.name, section: section.name, file, replaced: !!there });
    done += 1;
    onProgress(done, files.length);
  }
  return saved;
}

/** The files in each section folder the forms go in, by section name. */
export async function sectionFiles(ref: string, sectionNames: string[]): Promise<Record<string, FolderFile[]>> {
  const sections = FILE_SECTIONS.filter((s) => sectionNames.includes(s.name));
  const lists = await runLimited(sections.map((s) => () => listFolder(sectionPath(ref, s))), 4);
  return Object.fromEntries(sections.map((s, i) => [s.name, lists[i].filter((f) => !f.isFolder)]));
}
