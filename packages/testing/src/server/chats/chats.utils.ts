import { MockDomainError } from '../shared/domain.errors.js';
import { messagePosition } from './chats.history.js';
import type {
  ChatMessageRecord,
  ChatParticipant,
  ChatRecord,
  ChatView,
  MessageContent,
  MockChatMessageSeed,
  MockChatParticipantSeed,
  MockChatSeed,
} from './chats.types.js';

/** Дополняет настройки участника значениями нового диалога. */
function participant(seed: MockChatParticipantSeed): ChatParticipant {
  return {
    userId: seed.userId,
    readMessageId: seed.readMessageId ?? null,
    isPinned: seed.isPinned ?? false,
    isMuted: seed.isMuted ?? false,
    markedUnread: seed.markedUnread ?? false,
    isRequest: seed.isRequest ?? false,
    deleted: false,
  };
}

/** Создаёт личный диалог с независимыми настройками участников и пустой историей. */
export function createChat(id: string, [first, second]: MockChatSeed['participants']): ChatRecord {
  return {
    id,
    participants: [participant(first), participant(second)],
    messages: [],
    withAttachments: new Set(),
    readReceipts: new Map(),
    activity: new Map(),
    positions: new Map(),
    clientMessages: new Map(),
  };
}

/** Клиентские ID уникальны для одного отправителя в пределах диалога. */
export function clientKey(senderId: string, clientMessageId: string): string {
  return JSON.stringify([senderId, clientMessageId]);
}

/** Добавляет сообщение и обновляет индексы истории для seed и обычной отправки. */
export function appendMessage(
  chat: ChatRecord,
  id: string,
  input: MockChatMessageSeed,
  createdAt: string,
): ChatMessageRecord {
  const message: ChatMessageRecord = {
    id,
    senderId: input.senderId,
    text: input.text,
    createdAt,
    editedAt: null,
    entities: input.entities?.map((entity) => ({ ...entity })) ?? [],
    attachments: input.attachments?.map((file) => ({ ...file })) ?? [],
    replyToId: input.replyToId ?? null,
    clientMessageId: input.clientMessageId,
    forwardedFrom: null,
    reactionVersion: 0,
  };
  if (input.reactions) {
    message.reactions = new Map(Object.entries(structuredClone(input.reactions)));
  }
  if (input.heardBy?.length) message.heardBy = new Set(input.heardBy);
  if (message.attachments.length) chat.withAttachments.add(message);
  if (input.clientMessageId) {
    chat.clientMessages.set(clientKey(input.senderId, input.clientMessageId), message);
  }
  chat.positions.set(id, chat.messages.length);
  chat.messages.push(message);
  // Первое чтение строит сводку из истории, следующие отправки дополняют её за один шаг.
  for (const [userId, activity] of chat.activity) {
    activity.latest = message;
    if (userId !== message.senderId) activity.unread++;
  }
  return message;
}

/** Без текста сообщение должно содержать хотя бы одно вложение или карточку. */
export function requireContent({ text, attachments, entities }: MessageContent): void {
  if (
    !text.trim() &&
    !attachments?.length &&
    !entities?.some((item) => item.postId || item.stickerId)
  ) {
    throw MockDomainError.validation('Ожидается текст, карточка или вложение');
  }
}

/** Скрытые сообщения остаются опорными точками для позиций чтения. */
export function visibleMessage(
  { chat, self }: ChatView,
  id: string,
): ChatMessageRecord | undefined {
  const position = chat.positions.get(id);
  if (position === undefined) return undefined;
  const message = chat.messages[position];
  return message?.hiddenFor?.has(self.userId) ? undefined : message;
}

/** Возвращает только доступное участнику сообщение или ошибку 404. */
export function requireMessage(view: ChatView, id: string): ChatMessageRecord {
  const message = visibleMessage(view, id);
  if (!message) throw MockDomainError.notFound('Сообщение не найдено');
  return message;
}

/** Индекс последнего прочитанного сообщения, до первого прочтения — −1. */
function readPosition({ chat, self }: ChatView): number {
  return self.readMessageId === null ? -1 : (chat.positions.get(self.readMessageId) ?? -1);
}

/** Скрывает сообщение один раз. Предыдущее видимое ищем только при удалении последнего. */
export function hideMessage(view: ChatView, id: string): boolean {
  const { chat, self } = view;
  const position = chat.positions.get(id);
  if (position === undefined) return false;
  const message = chat.messages[position];
  if (!message || message.hiddenFor?.has(self.userId)) return false;
  message.hiddenFor ??= new Set();
  message.hiddenFor.add(self.userId);

  const activity = chat.activity.get(self.userId);
  if (!activity) return true;
  if (message.senderId !== self.userId && position > readPosition(view)) activity.unread--;
  if (activity.latest === message) {
    activity.latest = undefined;
    for (let i = position - 1; i >= 0; i--) {
      const previous = chat.messages[i];
      if (!previous || previous.hiddenFor?.has(self.userId)) continue;
      activity.latest = previous;
      break;
    }
  }
  return true;
}

/** Обновляет позицию и снимает ручную отметку. Возвращает true при изменении состояния. */
export function advanceReadPosition(view: ChatView, id: string): boolean {
  const { chat, self } = view;
  const previous = readPosition(view);
  const next = messagePosition(view, id);
  if (next < previous || (next === previous && !self.markedUnread)) return false;

  const activity = chat.activity.get(self.userId);
  // Выбираем меньший диапазон для подсчёта — прочитанные сообщения или оставшиеся.
  if (activity && next - previous <= chat.messages.length - next - 1) {
    for (let i = previous + 1; i <= next; i++) {
      const message = chat.messages[i];
      if (message && message.senderId !== self.userId && !message.hiddenFor?.has(self.userId)) {
        activity.unread--;
      }
    }
  } else {
    chat.activity.delete(self.userId);
  }
  self.readMessageId = id;
  self.markedUnread = false;
  return true;
}

/** Находит последнее видимое сообщение и считает только входящие после позиции чтения. */
export function chatActivity(view: ChatView) {
  const { chat, self } = view;
  const cached = chat.activity.get(self.userId);
  if (cached) return cached;
  const read = readPosition(view);
  let latest: ChatMessageRecord | undefined;
  let unread = 0;
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    if (i <= read && latest) break;
    const message = chat.messages[i];
    if (!message || message.hiddenFor?.has(self.userId)) continue;
    latest ??= message;
    if (i > read && message.senderId !== self.userId) unread++;
  }
  const activity = { latest, unread };
  chat.activity.set(self.userId, activity);
  return activity;
}
