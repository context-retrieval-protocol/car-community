# scripts

| Script | Use |
|---|---|
| [`sync-contracts.mjs`](sync-contracts.mjs) | `npm run contracts:sync -- <folder>`: takes a new version of the CAR specification's JSON Schemas into `contracts/schemas` and checks them |
| [`bundle-contracts.mjs`](bundle-contracts.mjs) | Run by `npm run contract:generate` in `server` and `portal`: writes a self-contained copy of the REST contract for the TypeScript type generator |
