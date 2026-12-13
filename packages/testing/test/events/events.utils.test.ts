import {
  type ChatUpdate,
  ItdClient,
  type NotificationEventContext,
  type NotificationEvents,
  NotificationUpdateType,
} from 'itd-api';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  chatUpdateFixture,
  chatUpdatesPageFixture,
  createMockFetch,
  sseResponse,
  waitForUpdate,
} from '../../src/index.js';

describe('события уведомлений', () => {
  it('сохраняет флейвор контекста в waitForUpdate()', () => {
    const check = <C extends NotificationEventContext>(stream: NotificationEvents<C>) => {
      expectTypeOf(waitForUpdate(stream)).toEqualTypeOf<Promise<C>>();
    };

    expectTypeOf(check).returns.toEqualTypeOf<void>();
  });

  it('проверяет настоящий разбор SSE без сети', async () => {
    const mock = createMockFetch();
    mock.get(
      '/api/notifications/stream',
      sseResponse([
        { event: 'notification', data: '{' },
        { event: 'unread_count', data: { payload: { count: 4 } } },
      ]),
    );
    const client = new ItdClient({
      baseUrl: 'https://mock.itd.test',
      fetch: mock.fetch,
      auth: 'test-token',
      retry: false,
      rateLimit: false,
      userAgent: false,
      events: {
        notifications: { transport: 'sse', syncCount: false, maxAttempts: 0 },
      },
    });
    const stream = client.notifications.events;
    const parseError = new Promise<{ raw: string }>((resolve) =>
      stream.once('parseError', resolve),
    );
    const update = waitForUpdate(stream);

    await stream.connect();
    await expect(parseError).resolves.toMatchObject({ raw: '{' });
    await expect(update).resolves.toMatchObject({
      update: { type: NotificationUpdateType.UnreadCount, data: 4 },
    });
    await stream.drain();
    stream.disconnect();
    mock.assertDone();
  });
});

it('подставляет номер последнего события на странице и оставляет временные события без номера', () => {
  const incoming = chatUpdateFixture({ eventSeq: 7, messageId: 'custom-id' });
  const page = chatUpdatesPageFixture([
    incoming,
    chatUpdateFixture({ type: 'chat_settings', eventSeq: 8 }),
  ]);
  expect(incoming.message?.messageId).toBe('custom-id');
  expect(page.nextEventSeq).toBe(8);
  expect(chatUpdateFixture({ type: 'presence' }).eventSeq).toBeUndefined();
  expect(chatUpdateFixture({ type: 'typing' }).action).toBe('typing');
});

it('снимает подписку при отмене ожидания и при ошибке фильтра', async () => {
  const listeners = new Set<(event: ChatUpdate) => void>();
  const channel = {
    on(_event: 'update', listener: (event: ChatUpdate) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const controller = new AbortController();
  const pending = waitForUpdate(channel, { signal: controller.signal });
  controller.abort(new Error('Отмена'));
  await expect(pending).rejects.toThrow('Отмена');
  expect(listeners.size).toBe(0);
  const failed = waitForUpdate(channel, {
    predicate: () => {
      throw new Error('Фильтр');
    },
  });
  for (const listener of listeners) listener(chatUpdateFixture());
  await expect(failed).rejects.toThrow('Фильтр');
  expect(listeners.size).toBe(0);
});
