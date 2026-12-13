import { type ChatActionType, ChatUpdateType, type WebSocketLike } from 'itd-api';
import type { TokenAuthenticator } from '../shared/token.authenticator.js';
import type { MockStore } from '../store/mock.store.js';
import { blocked } from '../users/users.privacy.js';
import type { UserRecord } from '../users/users.types.js';
import type { ChatMutation } from './chats.events.js';
import { ChatJournal } from './chats.journal.js';
import { type ChatSocket, chatWebSocket } from './chats.socket.js';
import type { ChatView } from './chats.types.js';

/** Журналы изменений и подключённые сессии пользователей одного сервера. @internal */
export class ChatDelivery {
  readonly #journals = new Map<string, ChatJournal>();
  readonly #sessions = new Map<string, Set<ChatSocket>>();
  readonly #store: MockStore;
  readonly #auth: TokenAuthenticator;
  #webSocketImpl: WebSocketLike;

  constructor(store: MockStore, auth: TokenAuthenticator) {
    this.#store = store;
    this.#auth = auth;
    this.#webSocketImpl = this.#implementation();
  }

  /** Конструктор сокетов текущего состояния сервера для `events.chats.webSocketImpl`. */
  get webSocketImpl(): WebSocketLike {
    return this.#webSocketImpl;
  }

  /** Номер последнего события, доступного пользователю. */
  sequence(userId: string): number {
    return this.#journals.get(userId)?.sequence ?? 0;
  }

  /** Догружает пропущенные изменения, включая события до первого подключения. */
  updates(userId: string, since: number, limit: number) {
    return (this.#journals.get(userId) ?? new ChatJournal()).page(since, limit);
  }

  /** Записывает видимое изменение один раз независимо от количества сессий. */
  publish(view: ChatView, change: ChatMutation): void {
    const userId = view.self.userId;
    let journal = this.#journals.get(userId);
    if (!journal) {
      journal = new ChatJournal();
      this.#journals.set(userId, journal);
    }
    const event = journal.append(view, change);
    if (event) this.#send(userId, event);
  }

  /** Пользователь в сети, пока открыто хотя бы одно соединение. */
  online(userId: string, viewer: UserRecord): boolean {
    const user = this.#store.users.get(userId);
    return !!user && this.#sessions.has(userId) && !blocked(viewer, user);
  }

  /** Действия видит только собеседник с открытым диалогом. */
  action(view: ChatView, action: ChatActionType, progress?: number): void {
    if (view.other.deleted) return;
    this.#send(view.other.userId, {
      type: ChatUpdateType.Typing,
      chat_id: view.chat.id,
      user_id: view.self.userId,
      action,
      progress,
    });
  }

  /** Завершает сессии из-за обрыва связи (1006) или деактивации аккаунта (4003). */
  drop(userId: string): void {
    const code = this.#store.users.get(userId)?.deactivated ? 4003 : 1006;
    for (const socket of this.#sessions.get(userId) ?? []) socket.close(code);
  }

  /** Закрывает соединения и отклоняет отложенные подключения к прежнему состоянию сервера. */
  reset(): void {
    this.#webSocketImpl = this.#implementation();
    this.#journals.clear();
    const sessions = [...this.#sessions.values()];
    this.#sessions.clear();
    for (const sockets of sessions) {
      for (const socket of sockets) socket.close(4001);
    }
  }

  /** Старые настройки клиента не должны подключиться к новому seed при автоматическом повторе. */
  #implementation(): WebSocketLike {
    const implementation = chatWebSocket((socket, token) => {
      const user = this.#auth.byToken(token);
      if (implementation !== this.#webSocketImpl || !user || user.deactivated) {
        socket.close(4001);
        return;
      }
      const userId = user.profile.id;
      const sessions = this.#sessions.get(userId) ?? new Set<ChatSocket>();
      sessions.add(socket);
      this.#sessions.set(userId, sessions);
      socket.addEventListener(
        'close',
        () => {
          sessions.delete(socket);
          if (sessions.size || this.#sessions.get(userId) !== sessions) return;
          this.#sessions.delete(userId);
          this.#presence(userId, false);
        },
        { once: true },
      );
      if (sessions.size === 1) this.#presence(userId, true);
      socket.open();
    });
    return implementation;
  }

  /** Появление и уход собеседника не меняют позицию в журнале. */
  #presence(userId: string, online: boolean): void {
    const user = this.#store.users.get(userId);
    if (!user) return;
    for (const { other } of this.#store.chats.forUser(userId)?.values() ?? []) {
      const viewer = this.#store.users.get(other.userId);
      if (!viewer || other.deleted || blocked(user, viewer)) continue;
      this.#send(other.userId, { type: ChatUpdateType.Presence, user_id: userId, online });
    }
  }

  /** Сериализует кадр один раз для всех подключений получателя. */
  #send(userId: string, event: object): void {
    const sessions = this.#sessions.get(userId);
    if (!sessions) return;
    const frame = JSON.stringify(event);
    for (const socket of sessions) socket.receive(frame);
  }
}
