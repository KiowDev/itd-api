import { ChatActionType, type ChatUpdate, ItdClient } from 'itd-api';
import { expect, expectTypeOf, it, onTestFinished } from 'vitest';
import {
  createMockServer,
  createTestClock,
  HttpMethod,
  MockServerSeedError,
  waitForUpdate,
} from '../../src/index.js';
import { settleUntil } from './test-server.utils.js';

const updatesPath = '/api/v1/messenger/updates';

function setup() {
  const clock = createTestClock();
  const server = createMockServer({
    clock,
    seed: {
      users: [{ id: 'alice' }, { id: 'bob' }, { id: 'eve' }],
      chats: [{ id: 'dm', participants: [{ userId: 'alice' }, { userId: 'bob' }] }],
    },
  });
  const clients: ItdClient[] = [];
  const clientFor = (as: string) => {
    const client = new ItdClient(server.clientOptions({ as }));
    clients.push(client);
    return client;
  };
  onTestFinished(async () => {
    await Promise.all(clients.map((client) => client.close()));
    expect(clock.pending).toBe(0);
    server.assertNoUnsupportedRequests();
  });
  return { server, clock, clientFor, alice: clientFor('alice').chats, bob: clientFor('bob').chats };
}

it('доставляет один и тот же кадр сессиям получателя и не отправляет его посторонним', async () => {
  const { alice, bob, clientFor } = setup();
  const second = clientFor('bob').chats;
  const eve = clientFor('eve').chats;
  const unrelated: ChatUpdate[] = [];
  eve.events.on('update', (event) => unrelated.push(event));
  await Promise.all([bob.events.connect(), second.events.connect(), eve.events.connect()]);
  const firstUpdate = waitForUpdate(bob.events, {
    predicate: (event) => event.type === 'new_message',
  });
  expectTypeOf(firstUpdate).toEqualTypeOf<Promise<ChatUpdate>>();
  const secondUpdate = waitForUpdate(second.events, {
    predicate: (event) => event.type === 'new_message',
  });
  await alice.events.connect();
  const own = waitForUpdate(alice.events);
  const { messageId } = await alice.sendMessage('dm', { text: 'Привет' });
  const [first, other] = await Promise.all([firstUpdate, secondUpdate]);
  expect(first).toMatchObject({
    eventSeq: 1,
    chatId: 'dm',
    message: { messageId, text: 'Привет' },
  });
  expect(other).toEqual(first);
  expect((await bob.updates(0)).events).toEqual([first]);
  expect(await own).toMatchObject({ type: 'own_messages', messages: [{ messageId }] });
  expect(unrelated).toEqual([]);
});

it('показывает присутствие до закрытия последней сессии и передаёт действия без записи в журнал', async () => {
  const { alice, bob, clock, clientFor } = setup();
  const second = clientFor('alice').chats;
  const events: ChatUpdate[] = [];
  bob.events.on('update', (event) => events.push(event));
  await bob.events.connect();
  await alice.events.connect();
  await second.events.connect();
  alice.events.disconnect();
  await clock.advanceBy(120_000);
  expect(await bob.presence('alice')).toEqual({ online: true });
  expect(await bob.presenceMany(['alice', 'bob', 'eve'])).toEqual({
    alice: true,
    bob: true,
    eve: false,
  });
  await second.sendAction('dm', ChatActionType.Typing);
  await second.sendAction('dm', ChatActionType.UploadPhoto, 0.4);
  const offline = waitForUpdate(bob.events, { predicate: (event) => event.online === false });
  second.events.disconnect();
  await offline;
  expect(events).toEqual([
    { type: 'presence', userId: 'alice', online: true },
    { type: 'typing', chatId: 'dm', userId: 'alice', action: 'typing' },
    { type: 'typing', chatId: 'dm', userId: 'alice', action: 'upload_photo', progress: 0.4 },
    { type: 'presence', userId: 'alice', online: false },
  ]);
  expect(await bob.presence('alice')).toEqual({ online: false });
  expect((await bob.updates(0)).events).toEqual([]);
  expect((await bob.unread()).eventSeq).toBe(0);
  await expect(
    clientFor('eve').chats.sendAction('dm', ChatActionType.Typing),
  ).rejects.toMatchObject({
    status: 404,
  });
});

it('восстанавливает несколько страниц и передаёт сводки в порядке обновлений', async () => {
  const { alice, bob } = setup();
  for (let i = 0; i < 101; i++) await alice.sendMessage('dm', { text: String(i) });
  const sequences: number[] = [];
  const unread: number[] = [];
  bob.events.on('update', ({ eventSeq }) => {
    if (eventSeq != null) sequences.push(eventSeq);
  });
  bob.events.on('chatSummaries', (chats) => {
    for (const chat of chats) unread.push(chat.unreadCount);
  });
  await bob.events.connect(0);
  expect(sequences).toEqual(Array.from({ length: 101 }, (_, index) => index + 1));
  expect(unread).toEqual([100, 101]);
});

it('догружает пропущенное после обрыва и продолжает доставку с новой позиции', async () => {
  const { alice, bob, server, clock } = setup();
  const events: ChatUpdate[] = [];
  bob.events.on('update', (event) => events.push(event));
  await bob.events.connect(0);
  const first = waitForUpdate(bob.events);
  await alice.sendMessage('dm', { text: '1' });
  await first;
  const reconnect = new Promise<number>((resolve) =>
    bob.events.on('reconnect', ({ delay }) => resolve(delay)),
  );
  server.dropChatConnections({ as: 'bob' });
  const delay = await reconnect;
  const restored = waitForUpdate(bob.events, { predicate: (event) => event.eventSeq === 3 });
  await alice.sendMessage('dm', { text: '2' });
  await alice.sendMessage('dm', { text: '3' });
  await clock.advanceBy(delay - 1);
  expect(events).toHaveLength(1);
  await clock.advanceBy(1);
  await restored;
  const live = waitForUpdate(bob.events);
  await alice.sendMessage('dm', { text: '4' });
  await live;
  expect(events.map((event) => event.eventSeq)).toEqual([1, 2, 3, 4]);
  expect(server.requests.filter((r) => r.path === updatesPath).map((r) => r.query.since)).toEqual([
    '0',
    '1',
    '3',
  ]);
});

it('пропускает дубль, попавший в WebSocket во время первого запроса изменений', async () => {
  const { alice, bob, server } = setup();
  const events: ChatUpdate[] = [];
  bob.events.on('update', (event) => events.push(event));
  server.failNext(HttpMethod.Get, updatesPath, async ({ request }) => {
    await alice.sendMessage('dm', { text: 'Оба канала' });
    return server.fetch(request);
  });
  await bob.events.connect(0);
  const next = waitForUpdate(bob.events, { predicate: (event) => event.eventSeq === 2 });
  await alice.sendMessage('dm', { text: 'Только сокет' });
  await next;
  expect(events.map((event) => event.message?.text)).toEqual(['Оба канала', 'Только сокет']);
});

it('при недоступной позиции останавливает поток и запрашивает повторное чтение списка', async () => {
  const { bob } = setup();
  let resets = 0;
  bob.events.on('resetRequired', () => resets++);
  await bob.events.connect(1);
  expect(resets).toBe(1);
  expect(bob.events.active).toBe(false);
});

it('при ошибке seed сохраняет сокет, после сброса отключает старые сессии и очищает журнал', async () => {
  const { server, alice, bob, clientFor, clock } = setup();
  await bob.events.connect();
  expect(() => server.reset({ users: [{ id: 'alice' }, { id: 'alice' }] })).toThrow(
    MockServerSeedError,
  );
  const first = waitForUpdate(bob.events);
  await alice.sendMessage('dm', { text: 'До сброса' });
  await first;
  server.reset();
  await settleUntil(() => !bob.events.active);
  expect(clock.pending).toBe(0);
  const fresh = clientFor('bob').chats;
  expect((await fresh.updates(0)).events).toEqual([]);
  await fresh.events.connect(0);
  const received = waitForUpdate(fresh.events);
  await alice.sendMessage('dm', { text: 'После сброса' });
  expect(await received).toMatchObject({ eventSeq: 1, message: { text: 'После сброса' } });
});

it('отклоняет отложенное переподключение к состоянию после reset()', async () => {
  const { server, alice, bob, clock } = setup();
  await bob.events.connect(0);
  server.dropChatConnections({ as: 'bob' });
  await settleUntil(() => clock.pending === 1);
  server.reset();
  await clock.advanceBy(1000);
  await settleUntil(() => !bob.events.active);
  expect(await alice.presence('bob')).toEqual({ online: false });
  expect(server.requests.some((request) => request.path === updatesPath)).toBe(false);
});

it('завершает сессии деактивированного пользователя', async () => {
  const { alice, bob, clientFor } = setup();
  await alice.events.connect();
  const offline = waitForUpdate(bob.events, { predicate: (event) => event.online === false });
  await bob.events.connect();
  await clientFor('alice').account.deactivate();
  expect(await offline).toEqual({ type: 'presence', userId: 'alice', online: false });
  await settleUntil(() => !alice.events.active);
  expect(await bob.presence('alice')).toEqual({ online: false });
});
