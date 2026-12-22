import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CameraIcon, ExternalLinkIcon, ImageIcon, Loader2Icon, PlusIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChoiceButtons, DateTimeField, FieldError, FieldLabel } from "@/components/fields";
import { OfferedList } from "@/components/offered-list";
import { Tone } from "@/components/brand";
import { SubHeading, type StageProps } from "@/components/event/shared";
import { EvidenceDialog } from "@/components/event/evidence-section";
import { formatDateTime } from "@/lib/dates";
import { dateTimeFrom, dateTimeToInstant } from "@/lib/datetime-value";
import {
  copiedFrom,
  deviceOf,
  displayPath,
  eventFolderUrl,
  fileNameOf,
  isEventFolder,
  isImageName,
  MAX_PHOTO_BYTES,
  photoEvidenceFields,
  photoFileName,
  photosPath,
} from "@/lib/event-folder";
import { photoFacts, readPhotoFacts } from "@/lib/exif";
import { fileBytes, listFolder, makeEventFolder, uploadPhoto, type FolderFile } from "@/lib/files";
import { folderKeys, usePhotoFiles, useReportPhotos, useThumbnail } from "@/lib/folder-queries";
import type { EvidenceRow, Report } from "@/lib/model";
import { createEvidence, updateIncident } from "@/lib/mutations";
import { keys } from "@/lib/queries";
import { KIND_PHOTO } from "@/lib/records";
import { safeUrl } from "@/lib/safe-url";
import { saveErrorMessage } from "@/lib/sp";
import { useSuggestions } from "@/lib/suggestions";
import { cn } from "@/lib/utils";

type Source = "upload" | "report" | "folder";

interface Pending {
  key: string;
  /** The name the photo came with. */
  name: string;
  source: Source;
  file?: File;
  bytes?: Uint8Array;
  folderFile?: FolderFile;
  takenAt?: Date;
  takenFrom?: "photo" | "file";
  device?: string;
  takenBy: string;
  description: string;
  direction: string;
  scale?: "Yes" | "No";
  foundWhere?: string;
  copy?: boolean;
  state: "reading" | "ready" | "saving" | "failed";
  error?: string;
  /** Already in the Photos folder from an earlier try: only the register row is left. */
  uploaded?: FolderFile;
  /** The picture shown while it waits, made in this session and let go when it goes. */
  preview?: string;
}

let counter = 0;
const nextKey = () => `p${(counter += 1)}`;

function photoRows(evidence: EvidenceRow[]): EvidenceRow[] {
  return evidence
    .filter((e) => e.kind === KIND_PHOTO)
    .sort((a, b) => (a.collectedAt?.getTime() ?? 0) - (b.collectedAt?.getTime() ?? 0) || a.id - b.id);
}

const linkOf = (row: EvidenceRow) => (typeof row.raw.FileLink === "string" ? row.raw.FileLink : undefined);

/**
 * The place to add photos: they go into the event's folder (03 Evidence >
 * Photos) and onto the F4 photograph register in one step. When and on what
 * each was taken come from the photo; the person adding them is the taker.
 */
export function PhotosDialog({ props, onClose }: { props: StageProps; onClose: () => void }) {
  const { ctx, actor, editable } = props;
  const ref = ctx.incident.ref;
  const queryClient = useQueryClient();
  const uid = useId();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<EvidenceRow | undefined>(undefined);
  const folderMade = isEventFolder(ctx.incident.folderLink, ref);
  const files = usePhotoFiles(ref, folderMade);
  const fromReport = useReportPhotos(ctx.incident.sourceReportId);
  const suggest = useSuggestions();

  const rows = photoRows(ctx.evidence);
  const linked = new Set(rows.map((r) => fileNameOf(linkOf(r))?.toLowerCase()).filter(Boolean));
  const inFolder = (files.data ?? []).filter((f) => !f.isFolder && isImageName(f.name));
  const byName = new Map(inFolder.map((f) => [f.name.toLowerCase(), f]));
  const waiting = new Set(pending.map((p) => p.folderFile?.id).filter(Boolean));
  const loose = inFolder.filter((f) => !linked.has(f.name.toLowerCase()) && !waiting.has(f.id));
  const report = fromReport.data?.report;
  const reportFiles = (fromReport.data?.files ?? []).filter(
    (f) => !inFolder.some((x) => copiedFrom(x.name, f.name)) && !waiting.has(f.id),
  );

  // Every picture made for a waiting photo, so none outlives the dialog.
  const previews = useRef(new Set<string>());
  useEffect(() => {
    const made = previews.current;
    return () => {
      for (const url of made) URL.revokeObjectURL(url);
      made.clear();
    };
  }, []);
  const previewOf = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    previews.current.add(url);
    return url;
  };
  const letGo = (url: string | undefined) => {
    if (url && previews.current.delete(url)) URL.revokeObjectURL(url);
  };

  const update = (key: string, patch: Partial<Pending>) =>
    setPending((prev) => prev.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const remove = (key: string) =>
    setPending((prev) => {
      letGo(prev.find((p) => p.key === key)?.preview);
      return prev.filter((p) => p.key !== key);
    });
  const removeAll = () =>
    setPending((prev) => {
      for (const p of prev) letGo(p.preview);
      return [];
    });

  async function choose(list: FileList | null) {
    const chosen = Array.from(list ?? []).filter((f) => f.type.startsWith("image/") || isImageName(f.name));
    if (input.current) input.current.value = "";
    if (chosen.length === 0) return;
    const added: Pending[] = chosen.map((file) => ({
      key: nextKey(),
      name: file.name || "photo.jpg",
      source: "upload",
      file,
      preview: previewOf(file),
      takenBy: actor.name,
      description: "",
      direction: "",
      state: "reading",
      error: file.size > MAX_PHOTO_BYTES ? "This photo is over 25 MB. Put it in the event's folder in SharePoint instead." : undefined,
    }));
    setPending((prev) => [...prev, ...added]);
    for (const p of added) {
      const facts = await readPhotoFacts(p.file!).catch(() => ({}) as Awaited<ReturnType<typeof readPhotoFacts>>);
      update(p.key, { ...facts, state: p.error ? "failed" : "ready" });
    }
  }

  async function fromFolder(file: FolderFile, source: "report" | "folder", reportRow?: Report) {
    const key = nextKey();
    const sender = reportRow?.submittedBy?.trim();
    setPending((prev) => [
      ...prev,
      {
        key,
        name: file.name,
        source,
        folderFile: file,
        takenBy: source === "report" ? (sender ?? "") : "",
        description: "",
        direction: "",
        foundWhere: source === "report" ? `Sent with the report${sender ? ` by ${sender}` : ""}` : undefined,
        copy: source === "report",
        state: "reading",
      },
    ]);
    try {
      const bytes = await fileBytes(file);
      const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      update(key, { ...photoFacts(bytes, file.modifiedAt), bytes, preview: previewOf(new Blob([copy])), state: "ready" });
    } catch (error) {
      update(key, { state: "failed", error: saveErrorMessage(error) });
    }
  }

  async function saveAll(e: FormEvent) {
    e.preventDefault();
    if (busy || !editable) return;
    const todo = pending.filter((p) => p.state === "ready" || (p.state === "failed" && (p.bytes || p.file || p.folderFile) && !tooBig(p)));
    const blank = todo.filter((p) => !p.description.trim());
    if (blank.length > 0) {
      for (const p of blank) update(p.key, { error: "Say what the photo shows.", state: p.state });
      requestAnimationFrame(() => document.getElementById(`${uid}-${blank[0].key}-what`)?.focus());
      return;
    }
    if (todo.length === 0) return;
    setBusy(true);
    let added = 0;
    try {
      setStatus("Checking the event's folder");
      await makeEventFolder(ctx.incident, (url) => updateIncident(ctx.incident, { FolderLink: url }));
      // Names already in Photos, so a new photo never replaces one; unread, the names come from the register.
      const there = await listFolder(photosPath(ref)).catch(() => [] as FolderFile[]);
      const names = new Set([...there.map((f) => f.name), ...[...linked].filter((n): n is string => !!n)]);
      for (const [i, p] of todo.entries()) {
        setStatus(`Saving photo ${i + 1} of ${todo.length}`);
        update(p.key, { state: "saving", error: undefined });
        let file = p.uploaded ?? (p.source === "folder" ? p.folderFile : undefined);
        try {
          if (!file) {
            const bytes =
              p.bytes ?? (p.file ? new Uint8Array(await p.file.arrayBuffer()) : await fileBytes(p.folderFile!));
            file = await uploadPhoto(ref, photoFileName(p.takenAt, p.name), bytes, names);
            names.add(file.name);
            update(p.key, { uploaded: file });
          }
          await createEvidence(
            ctx.incident,
            photoEvidenceFields(
              ref,
              {
                description: p.description,
                takenBy: p.takenBy,
                takenAt: p.takenAt,
                device: p.device,
                direction: p.direction,
                scale: p.scale,
                foundWhere: p.foundWhere,
                copy: p.copy,
              },
              file.url,
            ),
          );
          added += 1;
          remove(p.key);
        } catch (error) {
          update(p.key, {
            state: "failed",
            error: file
              ? `${saveErrorMessage(error)} The photo is in the folder; save again to put it on the register.`
              : saveErrorMessage(error),
          });
        }
      }
    } catch (error) {
      toast.error(saveErrorMessage(error));
    } finally {
      setStatus("");
      setBusy(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.eventList(ctx.incident.id, "evidence") }),
        queryClient.invalidateQueries({ queryKey: folderKeys.all }),
        queryClient.invalidateQueries({ queryKey: keys.incidents }),
      ]);
    }
    if (added > 0) toast.success(`${added} ${added === 1 ? "photo is" : "photos are"} in the folder and on the photograph register.`);
  }

  const ready = pending.filter((p) => p.state !== "reading").length;
  const folderUrl = folderMade ? eventFolderUrl(ref) : undefined;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-[18px] shadow-xl sm:max-w-3xl">
        <DialogHeader className="text-left">
          <DialogTitle className="font-heading text-[26px]">Photos for {ref}</DialogTitle>
          <DialogDescription className="text-quiet">
            Each photo is saved in the event&apos;s folder, in 03 Evidence &gt; Photos, and goes on the F4 photograph register.
            When it was taken and on what come from the photo itself.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          {editable && (
            <>
              <input
                ref={input}
                id={`${uid}-files`}
                type="file"
                accept="image/*"
                multiple
                tabIndex={-1}
                aria-hidden="true"
                className="sr-only"
                onChange={(e) => void choose(e.target.files)}
              />
              <Button
                type="button"
                disabled={busy}
                onClick={() => input.current?.click()}
                className="h-12 rounded-[10px] px-5 text-base font-semibold"
              >
                <CameraIcon aria-hidden="true" />
                Take or choose photos
              </Button>
            </>
          )}
          {folderUrl && (
            <a
              href={safeUrl(folderUrl)}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 font-semibold text-link underline underline-offset-4"
            >
              Open the event&apos;s folder <ExternalLinkIcon className="size-4" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          )}
        </div>

        {pending.length > 0 && (
          <form onSubmit={saveAll} noValidate className="rounded-[14px] border border-line bg-soft/60 p-3 sm:p-4">
            <h3 className="text-[19px] leading-tight">
              {pending.length} {pending.length === 1 ? "photo" : "photos"} to add
            </h3>
            <p className="mt-0.5 text-sm text-quiet">Say what each one shows. The rest is filled in for you.</p>
            <ul className="mt-3 space-y-3">
              {pending.map((p) => (
                <PendingCard
                  key={p.key}
                  uid={`${uid}-${p.key}`}
                  photo={p}
                  disabled={busy}
                  names={suggest("CollectedBy")}
                  onChange={(patch) => update(p.key, patch)}
                  onRemove={() => remove(p.key)}
                />
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={busy || ready === 0} className="h-11 rounded-[10px] px-5 text-base font-semibold">
                {busy && <Loader2Icon className="animate-spin" aria-hidden="true" />}
                {pending.length === 1 ? "Save the photo" : `Save ${pending.length} photos`}
              </Button>
              <Button type="button" variant="outline" disabled={busy} onClick={removeAll} className="h-11 rounded-[10px] font-semibold">
                Don&apos;t add them
              </Button>
              <span role="status" className="text-sm text-quiet">
                {status}
              </span>
            </div>
          </form>
        )}

        <section aria-labelledby={`${uid}-register`}>
          <SubHeading source="F4 Part C">
            <span id={`${uid}-register`}>Photograph register ({rows.length})</span>
          </SubHeading>
          {rows.length === 0 ? (
            <p className="text-quiet">No photos on the register yet.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {rows.map((row) => (
                <li key={row.id}>
                  <RegisterTile row={row} file={byName.get(fileNameOf(linkOf(row))?.toLowerCase() ?? "")} onOpen={() => setOpen(row)} />
                </li>
              ))}
            </ul>
          )}
          {files.isError && <p className="mt-2 text-sm text-late">Couldn&apos;t read the Photos folder, so the pictures can&apos;t show. The register is up to date.</p>}
        </section>

        {(reportFiles.length > 0 || fromReport.isError) && (
          <section aria-labelledby={`${uid}-report`}>
            <SubHeading source={report ? `From the Reporting form folder for "${report.title ?? `report ${report.id}`}"` : undefined}>
              <span id={`${uid}-report`}>Sent with the report</span>
            </SubHeading>
            {fromReport.isError ? (
              <p className="text-sm text-late">Couldn&apos;t look in the report&apos;s folder for its photos.</p>
            ) : (
              <>
                <p className="mb-3 text-quiet">Not on the register yet. Adding one copies it into the event&apos;s Photos folder; the report&apos;s own copy stays as it is.</p>
                <FolderGrid files={reportFiles} disabled={!editable || busy} onAdd={(f) => void fromFolder(f, "report", report)} />
              </>
            )}
          </section>
        )}

        {loose.length > 0 && (
          <section aria-labelledby={`${uid}-loose`}>
            <SubHeading source={displayPath(photosPath(ref))}>
              <span id={`${uid}-loose`}>In the folder, not on the register</span>
            </SubHeading>
            <FolderGrid files={loose} disabled={!editable || busy} onAdd={(f) => void fromFolder(f, "folder")} />
          </section>
        )}

        {open && <EvidenceDialog props={props} row={open} onClose={() => setOpen(undefined)} />}
      </DialogContent>
    </Dialog>
  );
}

const tooBig = (p: Pending) => (p.file?.size ?? p.bytes?.byteLength ?? 0) > MAX_PHOTO_BYTES;

function Preview({ photo }: { photo: Pending }) {
  return (
    <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-white sm:size-28">
      {photo.preview ? (
        <img src={photo.preview} alt="" className="size-full object-cover" />
      ) : photo.state === "reading" ? (
        <Loader2Icon className="size-6 animate-spin text-quiet" aria-hidden="true" />
      ) : (
        <ImageIcon className="size-7 text-quiet" aria-hidden="true" />
      )}
    </div>
  );
}

function takenLine(p: Pending): string {
  const parts: string[] = [];
  if (p.takenAt) parts.push(`Taken ${formatDateTime(p.takenAt)}${p.takenFrom === "file" ? " (the file's date)" : ""}`);
  else parts.push("When it was taken isn't in the photo");
  if (p.takenBy.trim()) parts.push(`by ${p.takenBy.trim()}`);
  if (p.device) parts.push(`on ${p.device}`);
  return parts.join(" ");
}

function PendingCard({
  uid,
  photo,
  disabled,
  names,
  onChange,
  onRemove,
}: {
  uid: string;
  photo: Pending;
  disabled: boolean;
  names: string[];
  onChange: (patch: Partial<Pending>) => void;
  onRemove: () => void;
}) {
  const reading = photo.state === "reading";
  const saving = photo.state === "saving";
  const [more, setMore] = useState(photo.source !== "upload");
  return (
    <li className="rounded-[12px] border border-line bg-white p-3">
      <div className="flex gap-3">
        <Preview photo={photo} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 text-sm text-quiet">
              <span className="block truncate font-semibold text-ink">{photo.name}</span>
              {reading ? "Reading the photo…" : takenLine(photo)}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={disabled || saving}
              onClick={onRemove}
              aria-label={`Don't add ${photo.name}`}
              className="size-9 shrink-0 rounded-[8px]"
            >
              <XIcon aria-hidden="true" />
            </Button>
          </div>
          <div className="mt-2">
            <FieldLabel htmlFor={`${uid}-what`} needed>
              What it shows
            </FieldLabel>
            <Textarea
              id={`${uid}-what`}
              rows={2}
              value={photo.description}
              disabled={disabled || saving}
              aria-invalid={!!photo.error && !photo.description.trim()}
              aria-describedby={photo.error ? `${uid}-error` : undefined}
              onChange={(e) => onChange({ description: e.target.value, ...(photo.error && !photo.uploaded ? { error: undefined } : {}) })}
              className="rounded-[10px] text-base"
            />
          </div>
        </div>
      </div>
      {!more ? (
        <button
          type="button"
          onClick={() => setMore(true)}
          className="mt-2 text-sm font-semibold text-link underline underline-offset-4"
          aria-expanded={false}
        >
          Change the time or taker, or add direction and scale
        </button>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor={`${uid}-by`}>Taken by</FieldLabel>
            <Input
              id={`${uid}-by`}
              list={`${uid}-by-list`}
              value={photo.takenBy}
              disabled={disabled || saving}
              onChange={(e) => onChange({ takenBy: e.target.value })}
              className="h-11 rounded-[10px] text-base"
            />
            <OfferedList id={`${uid}-by-list`} values={names} />
          </div>
          <div>
            <p id={`${uid}-when-label`} className="mb-1.5 block font-semibold text-ink">
              When it was taken
            </p>
            <DateTimeField
              id={`${uid}-when`}
              labelledBy={`${uid}-when-label`}
              value={dateTimeFrom(photo.takenAt)}
              disabled={disabled || saving}
              onChange={(v) => onChange({ takenAt: dateTimeToInstant(v) ?? photo.takenAt, takenFrom: undefined })}
            />
          </div>
          <div>
            <FieldLabel htmlFor={`${uid}-dir`}>Direction facing or position</FieldLabel>
            <Input
              id={`${uid}-dir`}
              value={photo.direction}
              disabled={disabled || saving}
              onChange={(e) => onChange({ direction: e.target.value })}
              className="h-11 rounded-[10px] text-base"
            />
          </div>
          <div>
            <p className="mb-1.5 font-semibold text-ink">Scale used?</p>
            <ChoiceButtons
              label="Scale used?"
              options={["Yes", "No"]}
              value={photo.scale}
              disabled={disabled || saving}
              onChange={(v) => onChange({ scale: v as "Yes" | "No" })}
            />
          </div>
        </div>
      )}
      <FieldError id={`${uid}-error`}>{photo.error}</FieldError>
      {saving && (
        <p className="mt-1 flex items-center gap-1.5 text-sm text-quiet">
          <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> Saving
        </p>
      )}
    </li>
  );
}

function Thumb({ file, label }: { file?: FolderFile; label: string }) {
  const thumb = useThumbnail(file);
  return (
    <span className="grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-[10px] bg-soft">
      {thumb.url ? (
        <img src={thumb.url} alt={label} className="size-full object-cover" />
      ) : thumb.loading ? (
        <Loader2Icon className="size-5 animate-spin text-quiet" aria-hidden="true" />
      ) : (
        <ImageIcon className="size-7 text-quiet" aria-hidden="true" />
      )}
    </span>
  );
}

function RegisterTile({ row, file, onOpen }: { row: EvidenceRow; file?: FolderFile; onOpen: () => void }) {
  const by = typeof row.raw.CollectedBy === "string" ? row.raw.CollectedBy : undefined;
  const device = deviceOf(typeof row.raw.EvidenceNotes === "string" ? row.raw.EvidenceNotes : undefined);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full w-full flex-col gap-2 rounded-[14px] border border-line bg-white p-2 text-left outline-none hover:border-control-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Thumb file={file} label={`Photo ${row.ref}`} />
      <span className="px-1 pb-1">
        <span className="flex flex-wrap items-center gap-x-2">
          <span className="font-semibold text-ink">{row.ref}</span>
          {row.collectedAt && <span className="text-sm text-quiet">{formatDateTime(row.collectedAt)}</span>}
        </span>
        <span className="mt-0.5 line-clamp-2 block text-sm text-ink">{row.description ?? "No description yet"}</span>
        {(by || device) && <span className="mt-0.5 block truncate text-xs text-quiet">{[by, device].filter(Boolean).join(", ")}</span>}
      </span>
    </button>
  );
}

function FolderGrid({ files, disabled, onAdd }: { files: FolderFile[]; disabled: boolean; onAdd: (file: FolderFile) => void }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {files.map((f) => (
        <li key={f.id} className={cn("flex flex-col gap-2 rounded-[14px] border border-line bg-white p-2")}>
          <Thumb file={f} label={f.name} />
          <span className="truncate px-1 text-sm text-ink">{f.name}</span>
          {f.modifiedAt && (
            <Tone tone="quiet" className="mx-1 self-start">
              {formatDateTime(f.modifiedAt)}
            </Tone>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={() => onAdd(f)}
            aria-label={`Add ${f.name} to the photograph register`}
            className="h-10 rounded-[10px] font-semibold"
          >
            <PlusIcon aria-hidden="true" /> Add to the register
          </Button>
        </li>
      ))}
    </ul>
  );
}
