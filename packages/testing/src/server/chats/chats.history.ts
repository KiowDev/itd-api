import { MockDomainError } from '../shared/domain.errors.js';
import type { ChatMessageRecord, ChatView } from './chats.types.js';

/** Окно видимой истории от новых сообщений к старым. @internal */
export interface HistoryPage {
  items: ChatMessageRecord[];
  hasOlder: boolean;
  hasNewer: boolean;
  around?: string;
}

/** Позиция в общей истории. Для скрытого сообщения возвращается та же ошибка, что для неизвестного. */
export function messagePosition({ chat, self }: ChatView, id: string): number {
  const index = chat.positions.get(id);
  if (index === undefined || chat.messages[index]?.hiddenFor?.has(self.userId)) {
    throw MockDomainError.notFound('Сообщение не найдено');
  }
  return index;
}

/** Читает не более одной страницы и одного дополнительного видимого сообщения. */
function collect({ chat, self }: ChatView, start: number, step: 1 | -1, limit: number) {
  const items: ChatMessageRecord[] = [];
  for (let i = start; i >= 0 && i < chat.messages.length; i += step) {
    const message = chat.messages[i];
    if (!message || message.hiddenFor?.has(self.userId)) continue;
    if (items.length === limit) return { items, more: true };
    items.push(message);
  }
  return { items, more: false };
}

/** Страница сообщений строго старше курсора. Без курсора начинается с последнего сообщения. */
export function historyBefore(view: ChatView, before: string | null, limit: number): HistoryPage {
  const start = before === null ? view.chat.messages.length : messagePosition(view, before);
  const { items, more } = collect(view, start - 1, -1, limit);
  return { items, hasOlder: more, hasNewer: before !== null };
}

/** У края истории добирает недостающие сообщения с другой стороны от цели. */
export function historyAround(view: ChatView, id: string, limit: number): HistoryPage {
  const index = messagePosition(view, id);
  const newer = collect(view, index + 1, 1, limit);
  const older = collect(view, index, -1, limit);
  const above = Math.max(
    limit - older.items.length,
    Math.min(Math.floor(limit / 2), newer.items.length),
  );
  const below = limit - above;
  return {
    items: [...newer.items.slice(0, above).reverse(), ...older.items.slice(0, below)],
    hasNewer: newer.more || newer.items.length > above,
    hasOlder: older.more || older.items.length > below,
    around: id,
  };
}
