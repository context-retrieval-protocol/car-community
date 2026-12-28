# examples

Example registry content, imported with `npm run seed:examples --workspace server` (or `seed:examples:dev` from source). The tests use the same files.

| File | Holds |
|---|---|
| [`domains.json`](domains.json) | Five domains, one of them with no authorities |
| [`authorities/`](authorities/) | Six authorities, one file each: the CAD as its publisher declared it, in the CAR specification's schema (version 0.12; the examples name no organization or provider, which are optional) without the fields only the registry writes, with the registry's own `status` and `visibility` for it |

Together they cover what discovery must handle: active, deprecated with a replacement, withdrawn, and unavailable authorities; visibility to anyone, to signed-in callers only, and to one group; a shared endpoint with a selector; several MCP protocol versions; capabilities declared supported and unsupported; resource types, a relationship type, and definition indexes (the `car:definitionIndex` extension) for text search. Domain identifiers are URIs such as `urn:car:domain:security`. All names are under `.example` domains, which can never be real.
