---
title: Import history and download reports
weight: 33
description: Upload a CSV of past sales and request filing reports.
---

# Import history and download reports

```ts
const imp = await tax.imports.create({ file: csvText, filename: 'sales-2025.csv', seller: 'sel_…', dry_run: true });
// poll tax.imports.retrieve(imp.id) until status is validated/invalid, or listen for import.completed
```

`file` may be a string, bytes, a `Blob` or a `File`. A file with any invalid row writes
nothing; `errors` lists the first 500.

```ts
const report = await tax.reports.create({ type: 'oss_summary', format: 'xlsx', from: '2026-07-01', to: '2026-09-30' });
// later
const ready = await tax.reports.retrieve(report.id);
if (ready.status === 'ready') download(ready.download_url!); // valid for 15 minutes
```
