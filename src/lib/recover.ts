import { diagnosticHttpStatus } from "@/lib/connector-safety";

/**
 * Retries a failed read. SharePoint's own answers (a status such as 429 or
 * 503) are asked again; a failure with no status came from setting up the
 * connection, which stays failed until the page reloads, so that reloads.
 */
export function retryRead(error: unknown, refetch: () => void): void {
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? diagnosticHttpStatus((error as { status?: unknown }).status)
      : undefined;
  if (status === undefined) window.location.reload();
  else refetch();
}
