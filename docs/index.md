---
title: Overview
weight: 0
description: The JavaScript and TypeScript client for the Cbox Tax API — typed resources, safe retries, typed errors and webhook verification, with no runtime dependencies.
---

# Cbox Tax for JavaScript

`@cboxdk/tax-js` calls the Cbox Tax API from Node 20+, edge runtimes and browsers. It
adds what a raw `fetch` does not: an `Idempotency-Key` on every write so retries are
safe, typed errors for every `error.type`, cursor pagination, and webhook verification.

The mental model is the API's own: **calculate** (a free preview) → **finalize** (an
immutable transaction) → **reverse** (a credit note). A **refusal** (422) is a
question the API will not guess at; answer it, never retry it unchanged.

## Sections

- [Quickstart](quickstart.md) — calculate, finalize, reverse, verify a webhook.
- [Requirements](requirements.md)
- [Getting started](getting-started/_index.md) — installation and testing.
- [Core concepts](core-concepts/_index.md) — errors, retries and idempotency, pagination, generated types.
- [Cookbook](cookbook/_index.md) — webhooks, browser checkout, imports and reports.
- [Extension points](extension-points/_index.md) — a custom `fetch`, regenerating types.
- [Security](security/_index.md) — keys, webhook verification.
