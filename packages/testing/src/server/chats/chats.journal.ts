import { type ChatMutation, chatEvent } from './chats.events.js';
import type { ChatView } from './chats.types.js';

/** Максимум сохраняемых изменений одного пользователя. */
const CAPACITY = 1_000;

/** Событие и сводка для восстановления состояния на границе страницы. */
type Entry = NonNullable<ReturnType<typeof chatEvent>>;

/** Кольцевой журнал одного пользователя. Номера начинаются с 1 и не зависят от seed. @internal */
export class ChatJournal {
  readonly #entries: Entry[] = [];
  #sequence = 0;

  /** Последний выданный номер, общий для REST и WebSocket. */
  get sequence(): number {
    return this.#sequence;
  }

  /** Возвращает кадр для немедленной доставки всем сессиям пользователя. */
  append(view: ChatView, change: ChatMutation) {
    const entry = chatEvent(view, change, this.#sequence + 1);
    if (!entry) return;
    this.#entries[this.#sequence % CAPACITY] = entry;
    this.#sequence++;
    return entry.event;
  }

  /** Читает изменения строго после курсора и последнюю сводку каждого затронутого диалога. */
  page(since: number, limit: number) {
    if (since < this.#sequence - this.#entries.length || since > this.#sequence) {
      return { events: [], next_event_seq: this.#sequence, reset_required: true };
    }
    const next = Math.min(this.#sequence, since + limit);
    const events: Entry['event'][] = [];
    const chats = new Map<string, NonNullable<Entry['summary']>>();
    for (let i = since; i < next; i++) {
      const entry = this.#entries[i % CAPACITY];
      if (!entry) throw new Error('В журнале пропущено событие');
      events.push(entry.event);
      if (entry.summary) chats.set(entry.event.chat_id, entry.summary);
      else chats.delete(entry.event.chat_id);
    }
    return {
      events,
      next_event_seq: next,
      reset_required: false,
      ...(chats.size && { chats: [...chats.values()] }),
    };
  }
}
