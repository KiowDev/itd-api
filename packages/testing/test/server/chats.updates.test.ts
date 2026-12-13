import { ItdClient } from 'itd-api';
import { expect, it, onTestFinished } from 'vitest';
import { createMockServer, createTestClock } from '../../src/index.js';

function setup() {
  const server = createMockServer({
    clock: createTestClock(),
    seed: { users: [{ id: 'alice' }, { id: 'bob' }, { id: 'eve' }] },
  });
  const alice = new ItdClient(server.clientOptions({ as: 'alice' }));
  const bob = new ItdClient(server.clientOptions({ as: 'bob' }));
  const eve = new ItdClient(server.clientOptions({ as: 'eve' }));
  onTestFinished(async () => {
    await Promise.all([alice.close(), bob.close(), eve.close()]);
    server.assertNoUnsupportedRequests();
  });
  return { alice: alice.chats, bob: bob.chats, eve: eve.chats };
}

it('возвращает изменения каждого участника со сводками на границе страницы', async () => {
  const { alice, bob, eve } = setup();
  const input = { text: 'Оригинал', clientMessageId: 'first', attachmentIds: ['photo'] };
  const { chatId, messageId, eventSeq } = await alice.sendMessageToUser('bob', input);
  expect(eventSeq).toBe(2);
  await alice.sendMessage(chatId, input);
  const edit = await alice.editMessage(chatId, messageId, { text: 'Правка', attachmentIds: [] });
  expect(edit.eventSeq).toBe(3);
  await bob.setPinned(chatId, true);
  await bob.setPinned(chatId, true);
  await bob.markRead(chatId, messageId);
  await bob.markRead(chatId, messageId);

  const first = await bob.updates(0, 2);
  expect(first).toMatchObject({
    nextEventSeq: 2,
    resetRequired: false,
    events: [
      { type: 'chat_created', chatId, eventSeq: 1 },
      {
        type: 'new_message',
        eventSeq: 2,
        message: { messageId, text: 'Оригинал', attachments: [{ fileId: 'photo' }] },
      },
    ],
    chats: [{ chatId, isPinned: false, unreadCount: 1, lastMessage: { text: 'Оригинал' } }],
  });
  const second = await bob.updates(first.nextEventSeq);
  expect(second).toMatchObject({
    nextEventSeq: 5,
    resetRequired: false,
    events: [
      {
        type: 'message_edited',
        eventSeq: 3,
        message: { messageId, text: 'Правка', attachments: [] },
      },
      { type: 'chat_settings', eventSeq: 4, isPinned: true },
      { type: 'messages_read', eventSeq: 5, userId: 'bob', lastReadMessage: messageId },
    ],
    chats: [{ chatId, isPinned: true, unreadCount: 0 }],
  });
  expect(await bob.updates(second.nextEventSeq)).toEqual({
    events: [],
    nextEventSeq: 5,
    resetRequired: false,
  });
  expect((await bob.unread()).eventSeq).toBe(5);
  expect((await bob.messages(chatId)).eventSeq).toBe(5);
  expect((await alice.list()).eventSeq).toBe(4);
  expect((await alice.updates(1)).events).toMatchObject([
    { type: 'own_messages', messages: [{ messageId, text: 'Оригинал' }] },
    { type: 'message_edited' },
    { type: 'messages_read', userId: 'bob' },
  ]);
  expect(await eve.updates(0)).toEqual({ events: [], nextEventSeq: 0, resetRequired: false });
  await expect(bob.updates(-1)).rejects.toMatchObject({ status: 400 });
});

it('учитывает видимость цитат, правок, реакций и удалений для каждого участника', async () => {
  const { alice, bob } = setup();
  const { chatId, messageId } = await alice.sendMessageToUser('bob', { text: 'Первое' });
  await bob.deleteMessagesForMe(chatId, [messageId]);
  await alice.editMessage(chatId, messageId, { text: 'Скрытый текст' });
  const input = {
    expectedVersion: '0',
    operationId: 'op',
    reactions: [{ type: 'emoji', emoji: '👍' } as const],
  };
  await alice.setReactions(chatId, messageId, input);
  const reply = await alice.sendMessage(chatId, { text: 'Ответ', replyToId: messageId });
  await bob.setReactions(chatId, reply.messageId, input);
  await bob.setReactions(chatId, reply.messageId, input);
  await alice.deleteMessagesForAll(chatId, [messageId, reply.messageId]);
  expect((await bob.updates(2)).events).toMatchObject([
    { type: 'messages_deleted', messageIds: [messageId] },
    { type: 'new_message', message: { text: 'Ответ', replyTo: null } },
    { type: 'message_reactions', reactionVersion: '1', reactions: [{ chosen: true }] },
    { type: 'messages_deleted', messageIds: [reply.messageId], newLastMessage: null },
  ]);
  expect((await alice.updates(5)).events).toMatchObject([
    { type: 'message_reactions', reactions: [{ chosen: false }] },
    { type: 'messages_deleted', messageIds: [messageId, reply.messageId] },
  ]);
  await bob.clearHistory(chatId);
  await alice.delete(chatId, true);
  const page = await bob.updates(6);
  expect(page.events.map((event) => event.type)).toEqual(['history_cleared', 'chat_deleted']);
  expect(page.chats).toBeUndefined();
  expect((await alice.updates(7)).events).toMatchObject([{ type: 'chat_deleted' }]);
});

it('сигнализирует о вытесненной позиции и сохраняет порядок после оборота журнала', async () => {
  const { alice, bob } = setup();
  const { chatId } = await alice.createDirect('bob');
  for (let i = 0; i < 1000; i++) await alice.setMuted(chatId, i % 2 === 0);
  expect(await alice.updates(0)).toEqual({ events: [], nextEventSeq: 1001, resetRequired: true });
  expect((await alice.updates(1, 1)).events[0]?.eventSeq).toBe(2);
  expect((await alice.updates(999)).events.map((event) => event.eventSeq)).toEqual([1000, 1001]);
  expect((await bob.updates(0)).nextEventSeq).toBe(1);
  expect((await bob.updates(1001)).resetRequired).toBe(true);
});
