---
title: Receive webhooks
weight: 31
description: Verify X-Cbox-Signature and handle events.
---

# Receive webhooks

Create the endpoint once and store the secret; it is only returned on creation.

```ts
const endpoint = await tax.webhookEndpoints.create({
  url: 'https://example.com/hooks/cboxtax',
  events: ['transaction.created', 'monitoring.exceeded'],
});
save(endpoint.secret);
```

Verify each delivery against the **raw** body (Express: `express.raw({ type: 'application/json' })`):

```ts
import { verifyWebhook, WebhookSignatureError } from '@cboxdk/tax-js';

app.post('/hooks/cboxtax', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const event = await verifyWebhook({ payload: req.body, headers: req.headers, secret });
    await handle(event);
    res.sendStatus(204);
  } catch (error) {
    res.sendStatus(error instanceof WebhookSignatureError ? 400 : 500);
  }
});
```

Deliveries are retried with backoff for up to three days, so handle each event id once.
Missed one? Events are kept for 30 days: `tax.events.list()`.

While rotating a secret, pass both: `secret: [newSecret, oldSecret]`.
