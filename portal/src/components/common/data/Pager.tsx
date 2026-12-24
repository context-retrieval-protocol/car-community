import { Button } from "@/components/ui/button";

/** "7 of 64 entries" with Previous and Next, for a list read one page at a time (the Audit log board). */
export function Pager({ shown, total, noun, onPrevious, onNext }: { shown: number; total?: number; noun: [string, string]; onPrevious?: () => void; onNext?: () => void }) {
  const counted = total ?? shown;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-muted-foreground">
        {shown} of {counted} {counted === 1 ? noun[0] : noun[1]}
      </span>
      <div className="flex gap-2">
        <Button type="button" variant="outline" disabled={!onPrevious} onClick={onPrevious}>
          Previous
        </Button>
        <Button type="button" variant="outline" disabled={!onNext} onClick={onNext}>
          Next
        </Button>
      </div>
    </div>
  );
}
