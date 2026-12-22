import { useEffect } from "react";
import { REGISTRY_TITLE } from "@/app/menu";

/** Names the browser tab after the page, so people and screen readers know where they are. */
export function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · ${REGISTRY_TITLE}` : REGISTRY_TITLE;
  }, [title]);
}
