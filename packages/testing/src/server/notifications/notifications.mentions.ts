import { autoSpans, type Span, SpanType } from 'itd-api';
import type { UserRecord } from '../users/users.types.js';
import { usernameKey } from '../users/users.utils.js';

/** Разрешает все упоминания за один проход по пользователям, исключая повторы. */
export function mentionedUsers(
  content: string,
  spans: readonly Span[],
  users: ReadonlyMap<string, UserRecord>,
): Set<UserRecord> {
  const result = new Set<UserRecord>();
  const names = new Set<string>();
  const mentions = spans.filter((span) => span.type === SpanType.Mention);
  if (!mentions.length && content.includes('@')) {
    mentions.push(...autoSpans(content, { hashtags: false, links: false }));
  }
  for (const span of mentions) {
    if (span.id) {
      const user = users.get(span.id);
      if (user) result.add(user);
    } else {
      const name =
        span.username ?? span.tag ?? content.slice(span.offset, span.offset + span.length);
      if (typeof name === 'string') names.add(usernameKey(name.replace(/^@/, '')));
    }
  }
  if (names.size) {
    for (const user of users.values()) {
      if (names.has(usernameKey(user.profile.username))) result.add(user);
    }
  }
  return result;
}
