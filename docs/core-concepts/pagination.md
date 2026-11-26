---
title: Pagination
weight: 23
description: Await one page or iterate them all.
---

# Pagination

Lists are newest first and follow `starting_after`. A `list()` call returns a
`PagePromise`: await it for one page, or iterate it for every object.

```ts
const page = await tax.customers.list({ limit: 100 });
page.has_more; // boolean

for await (const customer of tax.customers.list({ limit: 100 })) { /* … */ }
for await (const page of tax.customers.list().pages()) { /* … */ }
const all = await tax.events.list({ type: 'transaction.created' }).toArray(500);
```

Nothing is sent until it is awaited or iterated. `monitoring.list()` and
`categories.list()` return everything in one response and are not paginated.
