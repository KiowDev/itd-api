import { type NotificationSettings, NotificationType } from 'itd-api';
import { MockDomainError } from '../shared/domain.errors.js';

/** При отсутствии настройки SDK считает её включённой. */
const defaults: NotificationSettings = {
  enabled: true,
  sound: true,
  messages: true,
  follows: true,
  wallPosts: true,
  likes: true,
  comments: true,
  mentions: true,
};

/** Собирает полный набор настроек, сохраняя значения пропущенных полей. */
export function notificationSettings(
  patch: Record<string, unknown> = {},
  current: NotificationSettings = defaults,
): NotificationSettings {
  const result = { ...current };
  for (const key of Object.keys(defaults) as (keyof NotificationSettings)[]) {
    const value = patch[key];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') throw MockDomainError.validation(`${key}: ожидается boolean`);
    result[key] = value;
  }
  return result;
}

/** Звук и настройки личных сообщений не влияют на ленту социальных уведомлений. */
export function allowsNotification(
  settings: NotificationSettings,
  type: NotificationType,
): boolean {
  if (!settings.enabled) return false;
  switch (type) {
    case NotificationType.Follow:
    case NotificationType.FollowRequest:
    case NotificationType.FollowAccepted:
      return settings.follows;
    case NotificationType.PostReaction:
    case NotificationType.CommentReaction:
      return settings.likes;
    case NotificationType.PostComment:
    case NotificationType.CommentReply:
      return settings.comments;
    case NotificationType.PostMention:
    case NotificationType.CommentMention:
      return settings.mentions;
    case NotificationType.WallPost:
      return settings.wallPosts;
    default:
      return true;
  }
}
