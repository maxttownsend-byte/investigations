import { useOutletContext } from "react-router-dom";
import type { Access } from "@/lib/queries";

/** The signed-in person's access, resolved by the shell's gate. */
export function useShellAccess(): Access {
  return useOutletContext<Access>();
}
