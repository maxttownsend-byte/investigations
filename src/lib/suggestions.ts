// Nothing is typed twice: a text box offers what the event already knows. Name
// boxes offer the signed-in person first, then the lead, the people on the
// event and the leads; every box also offers what was typed in it before.
import { createContext, useContext } from "react";
import type { Actor } from "@/lib/mutations";
import type { Incident } from "@/lib/model";
import type { EventCtx } from "@/lib/rules";

/** Boxes that hold a person's name. */
export const NAME_KEYS = new Set([
  "CollectedBy",
  "HandedOverBy",
  "ReceivedBy",
  "Interviewer",
  "NoteTaker",
  "Companion",
  "WhoInvolved",
  "OwnerName",
  "ManagerAgreed",
  "CheckedBy",
  "FeedbackBy",
  "DoneBy",
  "ApprovedBy",
  "ReleasedBy",
  "RiddorDecidedBy",
  "ActionOwner",
  "NotifiedTo",
]);

/** Boxes that never offer earlier values: references, links and the names of new people. */
const NOT_OFFERED = new Set(["Title", "PersonName", "FileLink", "OwnerEmail", "ContactRef", "SealNo"]);

function textOf(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (value && typeof value === "object" && "Value" in value) {
    const v = (value as { Value?: unknown }).Value;
    return typeof v === "string" ? v.trim() || undefined : undefined;
  }
  return undefined;
}

const CONTACT_VALUES: Record<string, (c: EventCtx["contacts"][number]) => string | undefined> = {
  DoneBy: (c) => c.doneBy,
  ApprovedBy: (c) => c.approvedBy,
};

/** What a box on this event can offer, most likely first. */
export function knownValues(ctx: EventCtx, actor: Actor | undefined, key: string): string[] {
  if (NOT_OFFERED.has(key)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (value?: string) => {
    const t = value?.trim();
    if (!t || t.length > 120 || t.includes("\n")) return;
    const k = t.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(t);
  };
  if (NAME_KEYS.has(key)) {
    if (actor) {
      add(actor.name);
      add(`${actor.name}, ${actor.signerRole}`);
    }
    add(ctx.incident.leadName);
    if (ctx.incident.leadName && ctx.incident.leadRole) add(`${ctx.incident.leadName}, ${ctx.incident.leadRole}`);
    for (const p of ctx.people) {
      add(p.name);
      if (p.role) add(`${p.name}, ${p.role}`);
    }
    for (const l of ctx.leads) {
      if (!l.active) continue;
      add(l.name);
      if (l.role) add(`${l.name}, ${l.role}`);
    }
  }
  const rows: { raw: Record<string, unknown> }[] = [
    ...ctx.evidence,
    ...ctx.custody,
    ...(ctx.statements ?? []),
    ...ctx.timeline,
    ...ctx.analysis,
    ...ctx.actions,
    ...ctx.people,
  ];
  for (const row of rows) add(textOf(row.raw[key]));
  const fromContact = CONTACT_VALUES[key];
  if (fromContact) for (const c of ctx.contacts) add(fromContact(c));
  if (key === "NotifiedTo") for (const d of ctx.decisions) add(d.notifiedTo);
  return out.slice(0, 40);
}

/** Who a contact is to or from: the client and the organisations already on the event. */
export function knownParties(ctx: EventCtx): string[] {
  const out = new Set<string>();
  if (ctx.incident.clientName) out.add(ctx.incident.clientName);
  for (const c of ctx.contacts) if (c.title) out.add(c.title);
  for (const p of ctx.people) if (p.organisation) out.add(p.organisation);
  return [...out].slice(0, 40);
}

/** A field's values on earlier events, the most recent first: a client or place typed once is offered after. */
export function pastValues(incidents: Incident[] | undefined, pick: (i: Incident) => string | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const i of [...(incidents ?? [])].sort((a, b) => (b.registerNo ?? b.id) - (a.registerNo ?? a.id))) {
    const v = pick(i)?.trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
  }
  return out.slice(0, 40);
}

/** The event page provides this; outside it, boxes offer nothing. */
export const SuggestContext = createContext<(key: string) => string[]>(() => []);

export function useSuggestions(): (key: string) => string[] {
  return useContext(SuggestContext);
}
