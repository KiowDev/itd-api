import type { ChatReaction, ChatReactionCount, SetChatReactionsInput } from 'itd-api';
import { MockErrorCode } from '../shared/domain.constants.js';
import { MockDomainError } from '../shared/domain.errors.js';
import type { ChatMessageRecord } from './chats.types.js';

/** Тестовый набор эмодзи и лимит реакций одного участника на сообщение. */
export const REACTION_CATALOG = {
  hash: 'mock-1',
  user_max: 3,
  reactions: ['👍', '❤️', '🔥', '😂', '👏'].map((emoji) => ({ type: 'emoji', emoji })),
};

/** Различает эмодзи и пользовательский файл с таким же значением ID. */
function key(reaction: ChatReaction): string {
  return reaction.type === 'emoji' ? `emoji:${reaction.emoji}` : `custom:${reaction.fileId}`;
}

/** Проверяет лимит и уникальность реакций при загрузке seed и замене выбора. */
export function validSelection(reactions: readonly ChatReaction[]): boolean {
  return (
    reactions.length <= REACTION_CATALOG.user_max &&
    new Set(reactions.map(key)).size === reactions.length
  );
}

/** Суммирует одинаковые реакции, сохраняя выбор текущего участника. */
export function reactionCounts(message: ChatMessageRecord, viewerId: string): ChatReactionCount[] {
  if (!message.reactions?.size) return [];
  const counts = new Map<string, ChatReactionCount>();
  for (const [userId, reactions] of message.reactions) {
    for (const reaction of reactions) {
      const id = key(reaction);
      const entry = counts.get(id) ?? { reaction, count: 0, chosen: false };
      entry.count++;
      if (userId === viewerId) entry.chosen = true;
      counts.set(id, entry);
    }
  }
  return [...counts.values()];
}

/** Повтор операции не меняет версию, даже если исходная запись уже устарела. */
export function replaceReactions(
  message: ChatMessageRecord,
  userId: string,
  input: SetChatReactionsInput,
): boolean {
  const { operationId, expectedVersion, reactions } = input;
  const applied = message.reactionOperations?.get(userId);
  if (applied?.has(operationId)) return false;
  if (expectedVersion !== String(message.reactionVersion)) {
    throw new MockDomainError(409, MockErrorCode.ReactionConflict, 'Версия реакций устарела');
  }
  if (!validSelection(reactions)) {
    throw MockDomainError.validation('Ожидаются разные реакции в пределах лимита');
  }
  if (reactions.length) {
    message.reactions ??= new Map();
    message.reactions.set(userId, reactions);
  } else {
    message.reactions?.delete(userId);
  }
  message.reactionOperations ??= new Map();
  message.reactionOperations.set(userId, (applied ?? new Set<string>()).add(operationId));
  message.reactionVersion++;
  return true;
}
