---
title: Generated types
weight: 24
description: Where the types come from and how they stay in step with the API.
---

# Generated types

`src/generated/` is written by `scripts/generate.mjs` from the Cbox Tax OpenAPI
document: one type per schema (`Calculation`, `Transaction`, `Seller`, …), a
`…Body`/`…Query`/`…Response` type for inline shapes, and the `operations` table
(method, path, scope) the client builds requests from.

Two schema names are renamed so they do not shadow globals: `Date` → `DateString`,
`Error` → `ErrorEnvelope`. `API_VERSION` is the spec version they came from.

Amounts (`Amount`) and rates are `string`. Do money arithmetic with a decimal library,
never with `Number`.
