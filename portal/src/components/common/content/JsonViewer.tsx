import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { CodeBlock } from "./CodeBlock";
import { CopyButton } from "./CopyButton";

/** A JSON document as text, with copy and download. */
export function JsonViewer({ value, fileName, description }: { value: unknown; fileName: string; description?: ReactNode }) {
  const text = JSON.stringify(value, null, 2);
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {description && <p className="text-muted-foreground">{description}</p>}
        <div className="flex gap-2">
          <CopyButton text={text} />
          <Button type="button" variant="outline" onClick={download}>
            Download
          </Button>
        </div>
      </div>
      <CodeBlock label={fileName}>{text}</CodeBlock>
    </>
  );
}
