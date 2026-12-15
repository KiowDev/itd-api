import { describe, expect, it, vi } from 'vitest';
import { ItdClient } from '../../src/client.js';
import { ItdAbortError, ItdAuthError } from '../../src/core/errors.js';
import { makeJwt } from '../helpers/jwt.js';
import { createMockFetch, json } from '../helpers/mock-fetch.js';

const first = makeJwt({ sub: 'a', sid: 'first' });
const refreshed = makeJwt({ sub: 'a', sid: 'second' });
const other = makeJwt({ sub: 'b' });
const options = {
  auth: { accessToken: first, refreshToken: 'refresh-a' },
  mode: 'server',
  baseUrl: 'https://itd.test',
  retry: false,
  rateLimit: false,
} as const;

function unauthorized() {
  return json({ code: 'UNAUTHORIZED' }, { status: 401 });
}

/** Удерживает ответ до смены сессии или завершения параллельного запроса. */
function delayedResponse() {
  let release!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { pending, release };
}

describe('владелец запроса', () => {
  it('не переносит публикацию на другой аккаунт во время предварительного обновления', async () => {
    const response = delayedResponse();
    const mock = createMockFetch((request) =>
      request.url.endsWith('/refresh') ? response.pending : json({ id: 'post' }),
    );
    await using client = new ItdClient({
      ...options,
      auth: { accessToken: makeJwt({ sub: 'a', exp: 1 }), refreshToken: 'refresh-a' },
      fetch: mock.fetch,
    });
    const post = client.posts.create({ content: 'для первого аккаунта' });
    await vi.waitFor(() => expect(mock.callCount).toBe(1));
    await client.setSession({ accessToken: other });
    response.release(json({ accessToken: refreshed }));
    await expect(post).rejects.toBeInstanceOf(ItdAbortError);
    expect(mock.callCount).toBe(1);
  });

  it.each([true, false])(
    'отменяет публикацию в очереди при смене аккаунта (buckets: %s)',
    async (buckets) => {
      const response = delayedResponse();
      const mock = createMockFetch(() => response.pending);
      await using client = new ItdClient({
        ...options,
        fetch: mock.fetch,
        rateLimit: { concurrency: 1, buckets },
      });
      const active = client.users.me();
      await vi.waitFor(() => expect(mock.callCount).toBe(1));
      const post = client.posts.create({ content: 'для первого аккаунта' });
      await vi.waitFor(() =>
        expect(client.rateLimitState().some((q) => q.pending === 1)).toBe(true),
      );
      const cancelled = expect(post).rejects.toBeInstanceOf(ItdAbortError);
      await client.setSession({ accessToken: other });
      response.release(json({ id: 'a' }));
      await active;
      await cancelled;
      expect(mock.callCount).toBe(1);
    },
  );

  it('не обновляет сессию нового пользователя после 401 от прежнего', async () => {
    const response = delayedResponse();
    const mock = createMockFetch(() => response.pending);
    await using client = new ItdClient({ ...options, fetch: mock.fetch });
    const post = client.posts.create({ content: 'для первого аккаунта' });
    await vi.waitFor(() => expect(mock.callCount).toBe(1));
    await client.setSession({ accessToken: other, refreshToken: 'refresh-b' });
    response.release(unauthorized());
    await expect(post).rejects.toBeInstanceOf(ItdAbortError);
    expect(mock.callCount).toBe(1);
  });

  it('прерывает ожидание повтора при смене пользователя без очереди', async () => {
    vi.useFakeTimers();
    try {
      const mock = createMockFetch([json({}, { status: 503 })]);
      await using client = new ItdClient({
        ...options,
        fetch: mock.fetch,
        retry: { attempts: 2, baseDelay: 5000, jitter: 0 },
      });
      const cancelled = expect(client.users.me()).rejects.toBeInstanceOf(ItdAbortError);
      await vi.advanceTimersByTimeAsync(0);
      expect(mock.callCount).toBe(1);
      await client.setSession({ accessToken: other });
      await cancelled;
      expect(vi.getTimerCount()).toBe(0);
      expect(mock.callCount).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('восстановление после 401', () => {
  it('при autoRefresh: false оставляет повтор вызывающему коду даже после смены токена', async () => {
    const response = delayedResponse();
    const mock = createMockFetch(() => response.pending);
    await using client = new ItdClient({ ...options, fetch: mock.fetch, autoRefresh: false });
    const request = client.users.me();
    await vi.waitFor(() => expect(mock.callCount).toBe(1));
    await client.setSession({ accessToken: refreshed });
    response.release(unauthorized());
    await expect(request).rejects.toBeInstanceOf(ItdAuthError);
    expect(mock.callCount).toBe(1);
  });

  it.each([true, false])(
    'продолжает запрос после повторного входа в тот же аккаунт (preflight: %s)',
    async (preflight) => {
      const mock = createMockFetch([
        ...(preflight ? [] : [unauthorized()]),
        unauthorized(),
        json({ accessToken: refreshed }),
        json({ id: 'a' }),
      ]);
      await using client = new ItdClient({
        ...options,
        auth: { email: 'a@example.com', password: 'password' },
        fetch: mock.fetch,
      });
      await client.setSession({
        accessToken: preflight ? makeJwt({ sub: 'a', exp: 1 }) : first,
        refreshToken: 'refresh-a',
      });

      await expect(client.users.me()).resolves.toMatchObject({ id: 'a' });
      expect(mock.calls.at(-1)?.headers.get('authorization')).toBe(`Bearer ${refreshed}`);
      expect(mock.calls.filter(({ url }) => url.endsWith('/refresh'))).toHaveLength(1);
    },
  );

  it('отменяет публикацию, если после отказа refresh вход выполнен в другой аккаунт', async () => {
    const mock = createMockFetch([unauthorized(), unauthorized(), json({ accessToken: other })]);
    await using client = new ItdClient({
      ...options,
      auth: { email: 'b@example.com', password: 'password' },
      fetch: mock.fetch,
    });
    await client.setSession(options.auth);

    await expect(client.posts.create({ content: 'для первого аккаунта' })).rejects.toBeInstanceOf(
      ItdAbortError,
    );
    expect(mock.callCount).toBe(3);
    expect(mock.calls[2]?.url).toMatch(/\/sign-in$/);
  });

  it('не очищает новую сессию при отказе запоздавшего повторного входа', async () => {
    const response = delayedResponse();
    const mock = createMockFetch(({ url }) =>
      url.endsWith('/sign-in') ? response.pending : unauthorized(),
    );
    await using client = new ItdClient({
      ...options,
      auth: { email: 'a@example.com', password: 'password' },
      fetch: mock.fetch,
    });
    await client.setSession(options.auth);

    const request = client.users.me();
    await vi.waitFor(() => expect(mock.callCount).toBe(3));
    await client.setSession({ accessToken: other });
    response.release(unauthorized());
    await expect(request).rejects.toBeInstanceOf(ItdAbortError);
    expect((await client.getSession())?.accessToken).toBe(other);
  });

  it('не повторяет публикацию после смены аккаунта во время refresh', async () => {
    const response = delayedResponse();
    const mock = createMockFetch((request) =>
      request.url.endsWith('/refresh') ? response.pending : unauthorized(),
    );
    await using client = new ItdClient({ ...options, fetch: mock.fetch });
    const post = client.posts.create({ content: 'для первого аккаунта' });
    await vi.waitFor(() => expect(mock.callCount).toBe(2));
    await client.setSession({ accessToken: other });
    response.release(json({ accessToken: refreshed }));
    await expect(post).rejects.toBeInstanceOf(ItdAbortError);
    expect(mock.callCount).toBe(2);
  });

  it.each([true, false])(
    'использует уже обновлённый токен при запоздавшем 401 (был токен: %s)',
    async (hasToken) => {
      const response = delayedResponse();
      const mock = createMockFetch((request) => {
        if (request.url.endsWith('/refresh')) return json({ accessToken: refreshed });
        if (request.headers.get('authorization') === `Bearer ${refreshed}`)
          return json({ id: 'a' });
        return request.url.endsWith('/slow') ? response.pending : unauthorized();
      });
      await using client = new ItdClient({ ...options, fetch: mock.fetch });
      if (!hasToken) await client.setSession({ refreshToken: 'refresh-a' });
      const slow = client.posts.get('slow');
      await vi.waitFor(() => expect(mock.callCount).toBe(1));
      await client.users.me();
      response.release(unauthorized());
      await slow;
      expect(mock.calls.filter(({ url }) => url.endsWith('/refresh'))).toHaveLength(1);
      expect(mock.calls.at(-1)?.headers.get('authorization')).toBe(`Bearer ${refreshed}`);
    },
  );

  it('не обновляет основную сессию для гостевого заказа и внешнего сервиса', async () => {
    const mock = createMockFetch(() => unauthorized());
    await using client = new ItdClient({ ...options, fetch: mock.fetch });
    await expect(
      client.shop.orders.list({ useItdAuth: false, orderAccessToken: 'guest' }),
    ).rejects.toBeInstanceOf(ItdAuthError);
    await expect(
      client.request({ method: 'GET', baseUrl: 'https://other.test', path: '/test' }),
    ).rejects.toBeInstanceOf(ItdAuthError);
    expect(mock.callCount).toBe(2);
    expect(mock.calls.every(({ headers }) => !headers.has('authorization'))).toBe(true);
  });

  it('возвращает исходный 401 после чтения одноразового потока', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
      if (String(url).endsWith('/refresh')) return json({ accessToken: refreshed });
      await new Request(url, init).text();
      return unauthorized();
    });
    await using client = new ItdClient({ ...options, fetch });
    const body = new Blob(['content']).stream();
    await expect(client.request({ method: 'POST', path: '/test', body })).rejects.toBeInstanceOf(
      ItdAuthError,
    );
    expect(fetch).toHaveBeenCalledOnce();
  });
});
