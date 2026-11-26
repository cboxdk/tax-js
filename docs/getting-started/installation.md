---
title: Installation
weight: 11
description: Install the package and create a client.
---

# Installation

```bash
npm install @cboxdk/tax-js
```

Create a key under **Developers → API keys**. `sk_test_…` keys act in test,
`sk_live_…` in live; the two never share data.

```ts
import { CboxTax } from '@cboxdk/tax-js';

const tax = new CboxTax({ apiKey: process.env.CBOXTAX_KEY! });
```

Enterprise callers can pass a Cbox ID access token (minted with
`resource=https://api.cboxtax.com`) as `apiKey`. It acts in live unless you set
`environment: 'test'`, which sends `Cboxtax-Environment: test`.
