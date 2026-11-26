import { CboxTax, type CboxTaxOptions } from '../src/index.js';

export interface RecordedRequest {
  method: string;
  url: URL;
  headers: Headers;
  body: string | null;
  bytes: Uint8Array | null;
}

type Reply = Response | Error | ((request: RecordedRequest) => Response | Error);

/**
 * A fake Cbox Tax server: queue replies, then assert on what the client sent. When the
 * queue runs dry it answers 200 `{}` so coverage-style tests need not queue anything.
 */
export class FakeApi {
  readonly requests: RecordedRequest[] = [];
  readonly sleeps: number[] = [];
  private readonly replies: Reply[] = [];

  reply(...replies: Reply[]): this {
    this.replies.push(...replies);
    return this;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    let body: string | null = null;
    let bytes: Uint8Array | null = null;
    if (typeof init?.body === 'string') {
      body = init.body;
      bytes = new TextEncoder().encode(body);
    } else if (init?.body instanceof Blob) {
      bytes = new Uint8Array(await init.body.arrayBuffer());
      body = new TextDecoder().decode(bytes);
    }
    const request: RecordedRequest = { method: init?.method ?? 'GET', url: new URL(String(input)), headers, body, bytes };
    this.requests.push(request);

    const next = this.replies.shift() ?? json({});
    const reply = typeof next === 'function' ? next(request) : next;
    if (reply instanceof Error) {
      throw reply;
    }
    return reply;
  };

  client(options: Partial<CboxTaxOptions> = {}): CboxTax {
    return new CboxTax({
      apiKey: 'sk_test_123',
      fetch: this.fetch,
      sleep: async (ms) => {
        this.sleeps.push(ms);
      },
      ...options,
    });
  }

  get last(): RecordedRequest {
    const last = this.requests[this.requests.length - 1];
    if (!last) {
      throw new Error('No request was sent.');
    }
    return last;
  }
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'request-id': 'req_test', ...headers },
  });
}

export function apiError(
  status: number,
  error: Record<string, unknown>,
  headers: Record<string, string> = {},
): Response {
  return json(
    { error: { docs: `https://docs.cboxtax.com/guides/errors#${String(error['type'])}`, request_id: 'req_err', ...error } },
    status,
    headers,
  );
}

export function list<T>(data: T[], hasMore: boolean, url = '/v1/transactions') {
  return { object: 'list', url, has_more: hasMore, data };
}
