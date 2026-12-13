import { ItdClient, NotificationUpdateType } from 'itd-api';
import { describe, expect, it } from 'vitest';
import {
  createMockServer,
  createTestClock,
  HttpMethod,
  waitForUpdate,
} from '../../../src/index.js';
import { ALICE, makeServer, settleUntil } from '../test-server.utils.js';

describe('createMockServer: уведомления', () => {
  it('доставляет действия сервера в связанный транспорт событий', async () => {
    const server = makeServer();
    const alice = new ItdClient(server.clientOptions({ as: 'alice' }));
    const transport = server.notificationEvents({ as: 'bob' });
    const bob = new ItdClient({
      ...server.clientOptions({ as: 'bob' }),
      events: { notifications: { transport, syncCount: false, jitter: 0 } },
    });
    const stream = bob.notifications.events;

    await stream.connect();
    await transport.waitForConnection(0);
    const update = waitForUpdate(stream);
    await alice.users.follow('bob');

    await expect(update).resolves.toMatchObject({
      update: { type: NotificationUpdateType.Notification },
    });
    await stream.drain();
    stream.disconnect();
  });

  it('после reset() не доставляет уведомления в прежний транспорт', async () => {
    const server = makeServer();
    const transport = server.notificationEvents({ as: 'bob' });
    const bob = new ItdClient({
      ...server.clientOptions({ as: 'bob' }),
      events: { notifications: { transport, syncCount: false, jitter: 0 } },
    });
    const stream = bob.notifications.events;
    const updates: unknown[] = [];
    stream.onUpdate((context) => {
      updates.push(context);
    });
    await stream.connect();
    await transport.waitForConnection(0);

    server.reset();
    const alice = new ItdClient(server.clientOptions({ as: 'alice' }));
    await alice.users.follow('bob');
    await stream.drain();

    expect(updates).toEqual([]);
    stream.disconnect();
  });

  it('управляет переподключением через тестовые часы', async () => {
    const clock = createTestClock('2026-08-01T10:00:00Z');
    const server = createMockServer({
      clock,
      seed: { users: [{ id: ALICE, username: 'alice' }] },
    });
    const transport = server.notificationEvents({ as: 'alice' });
    const client = new ItdClient({
      ...server.clientOptions({ as: 'alice' }),
      events: {
        notifications: { transport, syncCount: false, backoff: [100], jitter: 0 },
      },
    });
    const stream = client.notifications.events;

    await stream.connect();
    await transport.waitForConnection(0);
    const reconnected = transport.waitForConnection(1);
    transport.close();
    await settleUntil(() => clock.pending === 1);
    await clock.advanceBy(100);
    await reconnected;

    expect(transport.connections).toBe(2);
    stream.disconnect();
  });

  it('сохраняет плоский ответ списка уведомлений для raw-запросов и interceptor', async () => {
    const server = makeServer();
    const client = new ItdClient(server.clientOptions({ as: 'alice' }));
    let hookBody: unknown;
    client.use({
      name: 'response-reader',
      install({ attempts }) {
        attempts.use(async ({ url }, next) => {
          const response = await next();
          if (new URL(url).pathname === '/api/notifications/') {
            hookBody = await response.clone().json();
          }
          return response;
        });
      },
    });

    const raw = await client.request({
      method: HttpMethod.Get,
      path: '/api/notifications/',
      raw: true,
    });

    expect(raw).toEqual({ notifications: [], hasMore: false });
    expect(hookBody).toEqual(raw);
  });
});

it('учитывает настройки до изменения списка, счётчика и потока', async () => {
  const server = makeServer();
  const alice = new ItdClient(server.clientOptions({ as: 'alice' }));
  const transport = server.notificationEvents({ as: 'bob' });
  const bob = new ItdClient({
    ...server.clientOptions({ as: 'bob' }),
    events: { notifications: { transport, syncCount: false } },
  });
  try {
    const delivered: string[] = [];
    const stream = bob.notifications.events;
    stream.on('notification', ({ notification }) => delivered.push(notification.type));
    await stream.connect();
    await transport.waitForConnection();
    const defaults = await bob.notifications.getSettings();
    expect(Object.values(defaults).every(Boolean)).toBe(true);
    const muted = {
      likes: false,
      comments: false,
      follows: false,
      wallPosts: false,
      mentions: false,
    };
    expect(await bob.notifications.updateSettings(muted)).toEqual({ ...defaults, ...muted });
    const post = await bob.posts.create({ content: 'Запись' });
    const comment = await bob.posts.comment(post.id, 'Комментарий');
    await alice.users.follow('bob');
    await alice.posts.like(post.id);
    await alice.posts.comment(post.id, 'Тест');
    await alice.comments.reply(comment.id, 'Ответ');
    await alice.comments.like(comment.id);
    await alice.posts.create({ content: 'Запись', wallRecipientId: (await bob.users.me()).id });
    await alice.posts.create({ content: '@bob' });
    expect(await bob.notifications.count()).toBe(0);
    expect((await bob.notifications.list()).items).toEqual([]);
    await stream.drain();
    expect(delivered).toEqual([]);
    await bob.notifications.updateSettings({ comments: true, sound: false });
    const event = waitForUpdate(stream);
    await alice.posts.comment(post.id, 'Доставить');
    await event;
    await bob.notifications.updateSettings({ enabled: false });
    await alice.posts.comment(post.id, 'Не доставлять');
    await stream.drain();
    expect(delivered).toEqual(['post_comment']);
    expect(await bob.notifications.count()).toBe(1);
    expect(await alice.notifications.getSettings()).toEqual(defaults);
    server.reset();
    expect(await bob.notifications.getSettings()).toEqual(defaults);
  } finally {
    await Promise.all([alice.close(), bob.close()]);
  }
});

it('обрабатывает повторные упоминания один раз и проверяет настройки получателя', async () => {
  const server = makeServer();
  const alice = new ItdClient(server.clientOptions({ as: 'alice' }));
  const bob = new ItdClient(server.clientOptions({ as: 'bob' }));
  const post = await alice.posts.create((p) =>
    p.markup((m) => m.mention('bob').text(' ').mention('bob')),
  );
  await alice.posts.comment(post.id, '@bob @bob');
  expect((await bob.notifications.list()).items.map((n) => n.type)).toEqual([
    'comment_mention',
    'post_mention',
  ]);
  await bob.notifications.updateSettings({ mentions: false });
  await alice.posts.comment(post.id, '@bob');
  await alice.posts.create({ content: '@bob' });
  expect(await bob.notifications.count()).toBe(2);
  await expect(
    bob.request({
      method: HttpMethod.Put,
      path: '/api/notifications/settings',
      body: { likes: false, sound: 'no' },
    }),
  ).rejects.toMatchObject({ status: 400 });
  expect(await bob.notifications.getSettings()).toMatchObject({ likes: true, mentions: false });
  await Promise.all([alice.close(), bob.close()]);
});
