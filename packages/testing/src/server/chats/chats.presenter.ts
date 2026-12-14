import type { ChatMediaPage } from 'itd-api';
import type { HistoryPage } from './chats.history.js';
import { reactionCounts } from './chats.reactions.js';
import type { ChatService } from './chats.service.js';
import type { ChatMessageRecord, ChatView } from './chats.types.js';
import { chatActivity, visibleMessage } from './chats.utils.js';

/** Преобразует ID карточек и стикеров в поля ответа мессенджера. */
function entitiesOf(message: ChatMessageRecord) {
  return message.entities.map(({ postId, stickerId, ...entity }) => ({
    ...entity,
    post_id: postId,
    sticker_id: stickerId,
  }));
}

/** Сводка относительно участника, включая только видимую ему историю. */
export function chatSummary(view: ChatView, { latest, unread } = chatActivity(view)) {
  const { chat, self, other } = view;
  return {
    chat_id: chat.id,
    chat_type: 0,
    other_user_id: other.userId,
    unread_count: unread,
    marked_unread: self.markedUnread,
    is_pinned: self.isPinned,
    is_muted: self.isMuted,
    is_request: self.isRequest,
    my_read_message_id: self.readMessageId,
    other_read_message_id: chat.readReceipts.get(other.userId) ?? null,
    last_message: latest
      ? {
          id: latest.id,
          text: latest.text,
          sender_id: latest.senderId,
          at: latest.createdAt,
          attachment_count: latest.attachments.length,
          attachment_filename: latest.attachments[0]?.filename,
        }
      : null,
  };
}

/** Сводка реакций с версией для следующей записи и выбором текущего участника. */
export function messageReactions(message: ChatMessageRecord, userId: string) {
  return {
    message_id: message.id,
    reaction_version: String(message.reactionVersion),
    reactions: reactionCounts(message, userId).map(({ reaction, ...counts }) => ({
      ...counts,
      reaction:
        reaction.type === 'custom' ? { type: reaction.type, file_id: reaction.fileId } : reaction,
    })),
  };
}

/** Скрытая цитата не должна выдавать текст удалённого сообщения. */
export function historyMessage(view: ChatView, message: ChatMessageRecord) {
  const reply = message.replyToId && visibleMessage(view, message.replyToId);
  return {
    ...messageReactions(message, view.self.userId),
    sender_id: message.senderId,
    created_at: message.createdAt,
    edited_at: message.editedAt,
    text: message.text,
    attachments: message.attachments,
    entities: entitiesOf(message),
    client_message_id: message.clientMessageId,
    reply_to: reply ? { message_id: reply.id, sender_id: reply.senderId, text: reply.text } : null,
    forwarded_from_chat: message.forwardedFrom?.chatId,
    forwarded_from_msg: message.forwardedFrom?.messageId,
    forwarded_from_sender_id: message.forwardedFrom?.senderId,
  };
}

/** Формирует страницу истории с позициями чтения обоих участников. */
export function chatHistory(view: ChatView, page: HistoryPage, eventSeq: number) {
  const { self, other, chat } = view;
  const otherRead = chat.readReceipts.get(other.userId);
  const myLastRead = self.readMessageId ? { message_id: self.readMessageId } : null;
  const cursors = {
    ...(myLastRead && { [self.userId]: myLastRead }),
    ...(otherRead && { [other.userId]: { message_id: otherRead } }),
  };
  return {
    messages: page.items.map((message) => historyMessage(view, message)),
    event_seq: eventSeq,
    read_cursors: cursors,
    my_last_read: myLastRead,
    has_older: page.hasOlder,
    has_newer: page.hasNewer,
    target_message_id: page.around,
  };
}

/** Поля сообщения в галерее следуют формату мессенджера, метаданные файла сохраняются. */
export function chatMedia({ items, nextBefore }: ChatMediaPage) {
  return {
    items: items.map(({ messageId, senderId, createdAt, file }) => ({
      message_id: messageId,
      sender_id: senderId,
      created_at: createdAt,
      file,
    })),
    next_before: nextBefore,
  };
}

/** При повторной отправке возвращает исходные ID и время с признаком `replayed`. */
export function sentMessage(
  { message, replayed }: ReturnType<ChatService['send']>,
  eventSeq: number,
) {
  return {
    message_id: message.id,
    created_at: message.createdAt,
    client_message_id: message.clientMessageId,
    attachments: message.attachments,
    ...(replayed ? { replayed } : { event_seq: eventSeq }),
  };
}

/** Результат правки с актуальной разметкой и вложениями сообщения. */
export function editedMessage(message: ChatMessageRecord, eventSeq: number) {
  return {
    message_id: message.id,
    event_seq: eventSeq,
    edited_at: message.editedAt,
    entities: entitiesOf(message),
    attachments: message.attachments,
  };
}

/** Связывает ID исходных сообщений с копиями и отдельно возвращает неудачные пересылки. */
export function forwardedMessages({ ok, failed }: ReturnType<ChatService['forward']>) {
  return {
    ok: ok.map(({ source, message }) => ({
      source_message_id: source.id,
      message_id: message.id,
      created_at: message.createdAt,
      forwarded_from_sender_id: source.senderId,
    })),
    failed,
  };
}
