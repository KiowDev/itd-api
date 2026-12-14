import { ItdAbortError } from '../errors.js';

type AbortRequest = (reason: ItdAbortError) => void;

/** Владелец авторизованных запросов до следующей смены аккаунта. */
export class RequestAccount {
  /** Меняется при выдаче нового токена тому же пользователю. */
  tokenVersion = 0;
  readonly #waiting = new Set<AbortRequest>();
  #changed = false;

  /** Поздний ответ может завершить операцию, но не начать следующую попытку. */
  assertCurrent(): void {
    if (this.#changed) throw new ItdAbortError('Владелец авторизации изменился');
  }

  /** Отмена распространяется только на ожидание очереди или повтора. */
  track(abort: AbortRequest): () => void {
    this.assertCurrent();
    this.#waiting.add(abort);
    return () => this.#waiting.delete(abort);
  }

  /** Отменяет ожидания и запрещает новые попытки от прежнего владельца. */
  invalidate(): void {
    this.#changed = true;
    if (!this.#waiting.size) return;
    const reason = new ItdAbortError('Владелец авторизации изменился');
    for (const abort of this.#waiting) abort(reason);
    this.#waiting.clear();
  }
}
