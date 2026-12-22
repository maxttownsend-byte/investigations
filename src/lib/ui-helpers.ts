// Small helpers shared by the screens.

/** Moves to a field (or its label) and focuses it, after the next paint. */
export function focusField(id: string) {
  requestAnimationFrame(() => {
    const el = document.getElementById(id) ?? document.getElementById(`${id}-label`);
    el?.scrollIntoView({ block: "center" });
    el?.focus?.();
  });
}

/** A stored text value, or nothing. */
export function rawText(raw: Record<string, unknown>, key: string): string {
  const value = raw[key];
  return typeof value === "string" ? value : "";
}

/** A short form of a long text, for a chip or a list. */
export function shortText(value: string | undefined, max = 30): string | undefined {
  if (!value) return undefined;
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}
