import { MockServerSeedError } from '../../testing.errors.js';
import { isVoice } from '../chats/chats.media.js';
import { validSelection } from '../chats/chats.reactions.js';
import type { MockChatSeed } from '../chats/chats.types.js';
import { appendMessage, clientKey, createChat } from '../chats/chats.utils.js';
import { ChatIndex } from './chat.index.js';
import { seedTime } from './seed.utils.js';

/** Проверяет связи диалогов до замены состояния сервера. */
export function buildChats(
  seeds: readonly MockChatSeed[],
  users: ReadonlySet<string>,
  now: () => string,
) {
  const chats = new ChatIndex();
  const seededMessageIds = new Set<string>();
  for (const seed of seeds) {
    const id = seed.id ?? `chat-${chats.byId.size + 1}`;
    if (!id || id === 'unread' || chats.byId.has(id)) {
      throw new MockServerSeedError(`Недопустимый ID чата ${id}`);
    }
    const ids = seed.participants.map(({ userId }) => userId);
    if (ids.length !== 2 || ids[0] === ids[1] || !ids.every((user) => users.has(user))) {
      throw new MockServerSeedError(`Чату ${id} нужны два разных пользователя`);
    }
    const [first, second] = seed.participants;
    if (chats.forUser(first.userId)?.has(second.userId)) {
      throw new MockServerSeedError(`Повторяется диалог ${first.userId} и ${second.userId}`);
    }
    const chat = createChat(id, seed.participants);
    for (const item of seed.messages ?? []) {
      const messageId = item.id ?? `message-${seededMessageIds.size + 1}`;
      if (!messageId || seededMessageIds.has(messageId)) {
        throw new MockServerSeedError(`Недопустимый ID сообщения ${messageId}`);
      }
      if (!ids.includes(item.senderId)) {
        throw new MockServerSeedError(`Автор сообщения ${messageId} не участвует в чате ${id}`);
      }
      if (
        item.heardBy?.length &&
        (!item.attachments?.some(isVoice) || item.heardBy.some((userId) => !ids.includes(userId)))
      ) {
        throw new MockServerSeedError(`Некорректные отметки прослушивания сообщения ${messageId}`);
      }
      if (item.reactions) {
        for (const [userId, reactions] of Object.entries(item.reactions)) {
          if (!ids.includes(userId) || !validSelection(reactions)) {
            throw new MockServerSeedError(`Некорректные реакции на сообщение ${messageId}`);
          }
        }
      }
      if (item.replyToId != null && !chat.positions.has(item.replyToId)) {
        throw new MockServerSeedError(
          `Сообщение ${messageId} ссылается на отсутствующее сообщение ${item.replyToId}`,
        );
      }
      if (item.clientMessageId !== undefined) {
        if (
          !item.clientMessageId.trim() ||
          chat.clientMessages.has(clientKey(item.senderId, item.clientMessageId))
        ) {
          throw new MockServerSeedError(`Недопустимый clientMessageId ${item.clientMessageId}`);
        }
      }
      const time = seedTime(item.createdAt, `Сообщение ${messageId}`, now);
      appendMessage(chat, messageId, item, time);
      seededMessageIds.add(messageId);
    }
    for (const { userId, readMessageId } of chat.participants) {
      if (readMessageId !== null && !chat.positions.has(readMessageId)) {
        throw new MockServerSeedError(`Неизвестная позиция чтения ${readMessageId} в чате ${id}`);
      }
      if (readMessageId !== null) chat.readReceipts.set(userId, readMessageId);
    }
    chats.save(chat);
  }
  return { chats, seededMessageIds };
}
