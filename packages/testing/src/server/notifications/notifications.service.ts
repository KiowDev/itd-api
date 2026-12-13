import { MockDomainError } from '../shared/domain.errors.js';
import type { MockStore } from '../store/mock.store.js';
import { blocked } from '../users/users.privacy.js';
import { allowsNotification } from './notifications.settings.js';
import type { NotificationInput, NotificationRecord } from './notifications.types.js';

type NotificationListener = (record: NotificationRecord) => void;

/** Хранит уведомления и оповещает подписчиков о новых. Когда уведомлять, решают другие сервисы. @internal */
export class NotificationService {
  readonly #store: MockStore;
  readonly #listeners = new Set<NotificationListener>();

  constructor(store: MockStore) {
    this.#store = store;
  }

  /** Проверяет настройки до записи, чтобы список, счётчик и поток видели одни события. */
  notify(input: NotificationInput): NotificationRecord | undefined {
    const recipient = this.#store.users.get(input.recipientId);
    const actor = this.#store.users.get(input.actorId);
    if (
      !recipient ||
      !actor ||
      actor === recipient ||
      recipient.deactivated ||
      blocked(recipient, actor) ||
      !allowsNotification(recipient.notificationSettings, input.type)
    )
      return undefined;
    const createdAt = this.#store.now();
    const record: NotificationRecord = {
      id: this.#store.nextNotificationId(),
      userId: input.recipientId,
      type: input.type,
      actorIds: [input.actorId],
      entityId: input.entityId,
      parentEntityId: input.parentEntityId ?? null,
      preview: input.preview ?? null,
      isRead: false,
      createdAt,
      updatedAt: createdAt,
    };
    this.#store.notifications.unshift(record);
    for (const listener of this.#listeners) listener(record);
    return record;
  }

  /** Подписывает на новые уведомления. */
  onCreated(listener: NotificationListener): void {
    this.#listeners.add(listener);
  }

  /** Уведомления пользователя, сначала новые. */
  forUser(userId: string): NotificationRecord[] {
    return this.#store.notifications.filter((record) => record.userId === userId);
  }

  unreadCount(userId: string): number {
    return this.#store.notifications.filter((record) => record.userId === userId && !record.isRead)
      .length;
  }

  /** Возвращает, сколько уведомлений стало прочитанными. */
  markRead(userId: string, notificationId: string): number {
    const record = this.#store.notifications.find(
      (candidate) => candidate.userId === userId && candidate.id === notificationId,
    );
    if (!record) throw MockDomainError.notFound('Notification not found');
    return this.#setRead([record]);
  }

  markMany(userId: string, notificationIds: ReadonlySet<string>): number {
    return this.#setRead(this.forUser(userId).filter((record) => notificationIds.has(record.id)));
  }

  markAll(userId: string): number {
    return this.#setRead(this.forUser(userId));
  }

  #setRead(records: readonly NotificationRecord[]): number {
    let marked = 0;
    for (const record of records) {
      if (record.isRead) continue;
      record.isRead = true;
      record.updatedAt = this.#store.now();
      marked += 1;
    }
    return marked;
  }
}
