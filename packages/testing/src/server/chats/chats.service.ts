import type {
  ChatActionType,
  ChatFileLink,
  ForwardChatMessagesInput,
  SetChatReactionsInput,
} from 'itd-api';
import { MockDomainError } from '../shared/domain.errors.js';
import type { MockStore } from '../store/mock.store.js';
import { blocked, canMessage } from '../users/users.privacy.js';
import type { UserService } from '../users/users.service.js';
import type { ChatDelivery } from './chats.delivery.js';
import type { ChatMutation } from './chats.events.js';
import { replaceAttachments } from './chats.media.js';
import { replaceReactions } from './chats.reactions.js';
import type {
  ChatMessageRecord,
  ChatParticipant,
  ChatRecord,
  ChatView,
  ForwardSource,
  MessageContent,
  NewMessage,
} from './chats.types.js';
import {
  advanceReadPosition,
  appendMessage,
  chatActivity,
  clientKey,
  createChat,
  hideMessage,
  requireContent,
  requireMessage,
  visibleMessage,
} from './chats.utils.js';

/** Поля диалога, изменяемые только для текущего участника. */
type Settings = Pick<ChatParticipant, 'isPinned' | 'isMuted' | 'markedUnread' | 'isRequest'>;

/** Определяет текущего участника и собеседника независимо от порядка в seed. */
function viewOf(chat: ChatRecord, userId: string): ChatView | undefined {
  const [a, b] = chat.participants;
  if (a.userId === userId) return { chat, self: a, other: b };
  if (b.userId === userId) return { chat, self: b, other: a };
  return undefined;
}

/** Тот же диалог с настройками и видимостью собеседника. */
function otherView({ chat, self, other }: ChatView): ChatView {
  return { chat, self: other, other: self };
}

/** Личные диалоги и права участников. @internal */
export class ChatService {
  readonly #store: MockStore;
  readonly #users: UserService;

  /** Журнал и доставка изменений участникам диалогов. */
  readonly events: ChatDelivery;

  constructor(store: MockStore, users: UserService, events: ChatDelivery) {
    this.#store = store;
    this.#users = users;
    this.events = events;
  }

  /** Для общего изменения каждый участник получает собственное представление диалога. */
  #changed(view: ChatView, change: ChatMutation): void {
    this.events.publish(view, change);
    this.events.publish(otherView(view), change);
  }

  /** Скрывает диалог от посторонних и от участника, удалившего его у себя. */
  require(chatId: string, userId: string): ChatView {
    const chat = this.#store.chats.byId.get(chatId);
    const view = chat && viewOf(chat, userId);
    if (!view || view.self.deleted) throw MockDomainError.notFound('Чат не найден');
    return view;
  }

  /** Повторное открытие возвращает тот же диалог без восстановления удалённой истории. */
  open(userId: string, targetId: string) {
    if (userId === targetId) throw MockDomainError.validation('Укажите собеседника');
    this.#requireMessaging(userId, targetId);
    const view = this.#store.chats.forUser(userId)?.get(targetId);
    if (view) {
      if (view.self.deleted) {
        view.self.deleted = false;
        this.events.publish(view, { type: 'chat_created' });
      }
      return { view, created: false };
    }
    const chat = createChat(this.#store.nextChatId(), [{ userId }, { userId: targetId }]);
    this.#store.chats.save(chat);
    const created = this.require(chat.id, userId);
    this.#changed(created, { type: 'chat_created' });
    return { view: created, created: true };
  }

  /** Проверяет актуальные права при открытии и при отправке в уже существующий диалог. */
  #requireMessaging(senderId: string, recipientId: string): void {
    const sender = this.#users.get(senderId);
    const recipient = this.#users.get(recipientId);
    if (!sender || !recipient || recipient.deactivated)
      throw MockDomainError.notFound('Пользователь не найден');
    if (!canMessage(sender, recipient))
      throw MockDomainError.forbidden('Нельзя написать этому пользователю');
  }

  /** Для действий собеседника действуют те же ограничения, что и для отправки сообщений. */
  sendAction(view: ChatView, action: ChatActionType, progress?: number): void {
    this.#requireMessaging(view.self.userId, view.other.userId);
    this.events.action(view, action, progress);
  }

  /** Перебирает доступные участнику диалоги без удалённых у него. */
  *#dialogs(userId: string) {
    for (const view of this.#store.chats.forUser(userId)?.values() ?? []) {
      if (!view.self.deleted) yield view;
    }
  }

  /** Закреплённые диалоги идут первыми. Внутри группы важна дата последнего видимого сообщения. */
  list(userId: string, before: string | null, limit: number) {
    const items = [...this.#dialogs(userId)]
      .reverse()
      .map((view) => ({ view, ...chatActivity(view) }));
    items.sort(
      (a, b) =>
        Number(b.view.self.isPinned) - Number(a.view.self.isPinned) ||
        (b.latest?.createdAt ?? '').localeCompare(a.latest?.createdAt ?? ''),
    );
    const start = before ? items.findIndex(({ view }) => view.chat.id === before) + 1 : 0;
    if (before && !start) throw MockDomainError.validation('Неизвестный курсор чатов');
    const page = items.slice(start, start + limit);
    return {
      page,
      nextBefore: start + limit < items.length ? page.at(-1)?.view.chat.id : null,
    };
  }

  /** Ручная отметка влияет на число чатов, но не добавляет сообщений. */
  unread(userId: string) {
    let total = 0;
    let chatsWithUnread = 0;
    for (const view of this.#dialogs(userId)) {
      const { unread } = chatActivity(view);
      total += unread;
      if (unread || view.self.markedUnread) chatsWithUnread++;
    }
    return { total, chatsWithUnread };
  }

  /** Меняет личную настройку без повторного увеличения счётчика при том же значении. */
  setSetting(view: ChatView, key: keyof Settings, value: boolean): void {
    if (view.self[key] === value) return;
    view.self[key] = value;
    this.events.publish(view, { type: 'chat_settings' });
  }

  /** Ссылки выдаются только для вложений, видимых участнику в этом чате. */
  fileLinks(view: ChatView, ids: readonly string[]): ChatFileLink[] {
    const pending = new Set(ids);
    const links = new Map<string, ChatFileLink>();
    for (const message of view.chat.withAttachments) {
      if (!pending.size) break;
      if (message.hiddenFor?.has(view.self.userId)) continue;
      for (const { fileId, url } of message.attachments) {
        if (pending.delete(fileId)) links.set(fileId, { fileId, url, expiresIn: 3600 });
      }
    }
    return ids.flatMap((id) => links.get(id) ?? []);
  }

  /** Позиция чтения может двигаться только вперёд, даже после удаления сообщения. */
  markRead(view: ChatView, id: string): void {
    const previous = view.self.readMessageId;
    if (!advanceReadPosition(view, id)) return;
    const self = this.#users.get(view.self.userId);
    const other = this.#users.get(view.other.userId);
    if (previous === id || !self || !other || blocked(self, other)) {
      this.events.publish(view, { type: 'chat_settings' });
      return;
    }
    view.chat.readReceipts.set(view.self.userId, id);
    this.#changed(view, { type: 'messages_read', userId: view.self.userId, messageId: id });
  }

  /** Повтор с тем же клиентским ID от одного отправителя возвращает прежнее сообщение. */
  send(view: ChatView, input: NewMessage, forwardedFrom: ForwardSource | null = null) {
    const { chat, self, other } = view;
    this.#requireMessaging(self.userId, other.userId);
    if (input.clientMessageId) {
      const message = chat.clientMessages.get(clientKey(self.userId, input.clientMessageId));
      if (message) return { message, replayed: true };
    }
    if (input.replyToId != null) requireMessage(view, input.replyToId);
    const message = appendMessage(
      chat,
      this.#store.nextMessageId(),
      { ...input, senderId: self.userId },
      this.#store.now(),
    );
    message.forwardedFrom = forwardedFrom;
    other.deleted = false;
    this.#store.chats.save(chat);
    this.#changed(view, { type: 'new_message', message });
    return { message, replayed: false };
  }

  /** Разрешает правку автору видимого сообщения. Пустой список снимает разметку или вложения. */
  edit(view: ChatView, id: string, content: MessageContent): ChatMessageRecord {
    this.#requireMessaging(view.self.userId, view.other.userId);
    const message = requireMessage(view, id);
    if (message.senderId !== view.self.userId) {
      throw MockDomainError.forbidden('Нельзя изменить чужое сообщение');
    }
    requireContent({ ...message, ...content });
    message.text = content.text;
    if (content.entities) message.entities = content.entities;
    if (content.attachments) replaceAttachments(view.chat, message, content.attachments);
    message.editedAt = this.#store.now();
    this.#changed(view, { type: 'message_edited', message });
    return message;
  }

  /** Пересылка копирует текст, разметку и вложения без реакций исходного чата. */
  forward(view: ChatView, input: ForwardChatMessagesInput) {
    const source = this.require(input.sourceChatId, view.self.userId);
    const ok: { source: ChatMessageRecord; message: ChatMessageRecord }[] = [];
    const failed: string[] = [];
    for (const id of input.messageIds) {
      const original = visibleMessage(source, id);
      if (!original) {
        failed.push(id);
        continue;
      }
      const clientMessageId = input.clientMessageIds?.[id];
      const { message } = this.send(
        view,
        {
          text: original.text,
          entities: original.entities,
          attachments: original.attachments,
          ...(clientMessageId && { clientMessageId }),
        },
        { chatId: source.chat.id, messageId: id, senderId: original.senderId },
      );
      ok.push({ source: original, message });
    }
    return { ok, failed };
  }

  /** Скрывает доступные сообщения и возвращает неизвестные или уже скрытые ID в `failed`. */
  deleteMessages(view: ChatView, ids: readonly string[], everyone: boolean) {
    const other = otherView(view);
    const ok: string[] = [];
    const otherIds: string[] = [];
    const failed: string[] = [];
    for (const id of ids) {
      if (!hideMessage(view, id)) {
        failed.push(id);
        continue;
      }
      if (everyone && hideMessage(other, id)) otherIds.push(id);
      ok.push(id);
    }
    if (ok.length) {
      this.events.publish(view, { type: 'messages_deleted', messageIds: ok });
    }
    if (otherIds.length) {
      this.events.publish(other, { type: 'messages_deleted', messageIds: otherIds });
    }
    return { ok, failed };
  }

  /** Удаление чата дополнительно скрывает его из списка до следующей переписки. */
  clear(view: ChatView, everyone: boolean, remove = false): void {
    const notifyOther = everyone && !view.other.deleted;
    for (const member of everyone ? view.chat.participants : [view.self]) {
      for (const message of view.chat.messages) {
        message.hiddenFor ??= new Set();
        message.hiddenFor.add(member.userId);
      }
      view.chat.activity.set(member.userId, { latest: undefined, unread: 0 });
      member.readMessageId = null;
      view.chat.readReceipts.delete(member.userId);
      member.markedUnread = false;
      if (remove) member.deleted = true;
    }
    if (view.chat.participants.every((member) => member.deleted)) {
      this.#store.chats.remove(view.chat);
    }
    const change: ChatMutation = { type: remove ? 'chat_deleted' : 'history_cleared' };
    if (notifyOther) this.#changed(view, change);
    else this.events.publish(view, change);
  }

  /** Заменяет выбор участника при совпадении версии реакций. */
  setReactions(view: ChatView, id: string, input: SetChatReactionsInput): ChatMessageRecord {
    this.#requireMessaging(view.self.userId, view.other.userId);
    const message = requireMessage(view, id);
    if (replaceReactions(message, view.self.userId, input)) {
      this.#changed(view, { type: 'message_reactions', message });
    }
    return message;
  }
}
