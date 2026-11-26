import type { WithResponse } from './core.js';
import type { ListEnvelope } from './generated/schemas.js';

/** One page of a list, with its request id. */
export type Page<T> = WithResponse<ListEnvelope<T>>;

/**
 * The result of a `list()` call: await it for the first page, or iterate it with
 * `for await` to walk every object across pages, following `starting_after`.
 *
 * ```ts
 * const page = await tax.transactions.list({ limit: 50 });
 * for await (const txn of tax.transactions.list({ seller: 'sel_…' })) { … }
 * ```
 *
 * Nothing is requested until it is awaited or iterated, and the first page is
 * fetched at most once.
 */
export class PagePromise<T> implements PromiseLike<Page<T>>, AsyncIterable<T> {
  private first: Promise<Page<T>> | null = null;

  constructor(private readonly fetchPage: (startingAfter: string | undefined) => Promise<Page<T>>) {}

  private firstPage(): Promise<Page<T>> {
    this.first ??= this.fetchPage(undefined);
    return this.first;
  }

  then<R1 = Page<T>, R2 = never>(
    onfulfilled?: ((value: Page<T>) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    return this.firstPage().then(onfulfilled, onrejected);
  }

  catch<R = never>(onrejected?: ((reason: unknown) => R | PromiseLike<R>) | null): Promise<Page<T> | R> {
    return this.firstPage().catch(onrejected);
  }

  /** Every page, in order. */
  async *pages(): AsyncGenerator<Page<T>, void, undefined> {
    let page = await this.firstPage();
    for (;;) {
      yield page;
      const last = page.data[page.data.length - 1];
      const cursor = cursorOf(last);
      if (!page.has_more || cursor === null) {
        return;
      }
      page = await this.fetchPage(cursor);
    }
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<T, void, undefined> {
    for await (const page of this.pages()) {
      yield* page.data;
    }
  }

  /** Collects up to `limit` objects (default 10 000) into an array. */
  async toArray(limit = 10_000): Promise<T[]> {
    const out: T[] = [];
    for await (const item of this) {
      if (out.length >= limit) {
        break;
      }
      out.push(item);
    }
    return out;
  }
}

function cursorOf(item: unknown): string | null {
  if (typeof item === 'object' && item !== null && 'id' in item && typeof item.id === 'string') {
    return item.id;
  }
  return null;
}
