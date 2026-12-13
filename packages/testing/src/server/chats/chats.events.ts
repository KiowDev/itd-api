import { ChatUpdateType } from 'itd-api';
import { chatSummary, historyMessage, messageReactions } from './chats.presenter.js';
import type { ChatMessageRecord, ChatView } from './chats.types.js';
import { visibleMessage } from './chats.utils.js';

/** Изменение диалога до формирования события для конкретного участника. @internal */
export type ChatMutation =
  | { type: 'chat_created' | 'chat_deleted' | 'history_cleared' | 'chat_settings' }
  | { type: 'messages_read'; userId: string; messageId: string }
  | { type: 'messages_deleted'; messageIds: string[] }
  | { type: 'new_message' | 'message_edited' | 'message_reactions'; message: ChatMessageRecord };

/** Снимок данных события с учётом видимости цитат, личных настроек и выбора реакций. */
function eventFields(
  view: ChatView,
  change: ChatMutation,
  summary: ReturnType<typeof chatSummary>,
) {
  const { type } = change;
  switch (type) {
    case ChatUpdateType.ChatSettings:
      return {
        type,
        is_pinned: summary.is_pinned,
        is_muted: summary.is_muted,
        is_request: summary.is_request,
        marked_unread: summary.marked_unread,
      };
    case ChatUpdateType.MessagesRead:
      if (!visibleMessage(view, change.messageId)) return;
      return { type, user_id: change.userId, last_read_message: change.messageId };
    case ChatUpdateType.MessagesDeleted:
      return { type, message_ids: change.messageIds, new_last_message: summary.last_message };
    case ChatUpdateType.MessageReactions:
    case ChatUpdateType.MessageEdited:
    case ChatUpdateType.NewMessage: {
      if (change.message.hiddenFor?.has(view.self.userId)) return;
      if (type === ChatUpdateType.MessageReactions) {
        return { type, ...messageReactions(change.message, view.self.userId) };
      }
      const message = historyMessage(view, change.message);
      if (type === ChatUpdateType.NewMessage && change.message.senderId === view.self.userId) {
        return { type: ChatUpdateType.OwnMessages, messages: [message] };
      }
      return { type, message_id: change.message.id, message };
    }
    default:
      return { type };
  }
}

/** Формирует запись журнала и сводку на момент изменения. Скрытые изменения не расходуют номер. */
export function chatEvent(view: ChatView, change: ChatMutation, sequence: number) {
  if (view.self.deleted && change.type !== ChatUpdateType.ChatDeleted) return;
  const summary = chatSummary(view);
  const fields = eventFields(view, change, summary);
  if (!fields) return;
  return {
    event: {
      ...fields,
      chat_id: view.chat.id,
      event_seq: sequence,
      unread_count: summary.unread_count,
    },
    summary: view.self.deleted ? undefined : summary,
  };
}
