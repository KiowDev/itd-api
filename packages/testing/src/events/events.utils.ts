import type { ChatUpdate, EventContext, NotificationEventContext } from 'itd-api';
import type { WaitForUpdateOptions } from './events.types.js';

/** Поток, передающий контекст обновления обработчику. */
type UpdateStream<C> = { onUpdate(handler: (context: C) => void | Promise<void>): () => void };

/** Канал, передающий само обновление подписчикам события `update`. */
type UpdateChannel<T> = { on(event: 'update', handler: (update: T) => void): () => void };

/** Дожидается первого подходящего контекста потока. */
export function waitForUpdate<C extends EventContext = NotificationEventContext>(
  stream: UpdateStream<C>,
  options?: WaitForUpdateOptions<C>,
): Promise<C>;
/** Дожидается обновления канала, включая события, восстановленные после обрыва. */
export function waitForUpdate(
  stream: UpdateChannel<ChatUpdate>,
  options?: WaitForUpdateOptions<ChatUpdate>,
): Promise<ChatUpdate>;
export function waitForUpdate<C extends EventContext | ChatUpdate>(
  stream: UpdateStream<C> | UpdateChannel<C>,
  options: WaitForUpdateOptions<C> = {},
): Promise<C> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(options.signal.reason);
      return;
    }

    let unsubscribe = () => {};
    const onAbort = () => {
      unsubscribe();
      reject(options.signal?.reason);
    };
    const handle = (context: C) => {
      try {
        if (options.predicate && !options.predicate(context)) return;
        resolve(context);
      } catch (error) {
        reject(error);
      }
      unsubscribe();
      options.signal?.removeEventListener('abort', onAbort);
    };
    unsubscribe = 'onUpdate' in stream ? stream.onUpdate(handle) : stream.on('update', handle);
    options.signal?.addEventListener('abort', onAbort, { once: true });
  });
}
