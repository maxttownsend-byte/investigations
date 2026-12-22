// Reads of the event's folder for the screens: its photos, the saved forms,
// the photos sent with the report, and SharePoint's small pictures of them.
// Held in memory for the session only.
import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ReportingformService } from "../../generated";
import { logConnectorFailure } from "@/lib/connector-safety";
import { isImageName, photosPath } from "@/lib/event-folder";
import { listFolder, reportFiles, sectionFiles, thumbnailBytes, type FolderFile } from "@/lib/files";
import { parseReport, type Report } from "@/lib/model";

export const folderKeys = {
  all: ["folder"] as const,
  path: (path: string) => ["folder", "path", path] as const,
  sections: (ref: string, names: string[]) => ["folder", "sections", ref, ...names] as const,
  report: (id: number | undefined) => ["folder", "report", id ?? 0] as const,
  thumb: (id: string) => ["thumb", id] as const,
};

/** The files in the event's Photos folder. */
export function usePhotoFiles(ref: string, enabled = true) {
  const path = photosPath(ref);
  return useQuery({ queryKey: folderKeys.path(path), queryFn: () => listFolder(path), enabled, staleTime: 30_000, retry: 1 });
}

/** The files in the section folders the event's forms are saved in. */
export function useSectionFiles(ref: string, names: string[], enabled = true) {
  return useQuery({
    queryKey: folderKeys.sections(ref, names),
    queryFn: () => sectionFiles(ref, names),
    enabled: enabled && names.length > 0,
    staleTime: 30_000,
    retry: 1,
  });
}

async function readReport(id: number): Promise<Report> {
  const result = await ReportingformService.get(String(id));
  if (!result.success) {
    logConnectorFailure("ReportingformService.get", "table", result.error);
    throw result.error;
  }
  if (!result.data) throw new Error("Couldn't read the report.");
  return parseReport(result.data);
}

/** The report the event came from, and the photos its folder holds. */
export function useReportPhotos(reportId: number | undefined, enabled = true) {
  return useQuery({
    queryKey: folderKeys.report(reportId),
    queryFn: async () => {
      const report = await readReport(reportId!);
      const files = (await reportFiles(report)).filter((f) => !f.isFolder && isImageName(f.name));
      return { report, files };
    },
    enabled: enabled && reportId !== undefined,
    staleTime: 60_000,
    retry: 1,
  });
}

function toBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer]);
}

/** A picture's address for an <img>, made from bytes and let go when no longer shown. */
export function useObjectUrl(bytes: Uint8Array | undefined): string | undefined {
  const url = useMemo(() => (bytes ? URL.createObjectURL(toBlob(bytes)) : undefined), [bytes]);
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);
  return url;
}

/** SharePoint's small picture of a photo in the folder. */
export function useThumbnail(file: FolderFile | undefined) {
  const query = useQuery({
    queryKey: folderKeys.thumb(file?.id ?? ""),
    queryFn: () => thumbnailBytes(file!),
    enabled: !!file,
    staleTime: Infinity,
    retry: false,
  });
  return { url: useObjectUrl(query.data), loading: query.isFetching, failed: query.isError };
}
