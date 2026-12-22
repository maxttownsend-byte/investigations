import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DownloadIcon, ExternalLinkIcon, FileTextIcon, FolderUpIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tone } from "@/components/brand";
import { type EventCtx } from "@/lib/rules";
import {
  buildAllForms,
  buildForm,
  completeness,
  formBlock,
  formFileNames,
  formFiles,
  formsForEvent,
  saveFile,
  scopeCount,
  scopeNoun,
  type FormDef,
} from "@/lib/forms/forms";
import { eventFolderUrl, isEventFolder, KEPT_OUT_OF_FOLDER, openUrl, sectionFor } from "@/lib/event-folder";
import { makeEventFolder, saveForms, type FolderFile, type FormFile } from "@/lib/files";
import { folderKeys, useSectionFiles } from "@/lib/folder-queries";
import { updateIncident } from "@/lib/mutations";
import { keys } from "@/lib/queries";
import { formatDateTime } from "@/lib/dates";
import { safeUrl } from "@/lib/safe-url";
import { saveErrorMessage } from "@/lib/sp";

function problem(error: unknown): string {
  return error instanceof Error && error.message.startsWith("Couldn't")
    ? error.message
    : "Couldn't make the Word file. Try again.";
}

/** Where a form's files are in the event's folder, from a read of its section folder. */
function inFolder(def: FormDef, ctx: EventCtx, files: Record<string, FolderFile[]> | undefined): FolderFile[] {
  const section = sectionFor(def.code);
  if (!files || !section) return [];
  const names = new Set(formFileNames(def, ctx).map((n) => n.toLowerCase()));
  return (files[section.name] ?? []).filter((f) => names.has(f.name.toLowerCase()));
}

/** The forms policy E16 asks for at the event's level, filled from what is saved. */
export function FormsDialog({ ctx, canSave = false, onClose }: { ctx: EventCtx; canSave?: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const forms = formsForEvent(ctx);
  const ready = forms.filter((f) => !formBlock(f.def, ctx)).map((f) => f.def);
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [progress, setProgress] = useState("");
  const ref = ctx.incident.ref;
  const folderMade = isEventFolder(ctx.incident.folderLink, ref);
  const folder = folderMade ? eventFolderUrl(ref) : undefined;
  // F5 and F6 come from the restricted statements, so they stay out of the shared folder.
  const savable = ready.filter((d) => !KEPT_OUT_OF_FOLDER.includes(d.code) && sectionFor(d.code));
  const sectionNames = [...new Set(forms.map((f) => sectionFor(f.def.code)?.name).filter((n): n is string => !!n))];
  const saved = useSectionFiles(ref, sectionNames, folderMade);

  async function saveAllToFolder() {
    if (busy || !canSave) return;
    setBusy("folder");
    setProgress("Filling the forms");
    try {
      const stamp = new Date();
      const files: FormFile[] = [];
      for (const def of savable) for (const f of await formFiles(def, ctx, stamp)) files.push({ code: def.code, ...f });
      setProgress("Checking the event's folder");
      await makeEventFolder(ctx.incident, (url) => updateIncident(ctx.incident, { FolderLink: url }));
      const done = await saveForms(ref, files, (n, total) => setProgress(`Saved ${n} of ${total}`));
      toast.success(`${done.length} ${done.length === 1 ? "Word file is" : "Word files are"} saved in the event's folder.`);
    } catch (error) {
      toast.error(saveErrorMessage(error));
    } finally {
      setProgress("");
      setBusy(undefined);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: folderKeys.all }),
        queryClient.invalidateQueries({ queryKey: keys.incidents }),
      ]);
    }
  }

  async function downloadOne(def: FormDef) {
    if (busy) return;
    setBusy(def.code);
    try {
      const file = await buildForm(def, ctx);
      saveFile(file.blob, file.name);
      toast.success(`${def.code} is ready in your downloads.`);
    } catch (error) {
      toast.error(problem(error));
    } finally {
      setBusy(undefined);
    }
  }

  async function downloadAll() {
    if (busy) return;
    setBusy("all");
    try {
      saveFile(await buildAllForms(ready, ctx), `${ctx.incident.ref} forms.zip`);
      toast.success(`${ready.length} forms are ready in your downloads, in one zip.`);
    } catch (error) {
      toast.error(problem(error));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-[18px] shadow-xl sm:max-w-2xl">
        <DialogHeader className="text-left">
          <DialogTitle className="font-heading text-[26px]">Forms for {ctx.incident.ref}</DialogTitle>
          <DialogDescription className="text-quiet">
            The forms policy E16 asks for at Level {ctx.level}. Each is the blank form from the Quality site, filled with
            what is saved for this event now, so nothing is typed twice. Anything not answered yet stays blank, as on paper.
          </DialogDescription>
        </DialogHeader>

        {canSave && savable.length > 0 && (
          <div className="rounded-[14px] bg-soft p-4">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                onClick={() => void saveAllToFolder()}
                disabled={!!busy}
                className="h-11 rounded-[10px] px-5 text-base font-semibold"
              >
                {busy === "folder" ? <Loader2Icon className="animate-spin" aria-hidden="true" /> : <FolderUpIcon aria-hidden="true" />}
                Save {savable.length === 1 ? "the form" : `all ${savable.length} forms`} in the event&apos;s folder
              </Button>
              <span role="status" className="text-sm text-quiet">
                {progress}
              </span>
            </div>
            <p className="mt-2 text-sm text-quiet">
              Each goes in its F1 file section, such as 07 Report. Saving again replaces the copy there, and SharePoint keeps
              the earlier versions.
            </p>
          </div>
        )}

        {ready.length > 1 && (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant={canSave ? "outline" : "default"}
              onClick={() => void downloadAll()}
              disabled={!!busy}
              className="h-11 rounded-[10px] px-5 text-base font-semibold"
            >
              {busy === "all" ? <Loader2Icon className="animate-spin" aria-hidden="true" /> : <DownloadIcon aria-hidden="true" />}
              Download all {ready.length} forms
            </Button>
            <span className="text-sm text-quiet">
              One zip with a Word file for each form
              {ready.some((d) => d.perStatement) ? ", each statement" : ""}
              {ready.some((d) => d.perBriefing) ? ", each briefing" : ""}
              {ready.some((d) => d.perAction) ? ", each closed action" : ""}.
            </span>
          </div>
        )}

        <ul className="divide-y divide-line border-y border-line">
          {forms.map(({ def, note }) => {
            const block = formBlock(def, ctx);
            const fillable = !block;
            const state = fillable ? completeness(def, ctx) : undefined;
            const count = scopeCount(def, ctx);
            const noun = scopeNoun(def, count);
            return (
              <li key={def.code} className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">
                    {def.code} {def.title}
                  </p>
                  <p className="text-sm text-quiet">
                    Stage {def.stage}
                    {note ? `. ${note}` : ""}
                  </p>
                  {state && (
                    <p className="mt-1 text-sm text-ink">
                      {state.line ??
                        (state.total === 0 ? "Filled from the event's records." : `${state.filled} of ${state.total} answers in.`)}
                      {noun ? ` One file for each of the ${count} ${noun}.` : ""}
                    </p>
                  )}
                  {def.later && <p className="mt-0.5 text-sm text-quiet">{def.later}</p>}
                  {state && !state.line && !def.later && state.blank.length > 0 && (
                    <details className="mt-1 text-sm">
                      <summary className="cursor-pointer font-semibold text-link underline underline-offset-4">
                        Still blank ({state.blank.length})
                      </summary>
                      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink">
                        {state.blank.map((prompt) => (
                          <li key={prompt} className="whitespace-pre-line">
                            {prompt}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {block && <p className="mt-1 text-sm text-quiet">{block}</p>}
                  {fillable && <FolderLine def={def} ctx={ctx} files={saved.data} reading={saved.isFetching && !saved.data} />}
                </div>
                {fillable ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void downloadOne(def)}
                    disabled={!!busy}
                    aria-label={`Download ${def.code} ${def.title} as a Word file`}
                    className="h-10 shrink-0 self-start rounded-[10px] font-semibold"
                  >
                    {busy === def.code ? <Loader2Icon className="animate-spin" aria-hidden="true" /> : <DownloadIcon aria-hidden="true" />}
                    {count > 1 ? "Word files" : "Word file"}
                  </Button>
                ) : (
                  <Tone tone="quiet" className="shrink-0 self-start">
                    Not yet
                  </Tone>
                )}
              </li>
            );
          })}
        </ul>

        <div className="space-y-1.5 text-sm text-quiet">
          {folder ? (
            <p>
              The event&apos;s folder is in Reporting Form Library &gt; Investigations &gt; {ref}:{" "}
              <a
                href={safeUrl(folder)}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 font-semibold text-link underline underline-offset-4"
              >
                open the folder <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </p>
          ) : (
            <p>The event&apos;s folder hasn&apos;t been made yet. The app makes it when the lead opens the event.</p>
          )}
          {saved.isError && <p className="text-late">Couldn&apos;t read the event&apos;s folder, so what is saved there can&apos;t show.</p>}
          <p>The blank forms' footer still says "draft, follows policy v1.2", so the filled forms do too.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Whether a form is in the event's folder, and when it was saved there. */
function FolderLine({
  def,
  ctx,
  files,
  reading,
}: {
  def: FormDef;
  ctx: EventCtx;
  files: Record<string, FolderFile[]> | undefined;
  reading: boolean;
}) {
  if (KEPT_OUT_OF_FOLDER.includes(def.code)) {
    return (
      <p className="mt-1 text-sm text-quiet">
        Not saved in the event&apos;s folder: it comes from the restricted statements. Signed copies go in INV_StatementFiles.
      </p>
    );
  }
  const section = sectionFor(def.code);
  if (!section) return null;
  if (reading) return <p className="mt-1 text-sm text-quiet">Looking in {section.name}…</p>;
  const there = inFolder(def, ctx, files);
  const wanted = formFileNames(def, ctx).length;
  if (!files) return null;
  if (there.length === 0) return <p className="mt-1 text-sm text-quiet">Not in the event&apos;s folder yet ({section.name}).</p>;
  const last = there.reduce<Date | undefined>(
    (latest, f) => (f.modifiedAt && (!latest || f.modifiedAt > latest) ? f.modifiedAt : latest),
    undefined,
  );
  return (
    <p className="mt-1 text-sm text-ink">
      In {section.name}
      {wanted > 1 ? `: ${there.length} of ${wanted} files` : ""}
      {last ? `, saved ${formatDateTime(last)}` : ""}.{" "}
      {there.length === 1 && (
        <a
          href={safeUrl(openUrl(there[0].url, there[0].name))}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex items-center gap-1 font-semibold text-link underline underline-offset-4"
        >
          Open it <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
          <span className="sr-only">(opens {there[0].name} in a new tab)</span>
        </a>
      )}
    </p>
  );
}

/** Where the forms live on the event page: always beside the stage being worked on. */
export function FormsCard({ ctx, onOpen }: { ctx: EventCtx; onOpen: () => void }) {
  const forms = formsForEvent(ctx);
  const ready = forms.filter((f) => !formBlock(f.def, ctx)).length;
  return (
    <section aria-labelledby="forms-card-heading" className="mt-5 border-t border-line pt-4">
      <h3 id="forms-card-heading" className="text-[19px] leading-tight">
        Forms for this event
      </h3>
      <p className="mt-1 text-sm text-quiet">
        {ready} of the {forms.length} forms Level {ctx.level} needs are ready as Word files, filled from what is saved.
      </p>
      <Button type="button" onClick={onOpen} className="mt-3 h-11 rounded-[10px] px-5 text-base font-semibold">
        <FileTextIcon aria-hidden="true" />
        Open the forms
      </Button>
    </section>
  );
}
