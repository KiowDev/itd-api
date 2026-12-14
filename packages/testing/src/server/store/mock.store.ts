import type { ItdClock, ShopProduct } from 'itd-api';
import type { CommentRecord } from '../comments/comments.types.js';
import type { ChatUpload, FileRecord } from '../files/files.types.js';
import type { NotificationRecord } from '../notifications/notifications.types.js';
import type { PostRecord } from '../posts/posts.types.js';
import type { ShopAccessRecord, ShopOrderReceipt, ShopOrderRecord } from '../shop/shop.types.js';
import type { UserRecord } from '../users/users.types.js';
import { ChatIndex } from './chat.index.js';
import type { MockStoreContents } from './store.types.js';

/** Сквозной генератор идентификаторов, пропускающий уже занятые значения. */
class IdSequence {
  #next: number;
  readonly #format: (value: number) => string;

  constructor(format: (value: number) => string, start = 1) {
    this.#format = format;
    this.#next = start;
  }

  reset(start: number): void {
    this.#next = start;
  }

  next(taken: (id: string) => boolean): string {
    let id: string;
    do id = this.#format(this.#next++);
    while (taken(id));
    return id;
  }
}

/** Хранилище данных mock-server: коллекции записей, генераторы идентификаторов и часы. @internal */
export class MockStore {
  users = new Map<string, UserRecord>();
  posts = new Map<string, PostRecord>();
  comments = new Map<string, CommentRecord>();
  notifications: NotificationRecord[] = [];
  chats = new ChatIndex();
  readonly files = new Map<string, FileRecord>();
  readonly chatUploads = new Map<string, ChatUpload>();
  shopProducts = new Map<string, ShopProduct>();
  shopOrders = new Map<string, ShopOrderRecord>();
  readonly shopAccess = new Map<string, ShopAccessRecord>();
  readonly shopIdempotency = new Map<string, ShopOrderReceipt>();
  readonly clock: ItdClock;
  readonly #postIds = new IdSequence((value) => `post-${value}`);
  readonly #commentIds = new IdSequence((value) => `comment-${value}`);
  readonly #notificationIds = new IdSequence((value) => `notification-${value}`);
  #seededNotificationIds = new Set<string>();
  readonly #chatIds = new IdSequence((value) => `chat-${value}`);
  readonly #messageIds = new IdSequence((value) => `message-${value}`);
  #seededMessageIds = new Set<string>();
  readonly #fileIds = new IdSequence((value) => `mock-file-${value}`);
  readonly #reservedFileIds = new Set<string>();
  readonly #uploadIds = new IdSequence((value) => `upload-${value}`);
  readonly #shopOrderNumbers = new IdSequence((value) => `SHOP-${String(value).padStart(6, '0')}`);

  constructor(clock: ItdClock) {
    this.clock = clock;
  }

  now(): string {
    return new Date(this.clock.now()).toISOString();
  }

  nextPostId(): string {
    return this.#postIds.next((id) => this.posts.has(id));
  }

  nextCommentId(): string {
    return this.#commentIds.next((id) => this.comments.has(id));
  }

  nextNotificationId(): string {
    return this.#notificationIds.next((id) => this.#seededNotificationIds.has(id));
  }

  /** Выдаёт ID диалога, пропуская занятые в хранилище значения. */
  nextChatId(): string {
    return this.#chatIds.next((id) => this.chats.byId.has(id));
  }

  /** Выдаёт сквозной ID сообщения для всех диалогов с учётом ID из seed. */
  nextMessageId(): string {
    return this.#messageIds.next((id) => this.#seededMessageIds.has(id));
  }

  /** Вложения с готовыми ID и загрузки используют одно пространство имён. */
  reserveFileId(id: string): void {
    if (id.startsWith('mock-file-')) this.#reservedFileIds.add(id);
  }

  /** Общая последовательность для обычной загрузки и загрузки по частям. */
  nextFileId(): string {
    return this.#fileIds.next((id) => this.#reservedFileIds.has(id));
  }

  /** Номер загрузки не переиспользуется после её завершения. */
  nextUploadId(): string {
    return this.#uploadIds.next((id) => this.chatUploads.has(id));
  }

  nextShopOrderNumber(): string {
    return this.#shopOrderNumbers.next((number) => this.shopOrders.has(number));
  }

  /** Заменяет все данные. Временные доступы магазина при этом сбрасываются. */
  load(contents: MockStoreContents): void {
    this.users = contents.users;
    this.posts = contents.posts;
    this.comments = contents.comments;
    this.notifications = contents.notifications;
    this.#seededNotificationIds = new Set(contents.notifications.map(({ id }) => id));
    this.chats = contents.chats;
    this.files.clear();
    this.#fileIds.reset(1);
    this.#reservedFileIds.clear();
    for (const records of [this.posts, this.comments]) {
      for (const { attachments } of records.values()) {
        for (const file of attachments) this.reserveFileId(file.id);
      }
    }
    for (const chat of this.chats.byId.values()) {
      for (const { attachments } of chat.withAttachments) {
        for (const file of attachments) this.reserveFileId(file.fileId);
      }
    }
    this.chatUploads.clear();
    this.#uploadIds.reset(1);
    this.#seededMessageIds = contents.seededMessageIds;
    this.shopProducts = contents.shopProducts;
    this.shopOrders = contents.shopOrders;
    this.shopAccess.clear();
    this.shopIdempotency.clear();
    this.#postIds.reset(contents.postSequence);
    this.#commentIds.reset(contents.commentSequence);
    this.#notificationIds.reset(contents.notificationSequence);
    this.#chatIds.reset(contents.chats.byId.size + 1);
    this.#messageIds.reset(contents.seededMessageIds.size + 1);
    this.#shopOrderNumbers.reset(contents.shopOrderSequence);
  }
}
