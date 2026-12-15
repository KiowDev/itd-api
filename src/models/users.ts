import type {
  LastSeenUnit,
  LikesVisibility,
  Loose,
  MessageAccess,
  UsernameUnavailableReason,
  WallAccess,
} from '../types/enums.js';
import type { IsoDate, UserId } from './common.js';

/** Значок-«пин» в профиле — награда или отметка платформы. */
export interface Pin {
  /** Постоянный идентификатор, например `epepuy_202605_59`. */
  slug: string;
  /** Отображаемое название. */
  name: string;
  /** Описание, за что выдан. */
  description: string;
  /** Адрес изображения. */
  url: string;
  /** Когда выдан. Приходит только в списке своих пинов. */
  grantedAt?: IsoDate;
}

/**
 * Общая часть всех моделей пользователя: автора, участника уведомления, пользователя
 * из списка, профиля.
 */
export interface UserBase {
  id: UserId;
  username: string;
  displayName: string;
}

/**
 * Автор поста или комментария.
 *
 * Встречается внутри `post.author` и `comment.author`.
 */
export interface Author extends UserBase {
  /**
   * Аватар: обычно эмодзи — символ клана (`🩵`, `🦎`), который отрисовывают как текст.
   *
   * Может быть и адресом изображения. Клан пользователя в этом случае хранится отдельно,
   * в `clanAvatar` профиля.
   */
  avatar: string;
  /** Пройдена ли верификация. */
  verified: boolean;
  /** Активный значок профиля. Может отсутствовать. */
  pin?: Pin | null;
  /** Есть ли премиум-подписка (значок NUKSTA). */
  hasNuksta?: boolean;
}

/**
 * Участник события в уведомлении.
 *
 * Отличается от {@link Author} набором полей: вместо значков приходит связь с вами.
 */
export interface Actor extends UserBase {
  /** Аватар: эмодзи или адрес изображения, см. {@link Author.avatar}. */
  avatar: string;
  /** Подписаны ли вы на этого пользователя. */
  isFollowing?: boolean;
  /** Подписан ли он на вас. */
  isFollowedBy?: boolean;
}

/**
 * Пользователь в списках.
 *
 * Набор полей зависит от эндпоинта: подписчики и подписки приносят `isFollowing`,
 * поиск и рекомендации — `followersCount` и `hasNuksta`. Необязательные поля отражают
 * это различие.
 */
export interface UserSummary extends UserBase {
  /** Аватар: эмодзи или адрес изображения, см. {@link Author.avatar}. */
  avatar: string;
  verified: boolean;
  /** Подписаны ли вы. Приходит в списках подписчиков и подписок. */
  isFollowing?: boolean;
  /** Есть ли премиум. Приходит в поиске и рекомендациях. */
  hasNuksta?: boolean;
  /** Число подписчиков. Приходит в поиске и рекомендациях. */
  followersCount?: number;
}

/** Запись списка заблокированных пользователей из `users.blocked()`. */
export interface BlockedUser extends UserBase {
  /** Аватар пользователя. */
  avatar: string;
  /** Пройдена ли верификация. */
  verified: boolean;
  /** Время блокировки в формате ISO 8601. */
  blockedAt: IsoDate;
}

/** Общие поля полных профилей. */
interface ProfileBase extends UserBase {
  /** Аватар: эмодзи или адрес изображения, см. {@link Author.avatar}. */
  avatar: string;
  /**
   * Эмодзи клана. Совпадает с `avatar`, пока аватар — эмодзи; при аватаре-картинке остаётся
   * символом клана.
   */
  clanAvatar?: string;
  /** URL изображения баннера либо `null`. */
  banner: string | null;
  /** Описание профиля. */
  bio: string;
  verified: boolean;
  pin?: Pin | null;
  /** Кто может писать на стену. */
  wallAccess: WallAccess;
  /** Кто видит реакции. */
  likesVisibility: LikesVisibility;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  createdAt: IsoDate;
}

/** Состояние подписки на премиум. */
export interface SubscriptionState {
  isActive: boolean;
  expiresAt: IsoDate | null;
  autoRenewal: boolean;
}

/**
 * Свой профиль — ответ `GET /api/users/me`.
 *
 * Содержит сведения о своей подписке. Поля связи с другим пользователем,
 * такие как `isFollowing`, в этот профиль не входят.
 */
export interface MyProfile extends ProfileBase {
  /** Закрыт ли профиль. */
  isPrivate: boolean;
  /** Подтверждён ли номер телефона. */
  isPhoneVerified?: boolean;
  /** Своя премиум-подписка. */
  subscription: SubscriptionState;
}

/** Компактные данные текущего пользователя из {@link AuthState}. */
export interface AuthUser extends UserBase {
  /** Аватар: эмодзи или адрес изображения, см. {@link Author.avatar}. */
  avatar: string;
  /** Эмодзи клана. Совпадает с `avatar`, пока аватар — эмодзи. */
  clanAvatar?: string;
  bio: string;
  verified: boolean;
  /** Подтверждён ли номер телефона. */
  isPhoneVerified?: boolean;
  /** Роли текущего пользователя, например `user`. */
  roles: string[];
}

/**
 * Состояние авторизации — ответ `GET /api/profile`.
 *
 * Endpoint доступен без сессии: в этом случае `authenticated` равен `false`,
 * а `user` — `null`.
 */
export interface AuthState {
  /** Есть ли действующая сессия. */
  authenticated: boolean;
  /** Заблокирован ли текущий аккаунт. */
  banned: boolean;
  /** Компактные данные текущего пользователя либо `null` без действующей сессии. */
  user: AuthUser | null;
}

/**
 * Полный профиль другого пользователя. Содержит сведения о взаимных подписках
 * и присутствии. В отличие от {@link MyProfile}, сведения о премиуме ограничены
 * признаком `hasNuksta`.
 */
export interface PublicProfile extends ProfileBase {
  /** Присутствует только в {@link BlockedByMeProfile}. */
  isBlockedByMe?: never;
  /** Присутствует только в {@link BlockedByThemProfile}. */
  isBlockedByThem?: never;
  isPrivate?: never;
  /** Есть ли у пользователя премиум-подписка. */
  hasNuksta?: boolean;
  /** Закреплённый пост, если он есть. */
  pinnedPostId: string | null;
  /** Подписаны ли вы на него. */
  isFollowing: boolean;
  /** Подписан ли он на вас. */
  isFollowedBy: boolean;
  /** Может ли текущий пользователь написать этому профилю личное сообщение. */
  canMessage: boolean;
  /** Сейчас ли пользователь в сети. */
  online: boolean;
  /** Сколько времени назад был в сети. `null` — пользователь в сети либо скрыл это время. */
  lastSeen: LastSeen | null;
}

/** Общие поля сокращённых профилей. */
interface BlockedProfile extends UserBase {
  /** Аватар пользователя. */
  avatar: string;
  /** Пройдена ли верификация. */
  verified: boolean;
  /** Активный значок профиля. */
  pin?: Pin | null;
  /** При блокировке отправка сообщений недоступна. */
  canMessage: false;
  /** Статус присутствия скрыт в обоих направлениях. */
  online: false;
  /** Время последнего визита скрыто. */
  lastSeen: null;
  bio?: never;
  createdAt?: never;
  clanAvatar?: never;
  hasNuksta?: never;
  likesVisibility?: never;
}

/** Сокращённый профиль без счётчиков, настроек стены и сведений о подписках. */
export interface BlockedByMeProfile extends BlockedProfile {
  /** Текущий аккаунт заблокировал владельца профиля. */
  isBlockedByMe: true;
  isBlockedByThem?: never;
  banner?: never;
  isPrivate?: never;
  wallAccess?: never;
  isFollowing?: never;
  isFollowedBy?: never;
  followersCount?: never;
  followingCount?: never;
  postsCount?: never;
  pinnedPostId?: never;
}

/** Сокращённый профиль со счётчиками и настройками стены, без описания и даты регистрации. */
export interface BlockedByThemProfile extends BlockedProfile {
  isBlockedByMe?: never;
  /** Владелец профиля заблокировал текущий аккаунт. */
  isBlockedByThem: true;
  /** URL изображения баннера либо `null`. */
  banner: string | null;
  /** Закрыт ли профиль. */
  isPrivate: boolean;
  /** Кто может писать на стену. */
  wallAccess: WallAccess;
  isFollowing: false;
  isFollowedBy: false;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  /** Идентификатор закреплённого поста либо `null`. */
  pinnedPostId: string | null;
}

/**
 * Ответ `users.get()`. Обычно возвращается {@link PublicProfile}.
 *
 * @example
 * ```ts
 * const profile = await itd.users.get('nowkie');
 * console.log(profile.displayName, profile.createdAt)
 * ```
 */
export type PublicProfileResult = PublicProfile | BlockedByMeProfile | BlockedByThemProfile;

/**
 * Время с последнего визита: число и единица, например `{ value: 5, unit: 'minutes' }`.
 *
 * @example
 * ```ts
 * const { lastSeen } = await itd.users.get('kiow');
 * if (lastSeen?.unit === LastSeenUnit.Minutes) console.log(`был ${lastSeen.value} мин назад`);
 * ```
 */
export interface LastSeen {
  value: number;
  unit: LastSeenUnit;
}

/** Профиль: свой либо чужой. Различаются функцией `isMyProfile()`. */
export type Profile = MyProfile | PublicProfileResult;

/** Результат проверки имени пользователя. */
export interface UsernameAvailability {
  /** Свободно ли имя. Своё текущее имя сервер считает занятым. */
  available: boolean;
  /** Причина, если имя не подходит по формату. У занятого имени причины нет. */
  reason?: UsernameUnavailableReason;
}

/** Настройки приватности профиля. */
export interface PrivacySettings {
  /** Закрыт ли профиль: подписка требует одобрения. */
  isPrivate: boolean;
  wallAccess: WallAccess;
  likesVisibility: LikesVisibility;
  /** Кто может писать личные сообщения. */
  messageAccess: MessageAccess;
  /** Показывать ли время последнего посещения. */
  showLastSeen: boolean;
}

/** Пользователь, добавленный в список исключений для личных сообщений. */
export interface MessageAllowlistUser extends Pick<UserBase, 'id' | 'displayName'> {
  username?: string | null;
  avatar?: string | null;
  verified?: boolean;
  hasNuksta?: boolean;
  /** Время добавления в список. */
  addedAt?: IsoDate | null;
}

/** Принадлежность пользователя к списку исключений для личных сообщений. */
export interface MessageAllowlistMembership {
  inMessageAllowlist: boolean;
}

/**
 * Результат подписки на пользователя.
 *
 * @example
 * ```ts
 * const result = await itd.users.follow('nowkie');
 * // { following: true, followersCount: 11 }
 * ```
 */
export interface FollowResult {
  /** Подписка оформлена. У закрытого профиля отправляется заявка, и здесь будет `false`. */
  following: boolean;
  /** Сколько подписчиков стало у пользователя после действия. */
  followersCount?: number;
  /** Статус заявки, если профиль закрыт. */
  status?: Loose<'following' | 'requested'>;
}

/** Закреплённые значки профиля и выбранный из них. */
export interface PinsResult {
  pins: Pin[];
  /** Идентификатор активного значка — строка, а не объект. */
  activePin: string | null;
}
