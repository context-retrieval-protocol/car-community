import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const CONFIRM_MS = 2000;

/** Copies text to the clipboard and says so in place, for screen readers too. */
export function CopyButton({ text, label = "Copy", size }: { text: string; label?: string; size?: "default" | "touch" }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  };

  return (
    <Button type="button" variant="outline" size={size} onClick={() => void copy()}>
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : label}</span>
    </Button>
  );
}
