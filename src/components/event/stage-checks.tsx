import { Tone } from "@/components/brand";
import { ChoiceQuestion, Wording, type StageProps } from "@/components/event/shared";
import type { LibraryRow } from "@/lib/model";
import { answerKind, levelNote, stageCheckRows, workedCheck, type WorkedCheck } from "@/lib/rules";

const WORKED_TONE: Record<WorkedCheck["state"], { tone: "info" | "quiet" | "soon"; text: string }> = {
  done: { tone: "info", text: "Done" },
  na: { tone: "quiet", text: "N/A" },
  open: { tone: "soon", text: "Not yet" },
  restricted: { tone: "quiet", text: "Restricted" },
};

/** One check from INV_Library: a tick a person answers, or a result the app works out. */
export function CheckRow({ row, props }: { row: LibraryRow; props: StageProps }) {
  const note = levelNote(row);
  if (answerKind(row) !== "worked") return <ChoiceQuestion row={row} props={props} keyNote={note} />;
  const result = workedCheck(props.ctx, row.key);
  const look = result ? WORKED_TONE[result.state] : WORKED_TONE.open;
  const keyNote = ["Worked out by the app", result?.detail].filter(Boolean).join(". ");
  return (
    <div className="flex flex-col gap-2 border-b border-line py-3.5 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <Wording row={row} keyNote={note ? `${note}. ${keyNote}` : keyNote} />
        {row.autoRule && <p className="mt-1 text-sm text-quiet">Worked out: {row.autoRule}</p>}
        {result?.warn && <p className="mt-1 text-sm font-semibold text-soon">{result.warn}</p>}
      </div>
      <Tone tone={look.tone} className="self-start">
        {look.text}
      </Tone>
    </div>
  );
}

/** F15 checks for one stage: ticks a person answers, and checks the app works out. */
export function StageChecks({ props, stage }: { props: StageProps; stage: number }) {
  const rows = stageCheckRows(props.ctx, stage);
  if (rows.length === 0) return <p className="text-quiet">No checks for this stage at this level.</p>;
  return (
    <div>
      {rows.map((row) => (
        <CheckRow key={row.key} row={row} props={props} />
      ))}
    </div>
  );
}
