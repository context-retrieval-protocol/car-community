import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Colour tones from the Components board. */
export type StatusTone = "good" | "attention" | "progress" | "neutral" | "error";

const DOT: Record<StatusTone, string> = {
  good: "bg-good",
  attention: "bg-attention",
  progress: "bg-progress",
  neutral: "bg-neutral",
  error: "bg-destructive",
};

/** A status word with a coloured dot: colour never carries the meaning alone. Without a tone, a plain badge ("Version 4"). */
export function StatusBadge({ label, tone, className }: { label: string; tone?: StatusTone; className?: string }) {
  return (
    <Badge variant="outline" className={className}>
      {tone && <span aria-hidden="true" data-tone={tone} className={cn("size-[7px] flex-none rounded-full", DOT[tone])} />}
      {label}
    </Badge>
  );
}
