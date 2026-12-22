import type { ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ChoiceButtons, DateField, DateTimeField, FieldError, FieldLabel } from "@/components/fields";
import { cn } from "@/lib/utils";
import type { DateTimeValue } from "@/lib/datetime-value";
import type { ColumnSpec, FormValue } from "@/lib/records";
import { useSuggestions } from "@/lib/suggestions";

/** Choices short enough to answer with one tap. */
function tapChoices(spec: ColumnSpec): boolean {
  return !!spec.choices && spec.choices.length <= 3 && spec.choices.every((c) => c.length <= 14);
}

/**
 * One column of a list row as a form field. The label is the workbook's
 * "Label in the app" unless the caller labels it with INV_Library wording.
 */
export function RecordField({
  spec,
  id,
  value,
  onChange,
  error,
  needed,
  label,
  labelledBy,
  disabled,
  rows = 3,
  hint,
  className,
}: {
  spec: ColumnSpec;
  id: string;
  value: FormValue | undefined;
  onChange: (value: FormValue) => void;
  error?: string;
  needed?: boolean;
  /** Overrides the workbook label. */
  label?: ReactNode;
  /** The field is already labelled by this element (library wording). */
  labelledBy?: string;
  disabled?: boolean;
  rows?: number;
  hint?: ReactNode;
  className?: string;
}) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [error ? errorId : undefined, hint ? hintId : undefined].filter(Boolean).join(" ") || undefined;
  const labelId = labelledBy ?? `${id}-label`;
  const text = typeof value === "string" ? value : "";
  // Anything typed once on the event is offered again here.
  const suggest = useSuggestions();
  const offered = spec.type === "text" ? suggest(spec.key) : [];
  const shownLabel = label ?? spec.label;

  let control: ReactNode;
  if (spec.type === "choice" && tapChoices(spec)) {
    control = (
      <ChoiceButtons
        options={[...spec.choices!]}
        value={text || undefined}
        onChange={(v) => onChange(v)}
        disabled={disabled}
        label={typeof shownLabel === "string" ? shownLabel : spec.label}
      />
    );
  } else if (spec.type === "choice") {
    const options = [...(spec.choices ?? [])];
    if (text && !options.includes(text)) options.push(text);
    control = (
      <NativeSelect
        id={id}
        value={text}
        disabled={disabled}
        aria-invalid={!!error || undefined}
        aria-describedby={describedBy}
        aria-labelledby={labelledBy}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 text-base"
      >
        <NativeSelectOption value="" disabled>
          Choose
        </NativeSelectOption>
        {options.map((option) => (
          <NativeSelectOption key={option} value={option}>
            {option}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    );
  } else if (spec.type === "note") {
    control = (
      <Textarea
        id={id}
        rows={rows}
        value={text}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error || undefined}
        aria-describedby={describedBy}
        aria-labelledby={labelledBy}
        className="text-base"
      />
    );
  } else if (spec.type === "datetime") {
    control = (
      <DateTimeField
        id={id}
        value={(value as DateTimeValue | undefined) ?? { day: undefined, time: "" }}
        onChange={onChange}
        invalid={!!error}
        disabled={disabled}
        describedBy={describedBy}
        labelledBy={labelId}
      />
    );
  } else if (spec.type === "date") {
    control = (
      <DateField
        id={id}
        value={text || undefined}
        onChange={(d) => onChange(d ?? "")}
        invalid={!!error}
        disabled={disabled}
        describedBy={describedBy}
        labelledBy={labelId}
      />
    );
  } else {
    control = (
      <Input
        id={id}
        value={text}
        disabled={disabled}
        maxLength={spec.type === "number" ? 4 : 255}
        inputMode={spec.type === "number" ? "numeric" : spec.type === "link" ? "url" : undefined}
        type={spec.type === "link" ? "url" : "text"}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error || undefined}
        aria-describedby={describedBy}
        aria-labelledby={labelledBy}
        list={offered.length ? `${id}-offered` : undefined}
        autoComplete={offered.length ? "off" : undefined}
        className={cn("h-11 text-base", spec.type === "number" && "w-28")}
      />
    );
  }

  const isGroup = spec.type === "choice" && tapChoices(spec);
  return (
    <div className={className}>
      {!labelledBy &&
        (isGroup ? (
          <p id={`${id}-label`} className="mb-1.5 font-semibold text-ink">
            {shownLabel}
            {needed && <span className="font-normal text-quiet"> (needed)</span>}
          </p>
        ) : (
          <FieldLabel htmlFor={id} needed={needed} id={`${id}-label`}>
            {shownLabel}
          </FieldLabel>
        ))}
      {labelledBy && needed && <p className="mb-1 text-sm text-quiet">(needed)</p>}
      {hint && (
        <p id={hintId} className="mb-1.5 text-sm text-quiet">
          {hint}
        </p>
      )}
      {control}
      {offered.length > 0 && (
        <datalist id={`${id}-offered`}>
          {offered.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      )}
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}
