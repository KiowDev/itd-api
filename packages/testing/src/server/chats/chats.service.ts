import type { ChatFileLink, ForwardChatMessagesInput, SetChatReactionsInput } from 'itd-api';
import { MockDomainError } from '../shared/domain.errors.js';
import type { MockStore } from '../store/mock.store.js';
import type { UserService } from '../users/users.service.js';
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

/** Личные диалоги и права участников. @internal */
export class ChatService {
  readonly #store: MockStore;
  readonly #users: UserService;

  constructor(store: MockStore, users: UserService) {
    this.#store = store;
    this.#users = users;
  }

  /** Номер последнего изменения чатов пользователя с момента загрузки seed. */
  sequence(userId: string): number {
    return this.#store.chatSequences.get(userId) ?? 0;
  }

  /** Учитывает личные изменения только у их инициатора. */
  #changed(view: ChatView, everyone = true): void {
    for (const { userId } of everyone ? view.chat.participants : [view.self]) {
      this.#store.chatSequences.set(userId, this.sequence(userId) + 1);
    }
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
    this.#requireActive(targetId);
    const view = this.#store.chats.forUser(userId)?.get(targetId);
    if (view) {
      if (view.self.deleted) {
        view.self.deleted = false;
        this.#changed(view, false);
      }
      return { view, created: false };
    }
    const chat = createChat(this.#store.nextChatId(), [{ userId }, { userId: targetId }]);
    this.#store.chats.save(chat);
    const created = this.require(chat.id, userId);
    this.#changed(created);
    return { view: created, created: true };
  }

  /** Деактивированному пользователю нельзя открыть диалог или отправить сообщение. */
  #requireActive(userId: string): void {
    if (!this.#users.isActive(userId)) throw MockDomainError.notFound('Пользователь не найден');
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
    this.#changed(view, false);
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
    if (advanceReadPosition(view, id)) this.#changed(view);
  }

  /** Повтор с тем же клиентским ID от одного отправителя возвращает прежнее сообщение. */
  send(view: ChatView, input: NewMessage, forwardedFrom: ForwardSource | null = null) {
    const { chat, self, other } = view;
    this.#requireActive(other.userId);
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
    this.#changed(view);
    return { message, replayed: false };
  }

  /** Разрешает правку автору видимого сообщения. Пустой список снимает разметку или вложения. */
  edit(view: ChatView, id: string, content: MessageContent): ChatMessageRecord {
    const message = requireMessage(view, id);
    if (message.senderId !== view.self.userId) {
      throw MockDomainError.forbidden('Нельзя изменить чужое сообщение');
    }
    requireContent({ ...message, ...content });
    Object.assign(message, content);
    if (message.attachments.length) view.chat.withAttachments.add(message);
    else view.chat.withAttachments.delete(message);
    message.editedAt = this.#store.now();
    this.#changed(view);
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
    const ok: string[] = [];
    const failed: string[] = [];
    for (const id of ids) {
      const message = visibleMessage(view, id);
      if (!message) {
        failed.push(id);
        continue;
      }
      message.hiddenFor ??= new Set();
      message.hiddenFor.add(view.self.userId);
      if (everyone) message.hiddenFor.add(view.other.userId);
      ok.push(id);
    }
    if (ok.length) {
      if (everyone) view.chat.activity.clear();
      else view.chat.activity.delete(view.self.userId);
      this.#changed(view, everyone);
    }
    return { ok, failed };
  }

  /** Удаление чата дополнительно скрывает его из списка до следующей переписки. */
  clear(view: ChatView, everyone: boolean, remove = false): void {
    for (const member of everyone ? view.chat.participants : [view.self]) {
      for (const message of view.chat.messages) {
        message.hiddenFor ??= new Set();
        message.hiddenFor.add(member.userId);
      }
      view.chat.activity.set(member.userId, { latest: undefined, unread: 0 });
      member.readMessageId = null;
      member.markedUnread = false;
      if (remove) member.deleted = true;
    }
    if (view.chat.participants.every((member) => member.deleted)) {
      this.#store.chats.remove(view.chat);
    }
    this.#changed(view, everyone);
  }

  /** Заменяет выбор участника при совпадении версии реакций. */
  setReactions(view: ChatView, id: string, input: SetChatReactionsInput): ChatMessageRecord {
    const message = requireMessage(view, id);
    if (replaceReactions(message, view.self.userId, input)) this.#changed(view);
    return message;
  }
}
