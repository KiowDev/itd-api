import { ItdClient } from 'itd-api';
import { expect, it, onTestFinished } from 'vitest';
import { createMockServer, createTestClock, type MockChatSeed } from '../../src/index.js';

const dialog: MockChatSeed = {
  id: 'dm',
  participants: [{ userId: 'alice' }, { userId: 'bob', isRequest: true }],
  messages: [{ id: 'one', senderId: 'alice', text: 'Привет' }],
};

function setup(chats: readonly MockChatSeed[] = [dialog]) {
  const server = createMockServer({
    clock: createTestClock('2026-08-01T10:00:00Z'),
    seed: { users: [{ id: 'alice' }, { id: 'bob' }, { id: 'eve' }], chats },
  });
  const alice = new ItdClient(server.clientOptions({ as: 'alice' }));
  const bob = new ItdClient(server.clientOptions({ as: 'bob' }));
  const eve = new ItdClient(server.clientOptions({ as: 'eve' }));
  onTestFinished(async () => {
    await Promise.all([alice.close(), bob.close(), eve.close()]);
    server.assertNoUnsupportedRequests();
  });
  return { server, alice: alice.chats, bob: bob.chats, eve: eve.chats };
}

it('хранит личный диалог и позиции чтения отдельно для участников', async () => {
  const { server, alice, bob, eve } = setup([]);
  const first = await alice.sendMessageToUser('bob', { text: 'Привет' });
  const { chatId } = first;
  expect(await bob.createDirect('alice')).toEqual({ chatId, created: false });
  const second = await alice.sendMessage(chatId, { text: 'Как дела?' });
  expect((await bob.list()).chats[0]).toMatchObject({ chatId, unreadCount: 2 });
  const history = await bob.iterateMessages(chatId, { limit: 1 }).collect();
  expect(history.map(({ messageId }) => messageId)).toEqual([second.messageId, first.messageId]);
  expect(await bob.markRead(chatId, second.messageId)).toMatchObject({
    remainingUnread: 0,
  });
  expect(await alice.get(chatId)).toMatchObject({
    otherReadMessageId: second.messageId,
    myReadMessageId: null,
  });
  await expect(eve.get(chatId)).rejects.toMatchObject({ status: 404 });
  server.assertNoUnsupportedRequests();
  server.reset();
  expect((await bob.list()).chats).toEqual([]);
});

it('сохраняет порядок при одинаковом времени и переоткрывает только существующие диалоги', async () => {
  const { server, alice, bob } = setup([]);
  const { chatId } = await alice.sendMessageToUser('bob', { text: '1' });
  const other = await alice.sendMessageToUser('eve', { text: '2' });
  expect((await alice.list()).chats[0]?.chatId).toBe(other.chatId);
  await bob.sendMessage(chatId, { text: '3' });
  expect((await alice.list()).chats[0]?.chatId).toBe(chatId);

  await bob.delete(chatId);
  expect(await bob.createDirect('alice')).toEqual({ chatId, created: false });
  expect((await bob.messages(chatId)).messages).toEqual([]);
  expect((await alice.messages(chatId)).messages).toHaveLength(2);
  await alice.delete(chatId, true);
  expect((await bob.list()).chats).toEqual([]);
  expect((await alice.list()).chats.map((chat) => chat.chatId)).toEqual([other.chatId]);

  server.reset();
  expect((await alice.list()).chats).toEqual([]);
  expect((await alice.createDirect('eve')).created).toBe(true);
});

it('при частичном чтении пропускает скрытые и собственные сообщения', async () => {
  const { alice, bob } = setup();
  expect((await bob.unread()).total).toBe(1);
  const hidden = await alice.sendMessage('dm', { text: '2' });
  const own = await bob.sendMessage('dm', { text: '3' });
  for (const text of ['4', '5', '6']) await alice.sendMessage('dm', { text });
  expect((await bob.unread()).total).toBe(5);
  await bob.deleteMessagesForMe('dm', [hidden.messageId]);
  expect((await bob.unread()).total).toBe(4);
  expect((await bob.markRead('dm', own.messageId)).remainingUnread).toBe(3);
  expect((await alice.unread()).total).toBe(1);
  await bob.clearHistory('dm');
  expect((await bob.unread()).total).toBe(0);
  const latest = await alice.sendMessage('dm', { text: '7' });
  await alice.editMessage('dm', latest.messageId, { text: 'Правка' });
  expect(await bob.get('dm')).toMatchObject({ unreadCount: 1, lastMessage: { text: 'Правка' } });
});

it('учитывает настройки, отметки и счётчики только для выбранного участника', async () => {
  const { alice, bob, eve } = setup();
  expect(await bob.unread()).toEqual({ total: 1, chatsWithUnread: 1, eventSeq: 0 });
  expect(await bob.get('dm')).toMatchObject({ isRequest: true });
  await bob.acceptRequest('dm');
  await bob.setPinned('dm', true);
  await bob.setMuted('dm', true);
  await bob.markRead('dm', 'one');
  await bob.setUnread('dm', true);
  expect(await bob.unread()).toMatchObject({ total: 0, chatsWithUnread: 1 });
  expect(await alice.get('dm')).toMatchObject({
    isPinned: false,
    isMuted: false,
    markedUnread: false,
  });
  const { chatId } = await eve.sendMessageToUser('bob', { text: 'Новое' });
  expect((await bob.iterate({ limit: 1 }).collect()).map((chat) => chat.chatId)).toEqual([
    'dm',
    chatId,
  ]);
  expect(await bob.get('dm')).toMatchObject({
    isPinned: true,
    isMuted: true,
    isRequest: false,
    markedUnread: true,
  });
  const { eventSeq } = await bob.list();
  expect(await bob.unread()).toEqual({ total: 1, chatsWithUnread: 2, eventSeq });
  await bob.setPinned('dm', false);
  await bob.setUnread('dm', false);
  expect((await bob.list()).chats[0]?.chatId).toBe(chatId);
  expect(await bob.unread()).toMatchObject({ total: 1, chatsWithUnread: 1 });
});

it('сохраняет разметку и цитату, повтор с клиентским ID не дублирует сообщение', async () => {
  const { alice, bob, server } = setup();
  const entities = [
    { type: 'post', postId: 'post' },
    { type: 'bold', offset: 0, length: 2 },
  ];
  const input = { text: 'Да', clientMessageId: 'reply', replyToId: 'one', entities };
  const sent = await bob.sendMessage('dm', input);
  expect(await bob.sendMessage('dm', input)).toMatchObject({
    messageId: sent.messageId,
    replayed: true,
  });
  expect(await alice.unread()).toMatchObject({ total: 1 });
  expect((await alice.messages('dm')).messages[0]).toMatchObject({
    replyTo: { messageId: 'one', senderId: 'alice', text: 'Привет' },
    entities,
    clientMessageId: 'reply',
  });
  await expect(alice.editMessage('dm', sent.messageId, { text: 'Нет' })).rejects.toMatchObject({
    status: 403,
  });
  expect(await bob.editMessage('dm', sent.messageId, { text: 'Нет', entities: [] })).toMatchObject({
    editedAt: '2026-08-01T10:00:00.000Z',
    entities: [],
  });
  expect((await alice.get('dm')).lastMessage?.text).toBe('Нет');
  const before = server.snapshot();
  await expect(
    bob.sendMessage('dm', { text: 'Ответ', replyToId: 'missing' }),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    bob.sendMessageToUser('eve', { text: 'Файл', attachmentIds: [''] }),
  ).rejects.toMatchObject({ status: 400 });
  expect(server.snapshot()).toEqual(before);
});

it('принимает карточку поста без текста и не дублирует первую отправку', async () => {
  const { alice, bob } = setup([]);
  const sent = await alice.sendMessageToUser('bob', (m) => m.post('post').clientMessageId('first'));
  expect(
    await alice.sendMessageToUser('bob', (m) => m.post('post').clientMessageId('first')),
  ).toMatchObject({
    chatId: sent.chatId,
    messageId: sent.messageId,
    replayed: true,
  });
  expect((await bob.messages(sent.chatId)).messages).toMatchObject([
    { text: '', entities: [{ type: 'post', postId: 'post' }] },
  ]);
});

it('двигает окно истории и сохраняет позицию чтения после удаления', async () => {
  const { alice, bob } = setup();
  for (const text of ['2', '3', '4', '5']) await alice.sendMessage('dm', { text });
  const page = await bob.messagesAround('dm', 'message-3', 3);
  expect((await bob.messagesAround('dm', 'one', 3)).messages.map((m) => m.text)).toEqual([
    '3',
    '2',
    'Привет',
  ]);
  expect((await bob.messagesAround('dm', 'message-5', 3)).messages.map((m) => m.text)).toEqual([
    '5',
    '4',
    '3',
  ]);
  expect(page.messages.map((m) => m.text)).toEqual(['4', '3', '2']);
  expect(page).toMatchObject({ hasNewer: true, hasOlder: true, targetMessageId: 'message-3' });
  expect(await bob.markRead('dm', 'message-3')).toMatchObject({ remainingUnread: 2 });
  expect(await bob.markRead('dm', 'one')).toMatchObject({
    lastReadMessage: 'message-3',
    remainingUnread: 2,
  });
  expect(await bob.deleteMessagesForMe('dm', ['message-3', 'message-5', 'missing'])).toEqual({
    ok: ['message-3', 'message-5'],
    failed: ['missing'],
  });
  expect(await bob.get('dm')).toMatchObject({ unreadCount: 1, lastMessage: { text: '4' } });
  expect(await alice.get('dm')).toMatchObject({ lastMessage: { text: '5' } });
  await expect(bob.messagesAround('dm', 'message-3')).rejects.toMatchObject({ status: 404 });
  await alice.deleteMessagesForAll('dm', ['message-4']);
  expect(await bob.get('dm')).toMatchObject({ unreadCount: 0, lastMessage: { text: '2' } });
  expect((await alice.messages('dm')).messages).toHaveLength(4);
});

it('не раскрывает скрытый текст через ответы и пересылку', async () => {
  const { alice, bob, eve } = setup();
  const { chatId } = await bob.createDirect('eve');
  const { messageId } = await bob.sendMessage('dm', { text: 'Ответ', replyToId: 'one' });
  await bob.deleteMessagesForMe('dm', ['one']);
  expect((await bob.messages('dm')).messages[0]?.replyTo).toBeNull();
  expect((await alice.messages('dm')).messages[0]?.replyTo?.text).toBe('Привет');
  const input = {
    sourceChatId: 'dm',
    messageIds: ['one', messageId],
    clientMessageIds: { [messageId]: 'copy' },
  };
  await expect(eve.forwardMessages(chatId, input)).rejects.toMatchObject({ status: 404 });
  const result = await bob.forwardMessages(chatId, input);
  expect(result).toMatchObject({
    ok: [{ sourceMessageId: messageId, forwardedFromSenderId: 'bob' }],
    failed: ['one'],
  });
  expect(await bob.forwardMessages(chatId, input)).toEqual(result);
  await bob.editMessage('dm', messageId, { text: 'Другая версия' });
  expect((await eve.messages(chatId)).messages).toMatchObject([
    {
      text: 'Ответ',
      forwardedFromChatId: 'dm',
      forwardedFromMessageId: messageId,
      forwardedFromSenderId: 'bob',
    },
  ]);
});

it('очищает и удаляет диалог для одного или обоих участников', async () => {
  const { alice, bob } = setup();
  await bob.clearHistory('dm');
  expect((await bob.messages('dm')).messages).toEqual([]);
  expect((await alice.messages('dm')).messages).toHaveLength(1);
  await bob.delete('dm');
  await expect(bob.get('dm')).rejects.toMatchObject({ status: 404 });
  expect((await bob.list()).chats).toEqual([]);
  await alice.sendMessage('dm', { text: 'Снова' });
  expect((await bob.messages('dm')).messages).toMatchObject([{ text: 'Снова' }]);
  await bob.clearHistory('dm', true);
  expect((await alice.messages('dm')).messages).toEqual([]);
  await bob.delete('dm', true);
  await expect(alice.get('dm')).rejects.toMatchObject({ status: 404 });
  expect((await alice.createDirect('bob')).created).toBe(true);
});

it('проверяет версию реакций и повтор операции, возвращает выбор каждого участника', async () => {
  const { alice, bob, eve } = setup();
  const emoji = { type: 'emoji', emoji: '👍' } as const;
  const custom = { type: 'custom', fileId: 'file' } as const;
  expect((await bob.reactionCatalog()).reactions).toContainEqual(emoji);
  const { reactionVersion } = await alice.reactions('dm', 'one');
  const input = { reactions: [emoji, custom], expectedVersion: reactionVersion, operationId: 'op' };
  const first = await bob.setReactions('dm', 'one', input);
  expect(await bob.setReactions('dm', 'one', input)).toEqual(first);
  await expect(alice.setReactions('dm', 'one', input)).rejects.toMatchObject({ status: 409 });
  await expect(eve.reactions('dm', 'one')).rejects.toMatchObject({ status: 404 });
  const second = await alice.setReactions('dm', 'one', {
    ...input,
    expectedVersion: first.reactionVersion,
    reactions: [emoji],
  });
  expect(second.reactions).toEqual([
    { reaction: emoji, count: 2, chosen: true },
    { reaction: custom, count: 1, chosen: false },
  ]);
  expect((await bob.messages('dm')).messages[0]?.reactions?.[1]?.chosen).toBe(true);
  await bob.setReactions('dm', 'one', {
    expectedVersion: second.reactionVersion,
    reactions: [],
    operationId: 'remove',
  });
  expect((await bob.reactions('dm', 'one')).reactions).toEqual([
    { reaction: emoji, count: 1, chosen: false },
  ]);
});

it('не отправляет сообщения деактивированному пользователю по ID чата или адресата', async () => {
  const { server, alice } = setup();
  server.reset({ users: [{ id: 'alice' }, { id: 'bob', deactivated: true }], chats: [dialog] });
  const before = server.snapshot();
  await expect(alice.sendMessageToUser('bob', { text: 'Тест' })).rejects.toMatchObject({
    status: 404,
  });
  await expect(alice.sendMessage('dm', { text: 'Тест' })).rejects.toMatchObject({ status: 404 });
  await expect(alice.createDirect('bob')).rejects.toMatchObject({ status: 404 });
  expect(server.snapshot()).toEqual(before);
});
