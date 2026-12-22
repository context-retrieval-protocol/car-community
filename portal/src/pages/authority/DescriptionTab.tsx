import { JsonViewer } from "@/components/common/content/JsonViewer";
import { useCurrentAuthority } from "./use-authority-context";

/** The Context Authority Description exactly as the API sends it to agents. */
export function DescriptionTab() {
  const authority = useCurrentAuthority();
  const fileName = `${authority.authorityId.replace(/[^A-Za-z0-9.-]+/g, "-")}-v${authority.version}.json`;
  return <JsonViewer value={authority} fileName={fileName} description="The Context Authority Description agents receive." />;
}
