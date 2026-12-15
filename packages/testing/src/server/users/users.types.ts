import type { MyProfile, NotificationSettings, Pin, PrivacySettings, UserSummary } from 'itd-api';
import type { NumberedPagination } from '../shared/pagination.types.js';

/** Пользователь в хранилище mock-server. Производные счётчики профиля здесь не хранятся. @internal */
export interface UserRecord extends Pick<PrivacySettings, 'messageAccess' | 'showLastSeen'> {
  profile: MyProfile;
  following: Set<string>;
  /** Заявки на подписку, ожидающие одобрения владельца. */
  followRequests: Set<string>;
  /** ID заблокированного пользователя и время начала блокировки. */
  blocked: Map<string, string>;
  /** ID отправителя и дата добавления исключения. */
  messageAllowlist: Map<string, string>;
  notificationSettings: NotificationSettings;
  pins: Map<string, Pin>;
  pinnedPostId: string | null;
  deactivated: boolean;
}

/** Изменяемые поля своего профиля. `banner: null` удаляет баннер. @internal */
export interface ProfilePatch {
  username?: string;
  displayName?: string;
  avatar?: string;
  bio?: string;
  banner?: string | null;
}

/** Краткие данные пользователя в составе поста, комментария или уведомления. @internal */
export type UserReference = Pick<MyProfile, 'id' | 'username' | 'displayName' | 'avatar'>;

/** Страница подписчиков или подписок в форме ответа API. @internal */
export interface UserPage {
  users: UserSummary[];
  pagination: NumberedPagination;
}
