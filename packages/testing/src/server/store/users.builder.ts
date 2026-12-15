import { MessageAccess } from 'itd-api';
import { userFixture } from '../../fixtures/models.fixtures.js';
import { notificationSettings } from '../notifications/notifications.settings.js';
import type { MockUserSeed } from '../server.types.js';
import { MockDomainError } from '../shared/domain.errors.js';
import { selectPin } from '../users/users.pins.js';
import { updatePrivacy } from '../users/users.privacy.js';
import type { UserRecord } from '../users/users.types.js';
import { isImageAvatar } from '../users/users.utils.js';
import { seedTime } from './seed.utils.js';

/** Отделяет личные настройки и связи от полей профиля, доступных через users.me(). */
export function buildUser(
  seed: MockUserSeed,
  id: string,
  username: string,
  index: number,
  now: () => string,
): UserRecord {
  const {
    following,
    blocked,
    messageAllowlist,
    notificationSettings: settings,
    pins = [],
    messageAccess = MessageAccess.Everyone,
    showLastSeen = true,
    activePin,
    pinnedPostId = null,
    deactivated = false,
    ...fields
  } = seed;
  const profile = userFixture({
    ...structuredClone(fields),
    id,
    username,
    displayName: seed.displayName ?? `Тестовый пользователь ${index + 1}`,
    createdAt: seedTime(seed.createdAt, `Пользователь ${id}`, now),
  });
  if (profile.clanAvatar === undefined && !isImageAvatar(profile.avatar))
    profile.clanAvatar = profile.avatar;
  const granted = new Map(pins.map((pin) => [pin.slug, { ...pin }]));
  if (
    granted.size !== pins.length ||
    pins.some((pin) => typeof pin.slug !== 'string' || !pin.slug.trim())
  ) {
    throw MockDomainError.validation('Некорректные значки');
  }
  const user: UserRecord = {
    profile,
    following: new Set(following),
    followRequests: new Set(),
    blocked: new Map(blocked?.map((userId) => [userId, now()])),
    messageAllowlist: new Map(messageAllowlist?.map((userId) => [userId, now()])),
    messageAccess,
    showLastSeen,
    notificationSettings: notificationSettings(settings),
    pins: granted,
    pinnedPostId,
    deactivated,
  };
  updatePrivacy(user, { isPrivate: profile.isPrivate, messageAccess, showLastSeen });
  if (activePin != null) selectPin(user, activePin);
  return user;
}
