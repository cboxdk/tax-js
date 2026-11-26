---
title: Security
weight: 50
description: Keys, webhook verification, and what the client does and does not do.
---

# Security

- **Secret keys stay on servers.** Only publishable keys (`pk_…`), which can do nothing
  but calculate, belong in a browser.
- **Webhook verification** checks an HMAC-SHA256 of `"<t>.<raw body>"` with Web Crypto's
  constant-time `verify`, rejects timestamps more than 300 s from now, and ignores the
  unsigned `X-Cbox-Timestamp` header. It never trusts a parsed body.
- **No telemetry.** The client sends requests only to the `baseUrl` you configure.
- Report a vulnerability through GitHub private vulnerability reporting on the repository.
