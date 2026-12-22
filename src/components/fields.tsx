import { useState, type ReactNode } from "react";
import { retryRead } from "@/lib/recover";
import { CalendarIcon, Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { formatDay, keyOf, type DayKey } from "@/lib/dates";
import { nowValue, type DateTimeValue } from "@/lib/datetime-value";
import { useChoices, type ChoiceSource } from "@/lib/queries";

export function FieldLabel({
  htmlFor,
  children,
  needed,
  id,
}: {
  htmlFor?: string;
  children: ReactNode;
  needed?: boolean;
  id?: string;
}) {
  return (
    <label htmlFor={htmlFor} id={id} className="mb-1.5 block font-semibold text-ink">
      {children}
      {needed && <span className="font-normal text-quiet"> (needed)</span>}
    </label>
  );
}

export function FieldError({ id, children }: { id: string; children?: ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} className="mt-1 text-sm font-semibold text-late">
      {children}
    </p>
  );
}

function dayToLocalDate(day: DayKey): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

export function DateField({
  id,
  value,
  onChange,
  invalid,
  disabled,
  describedBy,
  labelledBy,
}: {
  id: string;
  value?: DayKey;
  onChange: (day: DayKey | undefined) => void;
  invalid?: boolean;
  disabled?: boolean;
  describedBy?: string;
  labelledBy?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          aria-labelledby={labelledBy ? `${labelledBy} ${id}` : undefined}
          className="h-11 w-full justify-start border-control-border px-3 text-base font-normal"
        >
          <CalendarIcon className="text-quiet" aria-hidden="true" />
          {value ? formatDay(value) : <span className="text-quiet">Choose a date</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          weekStartsOn={1}
          selected={value ? dayToLocalDate(value) : undefined}
          defaultMonth={value ? dayToLocalDate(value) : undefined}
          onSelect={(date) => {
            onChange(date ? keyOf(date.getFullYear(), date.getMonth() + 1, date.getDate()) : undefined);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** A London date and a 24-hour time. */
export function DateTimeField({
  id,
  value,
  onChange,
  invalid,
  disabled,
  describedBy,
  labelledBy,
}: {
  id: string;
  value: DateTimeValue;
  onChange: (value: DateTimeValue) => void;
  invalid?: boolean;
  disabled?: boolean;
  describedBy?: string;
  labelledBy?: string;
}) {
  return (
    <div className="grid grid-cols-[1fr_5.5rem_auto] gap-2">
      <DateField
        id={id}
        value={value.day}
        onChange={(day) => onChange({ ...value, day })}
        invalid={invalid}
        disabled={disabled}
        describedBy={describedBy}
        labelledBy={labelledBy}
      />
      <Input
        id={`${id}-time`}
        aria-label="Time, 24-hour"
        inputMode="numeric"
        autoComplete="off"
        placeholder="hh:mm"
        maxLength={5}
        value={value.time}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange({ ...value, time: e.target.value })}
        className="h-11 text-base"
      />
      {/* One tap for something recorded as it happens: today's date and the time now, in London. */}
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => onChange(nowValue())}
        aria-label="Use the date and time now"
        className="h-11 rounded-[10px] border-control-border px-3 text-base font-semibold"
      >
        Now
      </Button>
    </div>
  );
}

/** One tap answers: Yes | N/A, Done | N/A, Yes | No. */
export function ChoiceButtons({
  options,
  value,
  onChange,
  disabled,
  label,
  pending,
  size = "default",
}: {
  options: string[];
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  label: string;
  pending?: boolean;
  size?: "default" | "sm";
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 items-center gap-2">
      <div className="inline-flex overflow-hidden rounded-[10px] border border-control-border">
        {options.map((option, i) => {
          const on = value === option;
          return (
            <button
              key={option}
              type="button"
              disabled={disabled}
              aria-pressed={on}
              onClick={() => onChange(option)}
              className={cn(
                "relative font-semibold transition-colors outline-none focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed",
                size === "sm" ? "min-w-12 px-3 py-1.5 text-sm" : "min-w-14 px-4 py-2.5",
                i > 0 && "border-l border-control-border",
                on ? "bg-link text-white" : "bg-white text-ink hover:bg-soft",
                disabled && !on && "text-quiet",
              )}
            >
              {option}
            </button>
          );
        })}
      </div>
      {pending && <Loader2Icon className="size-4 animate-spin text-quiet" aria-label="Saving" />}
    </div>
  );
}

/** A Choice column's options, as configured in SharePoint. */
export function ChoiceSelect({
  id,
  source,
  field,
  value,
  onChange,
  invalid,
  disabled,
  placeholder = "Choose",
  describedBy,
  exclude,
  labelledBy,
}: {
  id: string;
  labelledBy?: string;
  source: ChoiceSource;
  field: string;
  value?: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
  placeholder?: string;
  describedBy?: string;
  exclude?: (option: string) => boolean;
}) {
  const choices = useChoices(source, field);
  if (choices.isPending) {
    return (
      <div className="flex h-11 items-center gap-2 rounded-md border border-line px-3 text-quiet" role="status">
        <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> Loading the options
      </div>
    );
  }
  if (choices.isError) {
    return (
      <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-md border border-late px-3 py-2 text-sm text-late">
        Couldn't load the options from SharePoint.
        <Button type="button" size="sm" variant="outline" onClick={() => retryRead(choices.error, () => void choices.refetch())}>
          Try again
        </Button>
      </div>
    );
  }
  const options = choices.data.filter((o) => !exclude?.(o));
  return (
    <NativeSelect
      id={id}
      value={value ?? ""}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      aria-labelledby={labelledBy}
      onChange={(e) => onChange(e.target.value)}
      className="h-11 text-base"
    >
      <NativeSelectOption value="" disabled>
        {options.length === 0 ? "No options set up in SharePoint" : placeholder}
      </NativeSelectOption>
      {options.map((option) => (
        <NativeSelectOption key={option} value={option}>
          {option}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

/** Yes/No style Choice columns as one-tap buttons, options read from SharePoint. */
export function ChoiceButtonsFromList({
  source,
  field,
  value,
  onChange,
  disabled,
  label,
  pending,
}: {
  source: ChoiceSource;
  field: string;
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  label: string;
  pending?: boolean;
}) {
  const choices = useChoices(source, field);
  if (choices.isPending) {
    return <Loader2Icon className="size-4 animate-spin text-quiet" aria-label="Loading the options" />;
  }
  if (choices.isError) {
    return (
      <span className="flex items-center gap-2 text-sm text-late">
        Couldn't load the options.
        <Button type="button" size="sm" variant="outline" onClick={() => retryRead(choices.error, () => void choices.refetch())}>
          Try again
        </Button>
      </span>
    );
  }
  return (
    <ChoiceButtons
      options={choices.data}
      value={value}
      onChange={onChange}
      disabled={disabled}
      label={label}
      pending={pending}
    />
  );
}
