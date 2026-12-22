import { CopyButton } from "@/components/common/content/CopyButton";
import { FieldList } from "@/components/common/content/FieldList";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { formatDateTime, versionList } from "@/lib/format";
import { CHECK_RESULT, signIn, transport } from "@/lib/registry-labels";
import type { EndpointCheck, McpEndpoint } from "@/services/registry.service";

export function endpointName(endpoint: McpEndpoint): string {
  return endpoint.name ?? endpoint.id;
}

function SignIn({ endpoint }: { endpoint: McpEndpoint }) {
  const { method, scopes } = signIn(endpoint.authentication);
  if (scopes.length === 0) return <>{method}</>;
  return (
    <>
      {method}, {scopes.length === 1 ? "scope" : "scopes"} <span className="text-code">{scopes.join(" ")}</span>
    </>
  );
}

function Serves({ endpoint }: { endpoint: McpEndpoint }) {
  const selector = endpoint.selector;
  if (!selector) return <>This authority only</>;
  const how = selector.type === "header" ? "header" : "metadata field";
  return (
    <>
      Several authorities. Select this one with the {how}
      <br />
      <span className="text-code">
        {selector.name}: {selector.value}
      </span>
    </>
  );
}

function LastCheck({ check }: { check: EndpointCheck | undefined }) {
  if (!check) return <span className="text-muted-foreground">Not checked yet</span>;
  const result = CHECK_RESULT[check.result];
  const note = check.result === "reachable" ? ". Reachable means it answered, not that it is trusted." : check.detail ? `. ${check.detail}` : "";
  return (
    <>
      <StatusBadge {...result} />{" "}
      <span className="text-small text-muted-foreground">
        {formatDateTime(check.checkedAt)}
        {note}
      </span>
    </>
  );
}

/** One MCP endpoint: where it is, what it speaks, how to sign in, and what the last check found. */
export function EndpointCard({ endpoint, lastCheck }: { endpoint: McpEndpoint; lastCheck?: EndpointCheck }) {
  return (
    <div className="flex flex-col gap-4 rounded-[10px] border border-border bg-card p-5">
      <div className="flex flex-wrap justify-between gap-3">
        <div className="min-w-0">
          <h2 className="heading-section">{endpointName(endpoint)}</h2>
          <div className="text-code">{endpoint.uri}</div>
        </div>
        <div className="flex items-start gap-2">
          <CopyButton text={endpoint.uri} label="Copy address" />
        </div>
      </div>
      <FieldList
        fields={[
          { label: "Transport", value: transport(endpoint.transport) },
          {
            label: "Protocol versions",
            value: (
              <>
                {versionList("MCP", endpoint.mcpVersions)}
                <br />
                {versionList("CRP", endpoint.crpVersions)}
              </>
            ),
          },
          { label: "Sign-in", value: <SignIn endpoint={endpoint} /> },
          { label: "Serves", value: <Serves endpoint={endpoint} /> },
          { label: "Last check", value: <LastCheck check={lastCheck} /> },
        ]}
      />
    </div>
  );
}
