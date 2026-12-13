import type { ChatRecord, ChatView } from '../chats/chats.types.js';

/** Личные диалоги по ID и по собеседнику каждого участника. @internal */
export class ChatIndex {
  readonly #byId = new Map<string, ChatRecord>();
  readonly #byUser = new Map<string, Map<string, ChatView>>();

  /** Запись через save и remove сохраняет согласованность обоих индексов. */
  get byId(): ReadonlyMap<string, ChatRecord> {
    return this.#byId;
  }

  /** Включает скрытые диалоги, чтобы при повторном открытии не создать дубликат. */
  forUser(userId: string): ReadonlyMap<string, ChatView> | undefined {
    return this.#byUser.get(userId);
  }

  /** При одинаковых показаниях часов порядок вставки определяет последний активный чат. */
  save(chat: ChatRecord): void {
    const [a, b] = chat.participants;
    this.#byId.delete(chat.id);
    this.#byId.set(chat.id, chat);
    this.#saveView({ chat, self: a, other: b });
    this.#saveView({ chat, self: b, other: a });
  }

  /** Перемещает диалог в конец списка участника. */
  #saveView(view: ChatView): void {
    const { self, other } = view;
    let dialogs = this.#byUser.get(self.userId);
    if (!dialogs) {
      dialogs = new Map();
      this.#byUser.set(self.userId, dialogs);
    }
    dialogs.delete(other.userId);
    dialogs.set(other.userId, view);
  }

  /** Удаляет диалог из обоих списков, когда он скрыт у всех участников. */
  remove(chat: ChatRecord): void {
    const [a, b] = chat.participants;
    this.#byId.delete(chat.id);
    this.#byUser.get(a.userId)?.delete(b.userId);
    this.#byUser.get(b.userId)?.delete(a.userId);
  }
}
