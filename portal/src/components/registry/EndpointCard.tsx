import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/common/content/CopyButton";
import { FieldList } from "@/components/common/content/FieldList";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { formatDateTime, versionList } from "@/lib/format";
import { CHECK_RESULT, signIn, transport } from "@/lib/registry-labels";
import type { EndpointCheck, McpEndpoint } from "@/services/registry.service";

export function endpointName(endpoint: McpEndpoint): string {
  return endpoint.endpointId;
}

function SignIn({ endpoint }: { endpoint: McpEndpoint }) {
  const { method, requirements } = signIn(endpoint);
  return (
    <>
      {method}
      {requirements.map((requirement) => (
        <span key={requirement}>
          <br />
          <span className="text-small text-muted-foreground">{requirement}</span>
        </span>
      ))}
    </>
  );
}

const SELECTOR_LOCATION: Record<string, string> = { header: "header", initialization: "initialization parameter", request: "request parameter", other: "parameter" };

function Serves({ endpoint }: { endpoint: McpEndpoint }) {
  const selector = endpoint.authoritySelector;
  if (!selector) return <>This authority only</>;
  return (
    <>
      Several authorities. Select this one with the {SELECTOR_LOCATION[selector.location] ?? "parameter"} <span className="text-code">{selector.parameter}</span>
      {selector.description && (
        <>
          <br />
          <span className="text-small text-muted-foreground">{selector.description}</span>
        </>
      )}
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

/** One MCP endpoint: where it is, what it speaks, how to sign in, and what the last check found; Check now for its publishers. */
export function EndpointCard({ endpoint, lastCheck, check }: { endpoint: McpEndpoint; lastCheck?: EndpointCheck; check?: { run: () => void; running: boolean } }) {
  return (
    <div className="flex flex-col gap-4 rounded-[10px] border border-border bg-card p-5">
      <div className="flex flex-wrap justify-between gap-3">
        <div className="min-w-0">
          <h2 className="heading-section">{endpointName(endpoint)}</h2>
          <div className="text-code">{endpoint.uri}</div>
        </div>
        <div className="flex items-start gap-2">
          <CopyButton text={endpoint.uri} label="Copy address" />
          {check && (
            <Button type="button" variant="outline" disabled={check.running} onClick={check.run} aria-label={`Check now, ${endpointName(endpoint)}`}>
              {check.running ? "Checking" : "Check now"}
            </Button>
          )}
        </div>
      </div>
      <FieldList
        fields={[
          { label: "Transport", value: transport(endpoint.transport) },
          {
            label: "Protocol versions",
            value: (
              <>
                {versionList("MCP", endpoint.protocolVersions?.mcp ?? [])}
                <br />
                {versionList("CRP", endpoint.protocolVersions?.crp ?? [])}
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
