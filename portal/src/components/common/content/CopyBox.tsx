import { CopyButton } from "./CopyButton";

/** A value to copy, such as an address, in a box with its copy button beside it. */
export function CopyBox({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <div className="text-code flex-[1_1_320px] rounded-lg border border-border bg-card px-3 py-[9px]">{value}</div>
      <CopyButton text={value} label={label} />
    </div>
  );
}
