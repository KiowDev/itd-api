import {
  defineOperation,
  type FeatureOperationId,
  identityResult,
  type OperationContract,
  type OperationDefinition,
  type OperationMethod,
  RetrySafety,
} from '../core/operation.js';
import { DEFAULT_RATE_LIMIT_BUCKET, type RateLimitBucket } from './buckets.js';

/** Описание встроенной операции: та же форма, что знает ядро, но с именем известного бакета. */
export interface ItdOperationDefinition extends OperationDefinition {
  readonly bucket?: RateLimitBucket;
}

function freezeOperations<const T extends Record<string, ItdOperationDefinition>>(
  operations: T,
): Readonly<{ readonly [K in keyof T]: Readonly<T[K]> }> {
  for (const definition of Object.values(operations)) Object.freeze(definition);
  return Object.freeze(operations);
}

/**
 * Каталог встроенных операций.
 *
 * ID описывает смысл вызова и не меняется при переносе HTTP-пути. Method и retrySafety
 * хранятся здесь, чтобы resources, retry и плагины не вели независимые таблицы операций.
 */
export const OPERATIONS = freezeOperations({
  'auth.check': { method: 'GET', retrySafety: RetrySafety.Safe },
  'auth.captchaProvider': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'auth.captchaPage': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'account.getInfo': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'account.termsAcceptance': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'account.acceptTerms': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.password.set': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.email.attach': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.phone.attach': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.email.startChange': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.phone.startChange': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.verifyAttach': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.verifyChange': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.email.resendOtp': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.phone.resendOtp': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.phone.sync': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.phone.reverseOptions': { method: 'POST', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'account.phone.reverseStart': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.phone.reverseStatus': { method: 'POST', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'account.phone.reverseAttachComplete': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'auth',
  },
  'account.phone.reverseChangeComplete': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'auth',
  },
  'account.changes.requestProof': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'auth',
  },
  'account.changes.confirm': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.changes.wait': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.changes.pending': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'account.changes.cancelPending': {
    method: 'DELETE',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'auth',
  },
  'account.password.change': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'account.deactivate': { method: 'DELETE', retrySafety: RetrySafety.Unsafe },
  'account.restore': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'auth.phone.config': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'auth.phone.consent': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'auth.phone.start': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.phone.resume': { method: 'POST', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'auth.phone.verify': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.phone.password': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.phone.resetPassword': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.phone.resend': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.phone.reverseOptions': { method: 'POST', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'auth.phone.reverseStart': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.phone.reverseStatus': { method: 'POST', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'auth.phone.reverseComplete': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.signUp': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.signIn': { method: 'POST', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'auth.verifyOtp': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.resendOtp': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.refresh': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth.refresh' },
  'auth.logout': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.forgotPassword': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.resetPassword': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.sessions': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'auth' },
  'auth.revokeSession': { method: 'DELETE', retrySafety: RetrySafety.Unsafe, bucket: 'auth' },
  'auth.revokeOtherSessions': {
    method: 'DELETE',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'auth',
  },
  'auth.qrStart': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth.qr' },
  'auth.qrClaim': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth.qrClaim' },
  'auth.qrScan': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth.qr' },
  'auth.qrApprove': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth.qr' },
  'auth.qrReject': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'auth.qr' },

  'users.me': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'users' },
  'users.updateMe': {
    method: 'PUT',
    retrySafety: RetrySafety.Idempotent,
    bucket: 'users.updateMe',
  },
  'users.createProfile': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'users.get': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'users' },
  'users.checkUsername': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'users' },
  'users.whoToFollow': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'users' },
  'users.topClans': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'users' },
  'users.follow': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'users.follow' },
  'users.unfollow': { method: 'DELETE', retrySafety: RetrySafety.Unsafe, bucket: 'users.follow' },
  'users.followers': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'users' },
  'users.following': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'users' },
  'users.followStatus': { method: 'POST', retrySafety: RetrySafety.Safe },
  'users.block': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'users.unblock': { method: 'DELETE', retrySafety: RetrySafety.Unsafe },
  'users.blocked': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'users' },
  'users.getPrivacy': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'users' },
  'users.updatePrivacy': { method: 'PUT', retrySafety: RetrySafety.Idempotent },
  'users.messageAllowlist': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'users' },
  'users.addToMessageAllowlist': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'users.removeFromMessageAllowlist': { method: 'DELETE', retrySafety: RetrySafety.Unsafe },
  'users.pins': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'users' },
  'users.setPin': { method: 'PUT', retrySafety: RetrySafety.Idempotent },
  'users.removePin': { method: 'DELETE', retrySafety: RetrySafety.Unsafe },

  'posts.list': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'feed' },
  'posts.create': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'posts.create' },
  'posts.get': { method: 'GET', retrySafety: RetrySafety.Safe },
  'posts.update': { method: 'PUT', retrySafety: RetrySafety.Idempotent },
  'posts.remove': { method: 'DELETE', retrySafety: RetrySafety.Unsafe },
  'posts.restore': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'posts.like': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'posts.like' },
  'posts.unlike': { method: 'DELETE', retrySafety: RetrySafety.Unsafe, bucket: 'posts.like' },
  'posts.repost': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'posts.repost' },
  'posts.unrepost': { method: 'DELETE', retrySafety: RetrySafety.Unsafe, bucket: 'posts.repost' },
  'posts.pin': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'posts.unpin': { method: 'DELETE', retrySafety: RetrySafety.Unsafe },
  'posts.vote': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'posts.stats': { method: 'POST', retrySafety: RetrySafety.Safe, bucket: 'posts.stats' },
  'posts.byUser': { method: 'GET', retrySafety: RetrySafety.Safe },
  'posts.likedByUser': { method: 'GET', retrySafety: RetrySafety.Safe },
  'posts.comments': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'posts.comments' },
  'posts.comment': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'posts.comment' },

  'comments.replies': { method: 'GET', retrySafety: RetrySafety.Safe },
  'comments.reply': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'comments.update': { method: 'PATCH', retrySafety: RetrySafety.Idempotent },
  'comments.remove': { method: 'DELETE', retrySafety: RetrySafety.Unsafe },
  'comments.restore': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'comments.like': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'comments.like' },
  'comments.unlike': {
    method: 'DELETE',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'comments.like',
  },

  'files.upload': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'files.upload' },
  'files.uploadBannerDrawing': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'files.upload',
  },
  'files.remove': { method: 'DELETE', retrySafety: RetrySafety.Unsafe, bucket: 'files.remove' },

  'notifications.list': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'notifications' },
  'notifications.count': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'notifications' },
  'notifications.markRead': { method: 'POST', retrySafety: RetrySafety.Idempotent },
  'notifications.markReadBatch': { method: 'POST', retrySafety: RetrySafety.Idempotent },
  'notifications.markAllRead': { method: 'POST', retrySafety: RetrySafety.Idempotent },
  'notifications.getSettings': {
    method: 'GET',
    retrySafety: RetrySafety.Safe,
    bucket: 'notifications',
  },
  'notifications.updateSettings': { method: 'PUT', retrySafety: RetrySafety.Idempotent },

  // Опрос уведомлений идёт по тем же двум маршрутам, что notifications.list и .count,
  // и делит с ними один серверный счётчик: при интервале 2 секунды фоновый поток
  // съедает три четверти бакета.
  'events.notifications.poll.updates': {
    method: 'GET',
    retrySafety: RetrySafety.Safe,
    bucket: 'notifications',
  },
  'events.notifications.poll.unread': {
    method: 'GET',
    retrySafety: RetrySafety.Safe,
    bucket: 'notifications',
  },

  'chats.list': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.get': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.unread': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.messages': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.messagesAround': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.media': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.fileLinks': { method: 'POST', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.upload.init': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.upload.part': { method: 'PUT', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.upload.finalize': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.presence': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.presenceMany': { method: 'POST', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.reactionCatalog': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.reactions': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.heardMessages': { method: 'POST', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.updates': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'chats' },
  'chats.createDirect': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.sendMessage': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'chats.send' },
  'chats.sendMessageToUser': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'chats.send',
  },
  'chats.editMessage': { method: 'PATCH', retrySafety: RetrySafety.Unsafe, bucket: 'chats.edit' },
  'chats.forwardMessages': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'chats.send',
  },
  'chats.deleteMessagesForMe': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'chats.deleteForMe',
  },
  'chats.deleteMessagesForAll': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'chats',
  },
  'chats.setPinned': { method: 'PATCH', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.setMuted': { method: 'PATCH', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.setUnread': { method: 'PATCH', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.markRead': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.acceptRequest': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.markHeard': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.sendAction': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.clearHistory': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.clearHistoryForAll': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.delete': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'chats' },
  'chats.setReactions': {
    method: 'PUT',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'chats.reactions',
  },

  'hashtags.trending': {
    method: 'GET',
    retrySafety: RetrySafety.Safe,
    bucket: 'hashtags.trending',
  },
  'hashtags.posts': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'hashtags' },
  'search.all': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'search' },
  'reports.create': { method: 'POST', retrySafety: RetrySafety.Unsafe, bucket: 'reports.create' },

  'subscription.status': { method: 'GET', retrySafety: RetrySafety.Safe },
  'subscription.checkoutState': { method: 'GET', retrySafety: RetrySafety.Safe },
  'subscription.payment': { method: 'GET', retrySafety: RetrySafety.Safe },
  'subscription.gift': { method: 'GET', retrySafety: RetrySafety.Safe },
  'subscription.giftGiver': { method: 'GET', retrySafety: RetrySafety.Safe },
  'subscription.internationalCheckoutCapability': { method: 'GET', retrySafety: RetrySafety.Safe },
  'subscription.pay': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'subscription.payCheckout': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'subscription.createGift': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'subscription.releaseCheckout': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'subscription.internationalCheckout': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'subscription.resumeInternationalCheckout': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'subscription.releaseInternationalCheckout': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'subscription.setAutoRenewal': { method: 'POST', retrySafety: RetrySafety.Idempotent },
  'subscription.bindCard': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'subscription.methods': { method: 'GET', retrySafety: RetrySafety.Safe },
  'subscription.setDefaultMethod': { method: 'PUT', retrySafety: RetrySafety.Idempotent },
  'subscription.removeMethod': { method: 'DELETE', retrySafety: RetrySafety.Unsafe },

  'verification.status': {
    method: 'GET',
    retrySafety: RetrySafety.Safe,
    bucket: 'verification.status',
  },
  'verification.submit': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'verification.submit',
  },

  'platform.version': { method: 'GET', retrySafety: RetrySafety.Safe },
  'legal.list': { method: 'GET', retrySafety: RetrySafety.Safe },
  'legal.current': { method: 'GET', retrySafety: RetrySafety.Safe },
  'legal.versions': { method: 'GET', retrySafety: RetrySafety.Safe },
  'legal.version': { method: 'GET', retrySafety: RetrySafety.Safe },
  'platform.changelog': { method: 'GET', retrySafety: RetrySafety.Safe },
  'platform.announcements': { method: 'GET', retrySafety: RetrySafety.Safe },
  'platform.portal': { method: 'GET', retrySafety: RetrySafety.Safe },

  'telemetry.dwell': { method: 'POST', retrySafety: RetrySafety.Unsafe },
  'telemetry.interaction': { method: 'POST', retrySafety: RetrySafety.Unsafe },

  'shop.products.list': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'shop' },
  'shop.products.get': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'shop' },
  'shop.delivery.countries': { method: 'GET', retrySafety: RetrySafety.Safe, bucket: 'shop' },
  'shop.delivery.cities': {
    method: 'GET',
    retrySafety: RetrySafety.Safe,
    bucket: 'shop',
  },
  'shop.delivery.points': {
    method: 'GET',
    retrySafety: RetrySafety.Safe,
    bucket: 'shop',
  },
  'shop.delivery.calculate': {
    method: 'POST',
    retrySafety: RetrySafety.Safe,
    bucket: 'shop',
  },
  'shop.orders.create': {
    method: 'POST',
    retrySafety: RetrySafety.Idempotent,
    bucket: 'shop.orders.create',
  },
  'shop.orders.list': { method: 'GET', retrySafety: RetrySafety.Safe },
  'shop.orders.get': { method: 'GET', retrySafety: RetrySafety.Safe },
  'shop.orders.pay': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'shop.orders.pay',
  },
  'shop.orders.requestAccessCode': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'shop.orders.requestAccessCode',
  },
  'shop.orders.verifyAccessCode': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'shop.orders.verifyAccessCode',
  },
  'shop.consents.record': {
    method: 'POST',
    retrySafety: RetrySafety.Unsafe,
    bucket: 'shop.consents.record',
  },
} as const satisfies Record<string, ItdOperationDefinition>);

/** Стабильный ID встроенной операции. */
export type BuiltInOperationId = keyof typeof OPERATIONS;

/** Пользовательская семантическая операция низкоуровневого запроса. */
export type CustomOperationId = `custom:${string}`;

/** ID любого запроса, видимый transformers и hooks. */
export type OperationId = BuiltInOperationId | FeatureOperationId | CustomOperationId | 'raw';

/** Создаёт контракт результата встроенной операции с проверяемым ID. */
export function defineBuiltInOperation<T, TId extends BuiltInOperationId = BuiltInOperationId>(
  id: TId,
  read: OperationContract<T>['read'] = identityResult<T>,
): OperationContract<T, TId> {
  return defineOperation(id, OPERATIONS[id], read);
}

const BUILT_IN_IDS: ReadonlySet<string> = new Set(Object.keys(OPERATIONS));

/** Проверяет принадлежность ID встроенному каталогу. */
export function isBuiltInOperationId(value: string): value is BuiltInOperationId {
  return BUILT_IN_IDS.has(value);
}

/** HTTP-метод встроенной операции. */
export function operationMethod(id: BuiltInOperationId): OperationMethod {
  return OPERATIONS[id].method;
}

/** Политика автоматического повтора встроенной операции. */
export function operationRetrySafety(id: BuiltInOperationId): RetrySafety {
  return OPERATIONS[id].retrySafety;
}

/**
 * Имя бакета, назначенного операции в каталоге.
 *
 * `raw` и `custom:*` попадают в `default`; назвать бакет явно позволяет
 * `rateLimitBucket` у запроса.
 */
export function operationBucket(id: OperationId): RateLimitBucket {
  if (!isBuiltInOperationId(id)) return DEFAULT_RATE_LIMIT_BUCKET;
  // Литеральный тип каталога не сохраняет необязательное поле у операций без бакета.
  const definition: ItdOperationDefinition = OPERATIONS[id];
  return definition.bucket ?? DEFAULT_RATE_LIMIT_BUCKET;
}
