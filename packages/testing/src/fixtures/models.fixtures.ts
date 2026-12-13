import {
  type Author,
  ChatActionType,
  type ChatMessage,
  type ChatSummary,
  type ChatUpdate,
  type ChatUpdatesPage,
  ChatUpdateType,
  type Comment,
  LastSeenUnit,
  LikesVisibility,
  type MyProfile,
  type Notification,
  NotificationType,
  type OriginalPost,
  type Page,
  type Post,
  type PublicProfile,
  WallAccess,
} from 'itd-api';
import { FIXTURE_TIME, FIXTURE_USER_ID } from './fixtures.constants.js';
import type {
  AuthorFixtureInput,
  CommentFixtureInput,
  NotificationFixtureInput,
  OriginalPostFixtureInput,
  PostFixtureInput,
  PublicProfileFixtureInput,
  UserFixtureInput,
} from './fixtures.types.js';

/** Автор с устойчивыми значениями по умолчанию. */
export function authorFixture(input: AuthorFixtureInput = {}): Author {
  return {
    id: FIXTURE_USER_ID,
    username: 'test-user',
    displayName: 'Тестовый пользователь',
    avatar: '🧪',
    verified: false,
    ...input,
  };
}

/** Свой профиль с устойчивыми значениями по умолчанию. */
export function userFixture(input: UserFixtureInput = {}): MyProfile {
  return {
    id: FIXTURE_USER_ID,
    username: 'test-user',
    displayName: 'Тестовый пользователь',
    avatar: '🧪',
    banner: null,
    bio: '',
    verified: false,
    wallAccess: WallAccess.Everyone,
    likesVisibility: LikesVisibility.Everyone,
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
    createdAt: FIXTURE_TIME,
    isPrivate: false,
    subscription: { isActive: false, expiresAt: null, autoRenewal: false },
    ...input,
  };
}

/** Чужой профиль с устойчивыми значениями по умолчанию. */
export function publicProfileFixture(input: PublicProfileFixtureInput = {}): PublicProfile {
  return {
    id: FIXTURE_USER_ID,
    username: 'test-user',
    displayName: 'Тестовый пользователь',
    avatar: '🧪',
    banner: null,
    bio: '',
    verified: false,
    wallAccess: WallAccess.Everyone,
    likesVisibility: LikesVisibility.Everyone,
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
    createdAt: FIXTURE_TIME,
    pinnedPostId: null,
    isFollowing: false,
    isFollowedBy: false,
    canMessage: false,
    online: false,
    lastSeen: { value: 5, unit: LastSeenUnit.Minutes },
    ...input,
  };
}

/** Пост с устойчивыми значениями по умолчанию. */
export function postFixture(input: PostFixtureInput = {}): Post {
  const { author, ...fields } = input;
  return {
    id: 'post-1',
    content: 'Тестовая запись',
    spans: [],
    author: authorFixture(author),
    attachments: [],
    likesCount: 0,
    commentsCount: 0,
    repostsCount: 0,
    viewsCount: 0,
    wallRecipientId: null,
    isLiked: false,
    isReposted: false,
    isViewed: false,
    isOwner: false,
    editedAt: null,
    createdAt: FIXTURE_TIME,
    ...fields,
  };
}

/** Пост, на который ссылается репост, с устойчивыми значениями по умолчанию. */
export function originalPostFixture(input: OriginalPostFixtureInput = {}): OriginalPost {
  const { author, ...fields } = input;
  return {
    id: 'post-original',
    content: 'Исходная запись',
    spans: [],
    author: authorFixture(author),
    attachments: [],
    likesCount: 0,
    commentsCount: 0,
    repostsCount: 0,
    viewsCount: 0,
    isDeleted: false,
    createdAt: FIXTURE_TIME,
    ...fields,
  };
}

/** Комментарий с устойчивыми значениями по умолчанию. */
export function commentFixture(input: CommentFixtureInput = {}): Comment {
  const { author, ...fields } = input;
  return {
    id: 'comment-1',
    content: 'Тестовый комментарий',
    spans: [],
    author: authorFixture(author),
    likesCount: 0,
    repliesCount: 0,
    isLiked: false,
    createdAt: FIXTURE_TIME,
    attachments: [],
    ...fields,
  };
}

/** Уведомление с устойчивыми значениями по умолчанию. */
export function notificationFixture(input: NotificationFixtureInput = {}): Notification {
  const { actors, ...fields } = input;
  return {
    id: 'notification-1',
    type: NotificationType.PostReaction,
    rawType: NotificationType.PostReaction,
    entityId: 'post-1',
    parentEntityId: null,
    isRead: false,
    actors: (actors ?? [authorFixture()]).map((actor) => ({
      id: FIXTURE_USER_ID,
      username: 'test-user',
      displayName: 'Тестовый пользователь',
      avatar: '🧪',
      ...actor,
    })),
    count: Math.max(1, actors?.length ?? 1),
    preview: null,
    title: null,
    eventId: null,
    expiresAt: null,
    createdAt: FIXTURE_TIME,
    updatedAt: FIXTURE_TIME,
    raw: {},
    ...fields,
  };
}

/** Сводка личного чата. */
export function chatSummaryFixture(input: Partial<ChatSummary> = {}): ChatSummary {
  return {
    chatId: 'chat-1',
    chatType: 0,
    unreadCount: 0,
    lastMessage: null,
    ...input,
  };
}

/** Сообщение чата с устойчивой датой. */
export function chatMessageFixture(input: Partial<ChatMessage> = {}): ChatMessage {
  return {
    messageId: 'message-1',
    senderId: FIXTURE_USER_ID,
    createdAt: FIXTURE_TIME,
    text: 'Тестовое сообщение',
    ...input,
  };
}

/** Обновление канала. По умолчанию содержит одно входящее сообщение. */
export function chatUpdateFixture(input: Partial<ChatUpdate> = {}): ChatUpdate {
  const type = input.type ?? ChatUpdateType.NewMessage;
  if (type === ChatUpdateType.Presence) {
    return { type, userId: FIXTURE_USER_ID, online: true, ...input };
  }
  if (type === ChatUpdateType.Typing) {
    return {
      type,
      chatId: 'chat-1',
      userId: FIXTURE_USER_ID,
      action: ChatActionType.Typing,
      ...input,
    };
  }
  const update = { type, chatId: 'chat-1', eventSeq: 1, ...input };
  if (type !== ChatUpdateType.NewMessage) return update;
  const message =
    input.message ?? chatMessageFixture(input.messageId ? { messageId: input.messageId } : {});
  return { message, messageId: message.messageId, ...update };
}

/** Страница изменений с курсором последнего события. */
export function chatUpdatesPageFixture(
  events: readonly ChatUpdate[] = [],
  input: Partial<Omit<ChatUpdatesPage, 'events'>> = {},
): ChatUpdatesPage {
  return {
    events: [...events],
    nextEventSeq: events.at(-1)?.eventSeq ?? 0,
    resetRequired: false,
    ...input,
  };
}

/** Страница результата с согласованными значениями пагинации. */
export function pageFixture<T>(
  items: readonly T[],
  input: Partial<Omit<Page<T>, 'items'>> = {},
): Page<T> {
  return { items: [...items], hasMore: false, raw: {}, ...input };
}
