---
title: Requirements
weight: 2
description: Runtimes the package supports and what it depends on.
---

# Requirements

- **Node.js 20 or newer** (`engines.node: >=20`), or any runtime with `fetch`, `Blob`,
  `AbortController` and Web Crypto (`crypto.getRandomValues`, `crypto.subtle`): modern
  browsers, Cloudflare Workers, Vercel Edge, Deno, Bun.
- **No runtime dependencies.**
- Ships ESM and CommonJS builds with TypeScript declarations.
