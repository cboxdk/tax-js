---
title: Extension points
weight: 40
description: Swap the transport and regenerate the types.
---

# Extension points

- **`fetch`** — pass any `fetch`-compatible function: a proxy agent, a tracing wrapper,
  a test double.
- **`headers`** — extra headers on every request; per call through `RequestOptions.headers`.
- **`apiVersion`** — the `Cboxtax-Version` sent; defaults to `API_VERSION`, the spec version the types came from. `null` sends none.
- **Regenerating types** — `npm run generate` reads `../../openapi/cboxtax.json` (the API
  repo layout) or `CBOXTAX_SPEC`/`--spec=`; `node scripts/fetch-spec.mjs` downloads the
  published document into `spec/`. `npm run check-spec` fails when the committed types
  are stale.
