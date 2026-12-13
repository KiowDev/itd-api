import { AccessType, MessageAccess, type PrivacySettings } from 'itd-api';
import { canAccess } from '../shared/access.utils.js';
import { MockDomainError } from '../shared/domain.errors.js';
import type { UserRecord } from './users.types.js';

/** Блокировка любой стороны запрещает взаимодействие. */
export function blocked(a: UserRecord, b: UserRecord): boolean {
  return a.blocked.has(b.profile.id) || b.blocked.has(a.profile.id);
}

/** Закрытый профиль доступен владельцу и подтверждённым подписчикам. */
export function canReadProfile(owner: UserRecord, viewer?: UserRecord): boolean {
  if (owner === viewer) return true;
  if (viewer && blocked(owner, viewer)) return false;
  return !owner.profile.isPrivate || !!viewer?.following.has(owner.profile.id);
}

/** Исключение разрешает переписку при любой настройке, кроме блокировки. */
export function canMessage(sender: UserRecord, recipient: UserRecord): boolean {
  if (
    sender === recipient ||
    sender.deactivated ||
    recipient.deactivated ||
    blocked(sender, recipient)
  )
    return false;
  if (recipient.messageAllowlist.has(sender.profile.id)) return true;
  const followedBy = recipient.following.has(sender.profile.id);
  if (recipient.messageAccess === MessageAccess.Following) return followedBy;
  return canAccess(recipient.messageAccess, {
    isOwner: false,
    follows: sender.following.has(recipient.profile.id),
    followedBy,
  });
}

/** Поля профиля и настройки переписки в форме ответа API. */
export function privacy(user: UserRecord): PrivacySettings {
  const { isPrivate, likesVisibility, wallAccess } = user.profile;
  return {
    isPrivate,
    likesVisibility,
    wallAccess,
    messageAccess: user.messageAccess,
    showLastSeen: user.showLastSeen,
  };
}

/** Проверяет весь набор изменений до записи первого поля. */
export function updatePrivacy(user: UserRecord, body: Record<string, unknown>): PrivacySettings {
  const settings = privacy(user);
  for (const key of ['isPrivate', 'showLastSeen'] as const) {
    const value = body[key];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') throw MockDomainError.validation(`${key}: ожидается boolean`);
    settings[key] = value;
  }
  for (const key of ['wallAccess', 'likesVisibility', 'messageAccess'] as const) {
    const value = body[key];
    if (value === undefined) continue;
    const values = key === 'messageAccess' ? MessageAccess : AccessType;
    if (typeof value !== 'string' || !Object.values(values).some((item) => item === value)) {
      throw MockDomainError.validation(`Недопустимое значение ${key}`);
    }
    settings[key] = value;
  }
  const { messageAccess, showLastSeen, ...profile } = settings;
  Object.assign(user.profile, profile);
  if (!profile.isPrivate) user.followRequests.clear();
  user.messageAccess = messageAccess;
  user.showLastSeen = showLastSeen;
  return settings;
}
