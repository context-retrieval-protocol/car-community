import toolContract from "../../../../contracts/car-mcp-tools.json";
import { CodeBlock } from "@/components/common/content/CodeBlock";
import { CopyBox } from "@/components/common/content/CopyBox";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Section } from "@/components/common/layout/Section";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { registryBaseUrl } from "@/lib/base-path";

/** What each tool gives a person reading this page; the contract's own descriptions are written for agents. */
export const TOOL_SUMMARY: Record<string, string> = {
  ca_discover: "Authorities that match a domain, scope, status or protocol version",
  ca_describe: "The full description of one authority",
  ca_endpoints: "Connection details for one authority",
  ca_list_domains: "The domains in this registry",
};

export interface ToolRow {
  name: string;
  summary: string;
}

/** The tools, in the contract's order. */
export const TOOLS: ToolRow[] = toolContract.tools.map((tool) => ({ name: tool.name, summary: TOOL_SUMMARY[tool.name] ?? tool.title }));

const COLUMNS: DataColumn<ToolRow>[] = [
  { id: "tool", header: "Tool", width: "28%", cell: (tool) => <span className="text-code">{tool.name}</span> },
  { id: "returns", header: "What it returns", width: "72%", cell: (tool) => tool.summary },
];

/** The MCP server is answered by this same service at mcp, under the path the registry is served from. */
export function mcpAddress(registry: string = registryBaseUrl()): string {
  return `${registry}/mcp`;
}

export function ConnectPage() {
  useDocumentTitle("Connect an agent");
  const address = mcpAddress();
  const configuration = JSON.stringify({ mcpServers: { "context-authority-registry": { type: "http", url: address } } }, null, 2);
  return (
    <>
      <PageHeader title="Connect an agent" description="Agents discover authorities through this registry’s MCP server." />
      <Section title="Server address">
        <CopyBox value={address} label="Copy address" />
      </Section>
      <Section title="Client configuration" description="Field names vary by client. Sign-in opens in the browser on first use.">
        <CodeBlock label="Client configuration">{configuration}</CodeBlock>
      </Section>
      <Section title="Tools">
        <DataTable label="Tools" columns={COLUMNS} rows={TOOLS} rowKey={(tool) => tool.name} />
      </Section>
      <p className="max-w-[720px] text-muted-foreground">
        These tools are all read-only. After discovery, the agent opens its own connection to the authority, which decides whether to grant access.
      </p>
    </>
  );
}
