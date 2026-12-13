import { type ChatAttachment, ChatMediaCategory, type ChatMediaPage } from 'itd-api';
import { MockDomainError } from '../shared/domain.errors.js';
import type { ChatMessageRecord, ChatRecord, ChatView } from './chats.types.js';
import { requireMessage, visibleMessage } from './chats.utils.js';

/** Звуковая волна отличает голосовую запись от обычного аудиофайла. */
function categoryOf(file: ChatAttachment): ChatMediaCategory {
  const mime = file.mime?.toLowerCase();
  if (mime?.startsWith('image/') || mime?.startsWith('video/')) return ChatMediaCategory.Media;
  if (mime?.startsWith('audio/'))
    return file.waveform ? ChatMediaCategory.Voice : ChatMediaCategory.Music;
  return ChatMediaCategory.Files;
}

/** Позиция следующего вложения внутри сообщения нужна, когда страница разделила альбом. */
function mediaPosition(
  { chat, self }: ChatView,
  before: string | null,
  category: ChatMediaCategory,
) {
  if (before === null) return { position: chat.messages.length - 1, offset: 0 };
  const separator = before.indexOf(':');
  const raw = before.slice(0, separator);
  const offset = Number(raw);
  const position = chat.positions.get(before.slice(separator + 1));
  const message = position === undefined ? undefined : chat.messages[position];
  const file = message?.attachments[offset - 1];
  if (
    separator < 1 ||
    raw !== String(offset) ||
    position === undefined ||
    message?.hiddenFor?.has(self.userId) ||
    !file ||
    categoryOf(file) !== category
  ) {
    throw MockDomainError.validation('Неизвестный курсор вложений');
  }
  return { position, offset };
}

/** От новых сообщений к старым, внутри сообщения — в порядке отправки файлов. */
export function mediaBefore(
  view: ChatView,
  category: ChatMediaCategory,
  before: string | null,
  limit: number,
): ChatMediaPage {
  const { chat, self } = view;
  const { position, offset } = mediaPosition(view, before, category);
  const items: ChatMediaPage['items'] = [];
  if (!chat.withAttachments.size) return { items, nextBefore: null };
  let nextBefore: string | null = null;
  for (let i = position; i >= 0; i--) {
    const message = chat.messages[i];
    if (!message?.attachments.length || message.hiddenFor?.has(self.userId)) continue;
    for (let j = i === position ? offset : 0; j < message.attachments.length; j++) {
      const file = message.attachments[j];
      if (!file || categoryOf(file) !== category) continue;
      if (items.length === limit) return { items, nextBefore };
      const { id, senderId, createdAt } = message;
      items.push({ messageId: id, senderId, createdAt, file });
      if (items.length === limit) nextBefore = `${j + 1}:${id}`;
    }
  }
  return { items, nextBefore: null };
}

/** Сообщение может содержать голосовую запись вместе с другими файлами. */
export function isVoice(file: ChatAttachment): boolean {
  return categoryOf(file) === ChatMediaCategory.Voice;
}

/** При замене голосовой записи прежние отметки прослушивания больше не применимы. */
export function replaceAttachments(
  chat: ChatRecord,
  message: ChatMessageRecord,
  files: readonly ChatAttachment[],
): void {
  if (message.heardBy) {
    const previous = message.attachments.filter(isVoice);
    const current = files.filter(isVoice);
    if (
      previous.length !== current.length ||
      previous.some((file, i) => file.fileId !== current[i]?.fileId)
    ) {
      delete message.heardBy;
    }
  }
  message.attachments = files;
  if (files.length) chat.withAttachments.add(message);
  else chat.withAttachments.delete(message);
}

/** Личная отметка прослушивания не сдвигает позицию чтения диалога. */
export function markHeard(view: ChatView, id: string): void {
  const message = requireMessage(view, id);
  if (!message.attachments.some(isVoice))
    throw MockDomainError.validation('В сообщении нет голосовой записи');
  message.heardBy ??= new Set();
  message.heardBy.add(view.self.userId);
}

/** Возвращает видимые прослушанные сообщения без повторов в порядке запроса. */
export function heardMessages(view: ChatView, ids: readonly string[]): string[] {
  return [...new Set(ids)].filter((id) => visibleMessage(view, id)?.heardBy?.has(view.self.userId));
}
