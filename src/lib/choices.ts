/**
 * A SharePoint Choice column's configured options, from getReferencedEntity.
 * The connector answers with a plain array or an OData { value: [...] }
 * envelope; anything else is an error, never an empty list.
 */
export function parseChoicePayload(payload: unknown): string[] {
  const raw = Array.isArray(payload)
    ? payload
    : typeof payload === "object" && payload !== null && "value" in payload && Array.isArray((payload as { value: unknown }).value)
      ? (payload as { value: unknown[] }).value
      : null;
  if (raw === null) throw new Error("Unsupported SharePoint Choice response shape");
  return raw.map((item) => {
    if (typeof item === "object" && item !== null && "Value" in item && typeof (item as { Value: unknown }).Value === "string") {
      return (item as { Value: string }).Value;
    }
    throw new Error("Unsupported SharePoint Choice item shape");
  });
}

