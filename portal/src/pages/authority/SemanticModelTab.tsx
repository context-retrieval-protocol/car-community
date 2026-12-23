import { Link } from "react-router";
import { FieldList } from "@/components/common/content/FieldList";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { Section } from "@/components/common/layout/Section";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { endpointName } from "@/components/registry/EndpointCard";
import { sentenceList } from "@/lib/format";
import { authorityPath } from "@/lib/paths";
import { capability, DEFINITION_KIND, definitionCategory, lifecycle } from "@/lib/registry-labels";
import { type DefinitionSummary, definitionIndex } from "@/services/registry.service";
import { useCurrentAuthority } from "./use-authority-context";

const INDEX_COLUMNS: DataColumn<DefinitionSummary>[] = [
  {
    id: "definition",
    header: "Definition",
    width: "46%",
    cell: (definition) => (
      <>
        {definition.name}
        <div className="text-code text-muted-foreground">{definition.id}</div>
      </>
    ),
  },
  { id: "kind", header: "Kind", width: "20%", cell: (definition) => DEFINITION_KIND[definition.kind] },
  { id: "version", header: "Version", width: "14%", cell: (definition) => definition.version },
  { id: "lifecycle", header: "Lifecycle", width: "20%", cell: (definition) => <StatusBadge {...lifecycle(definition.lifecycle)} /> },
];

/** Where the authority's definitions are read, and the publisher's index of them. The registry never hosts the definitions. */
export function SemanticModelTab() {
  const authority = useCurrentAuthority();
  const model = authority.semanticModel;
  const endpointIds = model.discovery.endpointIds;
  const endpoints = endpointIds?.length ? authority.mcpEndpoints.filter((endpoint) => endpointIds.includes(endpoint.endpointId)) : authority.mcpEndpoints;
  const index = definitionIndex(authority);
  const supported = authority.capabilities.filter((c) => c.supported).map((c) => capability(c.capabilityId));
  const unsupported = authority.capabilities.filter((c) => !c.supported).map((c) => capability(c.capabilityId));
  const crp = authority.protocolSupport.crp;
  return (
    <>
      <Section title="Where to read it" description="The authority owns these definitions. Read them from its endpoint before relying on them.">
        <FieldList
          fields={[
            { label: "Protocol", value: `${model.protocol} ${crp.join(", ")} over MCP` },
            { label: "Entry reference", value: <span className="text-code">{model.discovery.uri}</span> },
            {
              label: endpoints.length === 1 ? "Endpoint" : "Endpoints",
              value: endpoints.map((endpoint, index) => (
                <span key={endpoint.endpointId}>
                  {index > 0 && ", "}
                  <Link to={authorityPath(authority.authorityId, "endpoints")} className="underline">
                    {endpointName(endpoint)}
                  </Link>
                </span>
              )),
            },
            ...(model.definitionCategories?.length ? [{ label: "Definitions offered", value: sentenceList(model.definitionCategories.map(definitionCategory)) }] : []),
            { label: "Capabilities", value: supported.length ? sentenceList(supported) : "None declared as supported" },
            ...(unsupported.length ? [{ label: "Not supported", value: sentenceList(unsupported) }] : []),
          ]}
        />
      </Section>
      <Section title="Definition index" description={`A summary supplied by the publisher with version ${authority.version}, to help search.`}>
        {index.length ? (
          <DataTable label="Definition index" columns={INDEX_COLUMNS} rows={index} rowKey={(definition) => definition.id} />
        ) : (
          <EmptyState title="No definition index" description="The publisher did not supply one. Read the definitions from the authority's endpoint." />
        )}
      </Section>
    </>
  );
}
