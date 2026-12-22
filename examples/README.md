# examples

Example registry content, imported with `npm run seed:examples --workspace server` (or `seed:examples:dev` from source). The tests use the same files.

| File | Holds |
|---|---|
| [`domains.json`](domains.json) | Five domains, one of them with no authorities |
| [`authorities/`](authorities/) | Six authorities, one file each: the CAD as its publisher wrote it, with the registry's own `status` and `visibility` for it |

Together they cover what discovery must handle: active, deprecated with a replacement, withdrawn, and unavailable authorities; visibility to anyone, to signed-in callers only, and to one group; a shared endpoint with a selector; several MCP protocol versions; and definition indexes for text search. All names are under `.example` domains, which can never be real.
