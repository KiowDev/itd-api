import { NotificationType } from 'itd-api';
import { MockServerSeedError } from '../../testing.errors.js';
import type { CommentRecord } from '../comments/comments.types.js';
import type { NotificationRecord } from '../notifications/notifications.types.js';
import { createPoll, pollInput } from '../posts/posts.poll.js';
import type { PostRecord } from '../posts/posts.types.js';
import type { MockPostSeed, MockServerSeed } from '../server.types.js';
import { blocked } from '../users/users.privacy.js';
import type { UserRecord } from '../users/users.types.js';
import { isUsernameFormatValid, usernameKey } from '../users/users.utils.js';
import { buildChats } from './chats.builder.js';
import { seedTime, seedValue } from './seed.utils.js';
import type { MockStoreContents } from './store.types.js';
import { buildUser } from './users.builder.js';

function at<T>(values: readonly T[], index: number): T {
  const value = values[index];
  if (value === undefined) {
    throw new MockServerSeedError('Не удалось разобрать исходные данные');
  }
  return value;
}

function requireUnique(ids: readonly string[], kind: string): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new MockServerSeedError(`Повторяется ${kind} ${id}`);
    seen.add(id);
  }
}

/** Цепочка репостов не может замыкаться на себя. */
function requireAcyclicReposts(
  postSeeds: readonly MockPostSeed[],
  postIds: readonly string[],
): void {
  const parents = new Map(postIds.map((id, index) => [id, at(postSeeds, index).originalPostId]));
  for (const start of postIds) {
    const seen = new Set<string>();
    for (let id: string | null | undefined = start; id; id = parents.get(id)) {
      if (seen.has(id)) throw new MockServerSeedError(`Репосты образуют цикл через пост ${id}`);
      seen.add(id);
    }
  }
}

/** Валидирует seed и собирает независимые данные хранилища, не изменяя работающий сервер. @internal */
export function buildStoreContents(
  seed: MockServerSeed | undefined,
  now: () => string,
): MockStoreContents {
  const userSeeds = seed?.users ?? [{}];
  const postSeeds = seed?.posts ?? [];
  const commentSeeds = seed?.comments ?? [];
  const notificationSeeds = seed?.notifications ?? [];
  const productSeeds = seed?.shopProducts ?? [];
  const orderSeeds = seed?.shopOrders ?? [];
  const userIds = userSeeds.map(
    (item, index) => item.id ?? `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  );
  const usernames = userSeeds.map((item, index) => item.username ?? `test_user_${index + 1}`);
  const postIds = postSeeds.map((item, index) => item.id ?? `post-${index + 1}`);
  const commentIds = commentSeeds.map((item, index) => item.id ?? `comment-${index + 1}`);
  const notificationIds = notificationSeeds.map(
    (item, index) => item.id ?? `notification-${index + 1}`,
  );

  requireUnique(userIds, 'пользователь');
  for (const username of usernames) {
    if (!isUsernameFormatValid(username)) {
      throw new MockServerSeedError(
        `Имя пользователя ${username}: от 3 до 20 латинских букв, цифр и _: начинается с буквы, без _ в конце и двух _ подряд`,
      );
    }
  }
  requireUnique(usernames.map(usernameKey), 'имя пользователя');
  requireUnique(postIds, 'пост');
  requireUnique(commentIds, 'комментарий');
  requireUnique(notificationIds, 'уведомление');
  requireUnique(
    productSeeds.map((item) => item.id),
    'товар магазина',
  );
  requireUnique(
    orderSeeds.map((item) => item.value.number),
    'заказ магазина',
  );

  const knownUsers = new Set(userIds);
  const knownPosts = new Set(postIds);
  const knownComments = new Set(commentIds);
  const commentPostIds = new Map(
    commentIds.map((id, index) => [id, at(commentSeeds, index).postId]),
  );
  const commentParentIds = new Map(
    commentIds.map((id, index) => [id, at(commentSeeds, index).parentCommentId ?? null]),
  );
  const userReferences = new Map<string, string>();
  userIds.forEach((id, index) => {
    for (const reference of [usernameKey(id), usernameKey(at(usernames, index))]) {
      const owner = userReferences.get(reference);
      if (owner !== undefined && owner !== id) {
        throw new MockServerSeedError(
          `Значение ${reference} одновременно обозначает разных пользователей ${owner} и ${id}`,
        );
      }
      userReferences.set(reference, id);
    }
  });

  const requireKnownUsers = (references: readonly string[], owner: string): void => {
    for (const reference of references) {
      if (!knownUsers.has(reference)) {
        throw new MockServerSeedError(
          `${owner} ссылается на отсутствующего пользователя ${reference}`,
        );
      }
    }
  };

  userSeeds.forEach((item, index) => {
    const id = at(userIds, index);
    requireKnownUsers(item.following ?? [], `Пользователь ${id} в подписках`);
    requireKnownUsers(item.blocked ?? [], `Пользователь ${id} в блокировках`);
    requireKnownUsers(item.messageAllowlist ?? [], `Пользователь ${id} в исключениях`);
    if (item.blocked?.includes(id) || item.messageAllowlist?.includes(id)) {
      throw new MockServerSeedError(`Пользователь ${id} указал себя в блокировках или исключениях`);
    }
    if (item.following?.includes(id)) {
      throw new MockServerSeedError(`Пользователь ${id} подписан сам на себя`);
    }
  });
  postSeeds.forEach((item, index) => {
    if (!knownUsers.has(item.authorId)) {
      throw new MockServerSeedError(`У поста ${postIds[index]} нет автора ${item.authorId}`);
    }
    if (item.wallRecipientId && !knownUsers.has(item.wallRecipientId)) {
      throw new MockServerSeedError(
        `У поста ${postIds[index]} нет владельца стены ${item.wallRecipientId}`,
      );
    }
    requireKnownUsers(item.likedBy ?? [], `Пост ${postIds[index]}`);
    if (item.originalPostId && !knownPosts.has(item.originalPostId)) {
      throw new MockServerSeedError(
        `Пост ${postIds[index]} репостит отсутствующий пост ${item.originalPostId}`,
      );
    }
  });
  requireAcyclicReposts(postSeeds, postIds);
  commentSeeds.forEach((item, index) => {
    if (!knownPosts.has(item.postId)) {
      throw new MockServerSeedError(`У комментария ${commentIds[index]} нет поста ${item.postId}`);
    }
    if (!knownUsers.has(item.authorId)) {
      throw new MockServerSeedError(
        `У комментария ${commentIds[index]} нет автора ${item.authorId}`,
      );
    }
    if (item.parentCommentId && !knownComments.has(item.parentCommentId)) {
      throw new MockServerSeedError(
        `У комментария ${commentIds[index]} нет родительского комментария ${item.parentCommentId}`,
      );
    }
    if (item.parentCommentId && commentParentIds.get(item.parentCommentId)) {
      throw new MockServerSeedError(
        `Комментарий ${commentIds[index]} отвечает на ответ: ветки комментариев двухуровневые`,
      );
    }
    if (item.parentCommentId && commentPostIds.get(item.parentCommentId) !== item.postId) {
      throw new MockServerSeedError(
        `Родительский комментарий ${item.parentCommentId} относится к другому посту`,
      );
    }
    if (item.replyToUserId && !knownUsers.has(item.replyToUserId)) {
      throw new MockServerSeedError(
        `Комментарий ${commentIds[index]} адресован отсутствующему пользователю ${item.replyToUserId}`,
      );
    }
    requireKnownUsers(item.likedBy ?? [], `Комментарий ${commentIds[index]}`);
  });
  for (const item of notificationSeeds) {
    if (!knownUsers.has(item.userId)) {
      throw new MockServerSeedError(
        `Уведомление принадлежит отсутствующему пользователю ${item.userId}`,
      );
    }
    requireKnownUsers(item.actorIds ?? [], `Уведомление пользователя ${item.userId}`);
  }
  for (const item of orderSeeds) {
    if (item.userId !== undefined && !knownUsers.has(item.userId)) {
      throw new MockServerSeedError(
        `Заказ магазина ${item.value.number} принадлежит отсутствующему пользователю ${item.userId}`,
      );
    }
  }

  const users = new Map<string, UserRecord>();
  const posts = new Map<string, PostRecord>();
  const comments = new Map<string, CommentRecord>();
  const notifications: NotificationRecord[] = [];
  userSeeds.forEach((item, index) => {
    const id = at(userIds, index);
    users.set(
      id,
      seedValue(`Пользователь ${id}`, () => buildUser(item, id, at(usernames, index), index, now)),
    );
  });
  postSeeds.forEach((item, index) => {
    const id = at(postIds, index);
    const poll =
      item.poll === undefined
        ? undefined
        : seedValue(`Пост ${id}`, () =>
            createPoll(id, pollInput({ multipleChoice: false, ...item.poll })),
          );
    posts.set(id, {
      id,
      ...(poll && { poll }),
      authorId: item.authorId,
      content: item.content ?? '',
      spans: structuredClone([...(item.spans ?? [])]),
      attachments: structuredClone([...(item.attachments ?? [])]),
      originalPostId: item.originalPostId ?? null,
      wallRecipientId:
        item.wallRecipientId === item.authorId ? null : (item.wallRecipientId ?? null),
      createdAt: seedTime(item.createdAt, `Пост ${id}`, now),
      editedAt: null,
      likedBy: new Set(item.likedBy),
      deleted: item.deleted ?? false,
    });
  });
  for (const [id, user] of users) {
    if (user.pinnedPostId !== null) {
      const post = posts.get(user.pinnedPostId);
      if (!post || post.deleted || post.authorId !== id || post.wallRecipientId) {
        throw new MockServerSeedError(
          `Невозможно закрепить пост ${user.pinnedPostId} у пользователя ${id}`,
        );
      }
    }
    for (const targetId of user.following) {
      const target = users.get(targetId);
      if (target && blocked(user, target))
        throw new MockServerSeedError(`Блокировка несовместима с подпиской ${id} на ${targetId}`);
    }
  }
  commentSeeds.forEach((item, index) => {
    const id = at(commentIds, index);
    comments.set(id, {
      id,
      postId: item.postId,
      authorId: item.authorId,
      parentCommentId: item.parentCommentId ?? null,
      replyToUserId: item.replyToUserId,
      attachments: structuredClone([...(item.attachments ?? [])]),
      content: item.content ?? '',
      createdAt: seedTime(item.createdAt, `Комментарий ${id}`, now),
      editedAt: null,
      likedBy: new Set(item.likedBy),
      deleted: item.deleted ?? false,
    });
  });
  notificationSeeds.forEach((item, index) => {
    const id = at(notificationIds, index);
    const createdAt = seedTime(item.createdAt, `Уведомление ${id}`, now);
    notifications.push({
      id,
      userId: item.userId,
      type: item.type ?? NotificationType.PostReaction,
      actorIds: [...(item.actorIds ?? [])],
      entityId: item.entityId ?? null,
      parentEntityId: item.parentEntityId ?? null,
      preview: item.preview ?? null,
      isRead: item.isRead ?? false,
      createdAt,
      updatedAt: createdAt,
    });
  });

  const shopProducts = new Map(productSeeds.map((item) => [item.id, structuredClone(item)]));
  const shopOrders = new Map(orderSeeds.map((item) => [item.value.number, structuredClone(item)]));

  return {
    users,
    posts,
    comments,
    notifications,
    ...buildChats(seed?.chats ?? [], knownUsers, now),
    shopProducts,
    shopOrders,
    postSequence: postIds.length + 1,
    commentSequence: commentIds.length + 1,
    notificationSequence: notificationIds.length + 1,
    shopOrderSequence: shopOrders.size + 1,
  };
}
