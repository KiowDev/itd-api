import type { ChatUpdate, EventContext, NotificationEventContext } from 'itd-api';

/** Отмена ожидания и отбор обновлений по данным, полученным от канала. */
export interface WaitForUpdateOptions<
  C extends EventContext | ChatUpdate = NotificationEventContext,
> {
  signal?: AbortSignal;
  predicate?: (context: C) => boolean;
}
