import type { ReactNode } from "react";
import { ShieldAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ConnectorErrorState } from "@/components/states";
import { isConnectorPolicyBlock } from "@/lib/connector-error";
import { useAccess, type Access } from "@/lib/queries";

/** Renders its children only for someone with an active INV_Leads row. */
export function AccessGate({ children }: { children: (access: Access) => ReactNode }) {
  const state = useAccess();

  if (state.status === "loading") {
    return (
      <div role="status" aria-label="Checking your access" className="mx-auto w-full max-w-[1280px] space-y-6 px-4 py-10 sm:px-8">
        <Skeleton className="h-12 w-2/3 rounded-[18px]" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-64 rounded-[18px]" />
          ))}
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    if (state.source === "leads" || isConnectorPolicyBlock(state.error)) {
      return (
        <ConnectorErrorState
          error={state.error}
          connector={state.source === "leads" ? "SharePoint" : "Office 365 Users"}
          action={<Button onClick={state.retry}>Try again</Button>}
        />
      );
    }
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-20 text-center">
        <h1 className="text-[28px]">Couldn't confirm who is signed in</h1>
        <p className="text-quiet">
          The app reads your work email from your Microsoft 365 profile to check the approved list. That read didn't work.
        </p>
        <Button onClick={state.retry}>Try again</Button>
      </div>
    );
  }

  if (state.status === "none") {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-20 text-center">
        <ShieldAlertIcon className="size-10 text-quiet" aria-hidden="true" />
        <h1 className="text-[32px] leading-tight">Ask the HSE Lead to add you</h1>
        <p className="text-quiet">
          {state.me.email ? (
            <>
              <span className="font-semibold text-ink">{state.me.email}</span> isn't on the approved list for
              Investigations.
            </>
          ) : (
            "Your account has no work email the app can check against the approved list."
          )}
        </p>
      </div>
    );
  }

  return <>{children(state.access)}</>;
}
