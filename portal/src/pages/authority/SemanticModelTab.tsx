import { Link } from "react-router";
import { FieldList } from "@/components/common/content/FieldList";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { Section } from "@/components/common/layout/Section";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { endpointName } from "@/components/registry/EndpointCard";
import { sentenceList } from "@/lib/format";
import { authorityPath } from "@/lib/paths";
import { DEFINITION_KIND, definitionCategory, lifecycle } from "@/lib/registry-labels";
import type { DefinitionSummary } from "@/services/registry.service";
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
  const endpoints = authority.mcpEndpoints.filter((endpoint) => model.endpointIds.includes(endpoint.id));
  return (
    <>
      <Section title="Where to read it" description="The authority owns these definitions. Read them from its endpoint before relying on them.">
        <FieldList
          fields={[
            { label: "Protocol", value: `${model.protocol} ${model.crpVersions.join(", ")} over MCP` },
            { label: "Entry reference", value: <span className="text-code">{model.entryRef}</span> },
            {
              label: endpoints.length === 1 ? "Endpoint" : "Endpoints",
              value: endpoints.map((endpoint, index) => (
                <span key={endpoint.id}>
                  {index > 0 && ", "}
                  <Link to={authorityPath(authority.authorityId, "endpoints")} className="underline">
                    {endpointName(endpoint)}
                  </Link>
                </span>
              )),
            },
            { label: "Definitions offered", value: sentenceList(model.definitionCategories.map(definitionCategory)) },
          ]}
        />
      </Section>
      <Section title="Definition index" description={`A summary supplied by the publisher with version ${authority.version}, to help search.`}>
        {model.index?.length ? (
          <DataTable label="Definition index" columns={INDEX_COLUMNS} rows={model.index} rowKey={(definition) => definition.id} />
        ) : (
          <EmptyState title="No definition index" description="The publisher did not supply one. Read the definitions from the authority's endpoint." />
        )}
      </Section>
    </>
  );
}
