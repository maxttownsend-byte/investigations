// What a photo says about itself: when it was taken and on what. Phones write
// this into the JPEG (EXIF), so the photograph register never asks for it.
import { londonToInstant } from "@/lib/dates";

export interface ExifFacts {
  dateTimeOriginal?: string;
  dateTimeDigitized?: string;
  dateTime?: string;
  offsetTimeOriginal?: string;
  make?: string;
  model?: string;
}

const IFD0_TAGS: Record<number, keyof ExifFacts> = { 0x010f: "make", 0x0110: "model", 0x0132: "dateTime" };
const EXIF_TAGS: Record<number, keyof ExifFacts> = {
  0x9003: "dateTimeOriginal",
  0x9004: "dateTimeDigitized",
  0x9011: "offsetTimeOriginal",
};
const ASCII = 2;
const LONG = 4;
const IFD = 13;

function ascii(view: DataView, at: number, length: number): string | undefined {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    const c = view.getUint8(at + i);
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  const t = out.trim();
  return t || undefined;
}

function readTiff(view: DataView, start: number, end: number): ExifFacts | undefined {
  if (start + 8 > end) return undefined;
  const order = view.getUint16(start);
  const little = order === 0x4949;
  if (!little && order !== 0x4d4d) return undefined;
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);
  if (u16(start + 2) !== 42) return undefined;
  const facts: ExifFacts = {};

  const readIfd = (at: number, wanted: Record<number, keyof ExifFacts>): number | undefined => {
    if (at < start || at + 2 > end) return undefined;
    const count = u16(at);
    let pointer: number | undefined;
    for (let i = 0; i < count; i += 1) {
      const entry = at + 2 + i * 12;
      if (entry + 12 > end) break;
      const tag = u16(entry);
      const type = u16(entry + 2);
      const n = u32(entry + 4);
      if (tag === 0x8769 && (type === LONG || type === IFD)) pointer = start + u32(entry + 8);
      const key = wanted[tag];
      if (key && type === ASCII && n > 0 && n < 256) {
        const dataAt = n <= 4 ? entry + 8 : start + u32(entry + 8);
        if (dataAt >= start && dataAt + n <= end) facts[key] = ascii(view, dataAt, n);
      }
    }
    return pointer;
  };

  const exifAt = readIfd(start + u32(start + 4), IFD0_TAGS);
  if (exifAt !== undefined) readIfd(exifAt, EXIF_TAGS);
  return facts;
}

/** The EXIF facts in a JPEG's first segments, or undefined when it has none. */
export function readExif(bytes: Uint8Array): ExifFacts | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return undefined;
  let at = 2;
  while (at + 4 <= view.byteLength) {
    if (view.getUint8(at) !== 0xff) return undefined;
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // The image data starts, or the file ends: no EXIF came before it.
    if (marker === 0xda || marker === 0xd9) return undefined;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    const length = view.getUint16(at + 2);
    if (length < 2) return undefined;
    const isExif =
      marker === 0xe1 &&
      at + 10 <= view.byteLength &&
      ascii(view, at + 4, 4) === "Exif" &&
      view.getUint8(at + 8) === 0 &&
      view.getUint8(at + 9) === 0;
    if (isExif) return readTiff(view, at + 10, Math.min(view.byteLength, at + 2 + length));
    at += 2 + length;
  }
  return undefined;
}

const STAMP = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/;
const OFFSET = /^([+-])(\d{2}):(\d{2})$/;

/**
 * When the photo was taken. EXIF keeps the camera's clock time; with no
 * offset written, that is UK time, as the company's phones are set.
 */
export function takenAtOf(facts: ExifFacts | undefined, now: Date = new Date()): Date | undefined {
  const stamp = facts?.dateTimeOriginal ?? facts?.dateTimeDigitized ?? facts?.dateTime;
  const m = stamp ? STAMP.exec(stamp) : null;
  if (!m) return undefined;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  if (y < 1990 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return undefined;
  let instant: Date | undefined;
  const offset = facts?.offsetTimeOriginal ? OFFSET.exec(facts.offsetTimeOriginal) : null;
  if (offset) {
    const sign = offset[1] === "-" ? -1 : 1;
    const minutes = sign * (Number(offset[2]) * 60 + Number(offset[3]));
    instant = new Date(Date.UTC(y, mo - 1, d, h, mi, s) - minutes * 60_000);
  } else {
    const day = `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const wall = londonToInstant(day, `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`);
    instant = wall ? new Date(wall.getTime() + s * 1000) : undefined;
  }
  // A camera clock set wrong says the photo is from the future: don't believe it.
  if (!instant || instant.getTime() > now.getTime() + 24 * 60 * 60 * 1000) return undefined;
  return instant;
}

/** "Apple iPhone 13": the maker once, then the model. */
export function deviceName(facts: ExifFacts | undefined): string | undefined {
  const make = facts?.make?.trim();
  const model = facts?.model?.trim();
  if (!make && !model) return undefined;
  if (!make) return model;
  if (!model) return make;
  return model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`;
}

export interface PhotoFacts {
  takenAt?: Date;
  /** Where the time came from: the photo itself, or only the file's date. */
  takenFrom?: "photo" | "file";
  device?: string;
}

/** The time and device from a photo's bytes, else the file's own date. */
export function photoFacts(bytes: Uint8Array, fileDate?: Date, now: Date = new Date()): PhotoFacts {
  const exif = readExif(bytes);
  const takenAt = takenAtOf(exif, now);
  if (takenAt) return { takenAt, takenFrom: "photo", device: deviceName(exif) };
  const usable = fileDate && !Number.isNaN(fileDate.getTime()) && fileDate.getTime() <= now.getTime() + 60_000;
  return { takenAt: usable ? fileDate : undefined, takenFrom: usable ? "file" : undefined, device: deviceName(exif) };
}

/** The first part of a file is enough: EXIF sits before the picture. */
export async function readPhotoFacts(file: Blob & { lastModified?: number }): Promise<PhotoFacts> {
  const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  const fileDate = typeof file.lastModified === "number" && file.lastModified > 0 ? new Date(file.lastModified) : undefined;
  return photoFacts(head, fileDate);
}
