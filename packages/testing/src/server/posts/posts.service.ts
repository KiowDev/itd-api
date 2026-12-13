import { ItdErrorCode, NotificationType, type PinPostResult } from 'itd-api';
import type { CommentRecord } from '../comments/comments.types.js';
import { mentionedUsers } from '../notifications/notifications.mentions.js';
import type { NotificationService } from '../notifications/notifications.service.js';
import { canAccess } from '../shared/access.utils.js';
import { MockDomainError } from '../shared/domain.errors.js';
import type { MockStore } from '../store/mock.store.js';
import { blocked, canReadProfile } from '../users/users.privacy.js';
import type { UserService } from '../users/users.service.js';
import type { UserRecord } from '../users/users.types.js';
import { clanOf } from '../users/users.utils.js';
import { createPoll } from './posts.poll.js';
import type { NewPost, PostEdit, PostRecord } from './posts.types.js';

function newestFirst(a: PostRecord, b: PostRecord): number {
  return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
}

/** Посты, их публикация, удаление и реакции. @internal */
export class PostService {
  readonly #store: MockStore;
  readonly #users: UserService;
  readonly #notifications: NotificationService;

  constructor(store: MockStore, users: UserService, notifications: NotificationService) {
    this.#store = store;
    this.#users = users;
    this.#notifications = notifications;
  }

  /** Все активные посты, сначала новые. */
  feed(viewer?: UserRecord): PostRecord[] {
    return this.#active(viewer, () => true);
  }

  /** Активные посты авторов, на которых подписан пользователь. */
  followingFeed(viewer: UserRecord): PostRecord[] {
    return this.#active(viewer, (post) => viewer.following.has(post.authorId));
  }

  /** Активные посты авторов из клана пользователя (`clanAvatar`), включая его собственные. */
  clanFeed(viewer: UserRecord): PostRecord[] {
    const clan = clanOf(viewer);
    return this.#active(viewer, (post) => {
      const author = this.#users.get(post.authorId);
      return author !== undefined && clanOf(author) === clan;
    });
  }

  /**
   * Активные посты, которые лайкнул владелец списка. Если `likesVisibility` закрывает список
   * от обращающегося, список пуст: прод в этом случае не отвечает ошибкой.
   */
  likedBy(owner: UserRecord, viewer: UserRecord): PostRecord[] {
    const visible = canAccess(owner.profile.likesVisibility, this.#users.relation(owner, viewer));
    if (!visible || !canReadProfile(owner, viewer)) return [];
    return this.#active(viewer, (post) => post.likedBy.has(owner.profile.id));
  }

  /** Активные посты на стене пользователя: свои без адресата и адресованные ему. */
  wall(owner: UserRecord, viewer: UserRecord = owner): PostRecord[] {
    if (!canReadProfile(owner, viewer)) return [];
    const items = this.#active(
      viewer,
      (post) => (post.wallRecipientId ?? post.authorId) === owner.profile.id,
    );
    if (owner.pinnedPostId) {
      const index = items.findIndex((post) => post.id === owner.pinnedPostId);
      if (index > 0) items.unshift(...items.splice(index, 1));
    }
    return items;
  }

  /** Открепление старого поста не снимает закрепление с нового. */
  pin(owner: UserRecord, postId: string, pinned: boolean): PinPostResult {
    const post = this.requireOwn(postId, owner);
    if (post.deleted) throw MockDomainError.notFound('Post not found');
    if (post.wallRecipientId)
      throw MockDomainError.forbidden('Закрепить можно запись на своей стене');
    if (pinned) owner.pinnedPostId = post.id;
    else if (owner.pinnedPostId === post.id) owner.pinnedPostId = null;
    return { success: true, pinnedPostId: owner.pinnedPostId };
  }

  /** Для пакетной статистики пропускает повторы, неизвестные и недоступные записи. */
  byIds(ids: readonly string[], viewer: UserRecord): PostRecord[] {
    const posts: PostRecord[] = [];
    for (const id of new Set(ids)) {
      const post = this.#store.posts.get(id);
      if (post && this.#visible(post, viewer)) posts.push(post);
    }
    return posts;
  }

  activeCountBy(author: UserRecord): number {
    let count = 0;
    for (const post of this.#store.posts.values()) {
      if (!post.deleted && post.authorId === author.profile.id) count += 1;
    }
    return count;
  }

  /** Учитывает видимость автора и стены при чтении связанных комментариев. */
  isActive(postId: string, viewer?: UserRecord): boolean {
    const post = this.#store.posts.get(postId);
    return post !== undefined && this.#visible(post, viewer);
  }

  /** Скрытые записи возвращают ту же ошибку, что и неизвестные. */
  requireActive(postId: string, viewer?: UserRecord): PostRecord {
    const post = this.#store.posts.get(postId);
    if (!post || !this.#visible(post, viewer)) throw MockDomainError.notFound('Post not found');
    return post;
  }

  /** Пост автора, в том числе удалённый: автор может его восстановить. */
  requireOwn(postId: string, author: UserRecord): PostRecord {
    const post = this.#store.posts.get(postId);
    if (!post) throw MockDomainError.notFound('Post not found');
    if (post.authorId !== author.profile.id) {
      throw MockDomainError.forbidden('Пост принадлежит другому пользователю');
    }
    return post;
  }

  /**
   * Публикует пост. Пост на своей стене хранится без адресата; на чужую стену можно писать,
   * только если её `wallAccess` разрешает это автору.
   */
  create(author: UserRecord, input: NewPost): PostRecord {
    const post = this.#insert({
      authorId: author.profile.id,
      content: input.content,
      spans: input.spans,
      attachments: input.attachments ?? [],
      originalPostId: null,
      wallRecipientId: this.#wallRecipient(author, input.wallRecipientId),
    });
    if (input.poll) post.poll = createPoll(post.id, input.poll);
    if (post.wallRecipientId) {
      this.#notifications.notify({
        recipientId: post.wallRecipientId,
        type: NotificationType.WallPost,
        actorId: author.profile.id,
        entityId: post.id,
        preview: post.content,
      });
    }
    this.notifyMentions(post);
    return post;
  }

  /** Упоминание получает только тот, кто может открыть исходную запись. */
  notifyMentions(source: PostRecord | CommentRecord): void {
    const comment = 'postId' in source;
    if (!source.content.includes('@') && (comment || !source.spans.length)) return;
    const postId = comment ? source.postId : source.id;
    for (const user of mentionedUsers(
      source.content,
      comment ? [] : source.spans,
      this.#store.users,
    )) {
      if (!this.isActive(postId, user)) continue;
      this.#notifications.notify({
        type: comment ? NotificationType.CommentMention : NotificationType.PostMention,
        recipientId: user.profile.id,
        actorId: source.authorId,
        entityId: source.id,
        parentEntityId: comment ? postId : null,
        preview: source.content,
      });
    }
  }

  edit(post: PostRecord, changes: PostEdit): void {
    if (changes.content !== undefined) {
      post.content = changes.content;
      post.spans = changes.spans ?? [];
    } else if (changes.spans !== undefined) {
      post.spans = changes.spans;
    }
    post.editedAt = this.#store.now();
  }

  remove(post: PostRecord): void {
    post.deleted = true;
    const author = this.#users.get(post.authorId);
    if (author?.pinnedPostId === post.id) author.pinnedPostId = null;
  }

  restore(post: PostRecord): void {
    post.deleted = false;
  }

  /**
   * Репостит пост с необязательным текстом. Каждый вызов создаёт новый репост, но автор поста
   * получает уведомление только о первом активном репосте пользователя. Репост репоста
   * ссылается на сам репост, поэтому цепочка может быть любой длины.
   */
  repost(user: UserRecord, postId: string, content: string): PostRecord {
    const parent = this.requireActive(postId, user);
    const firstRepost = !this.hasReposted(user, parent.id);
    const repost = this.#insert({
      authorId: user.profile.id,
      content,
      spans: [],
      attachments: [],
      originalPostId: parent.id,
      wallRecipientId: null,
    });
    if (firstRepost) {
      this.#notifications.notify({
        recipientId: parent.authorId,
        type: NotificationType.PostRepost,
        actorId: user.profile.id,
        entityId: repost.id,
        preview: parent.content,
      });
    }
    this.notifyMentions(repost);
    return repost;
  }

  /**
   * Удаляет все репосты поста от пользователя и возвращает, сколько пользователей его ещё
   * репостят. Сам пост и чужие репосты не меняются; удалённый исходный пост отмене не мешает.
   */
  unrepost(user: UserRecord, postId: string): number {
    const reposts = this.#repostsBy(user, postId);
    if (reposts.length === 0) throw MockDomainError.notFound('Repost not found');
    for (const repost of reposts) this.remove(repost);
    return this.repostersFor(new Set([postId]), user).get(postId)?.size ?? 0;
  }

  /** Есть ли у пользователя активный репост поста. */
  hasReposted(user: UserRecord, postId: string): boolean {
    return this.#repostsBy(user, postId).length > 0;
  }

  /** Сколько пользователей репостят пост: несколько репостов одного пользователя считаются одним. */
  repostsCount(post: PostRecord): number {
    return this.repostersFor(new Set([post.id])).get(post.id)?.size ?? 0;
  }

  /** Пост, который репостнули, если он виден. */
  activeParent(post: PostRecord, viewer?: UserRecord): PostRecord | undefined {
    if (!post.originalPostId) return undefined;
    const parent = this.#store.posts.get(post.originalPostId);
    return parent && this.#visible(parent, viewer) ? parent : undefined;
  }

  /** Ставит реакцию. Уведомление автор получает только о новой реакции. */
  like(user: UserRecord, post: PostRecord): void {
    if (post.likedBy.has(user.profile.id)) return;
    post.likedBy.add(user.profile.id);
    this.#notifications.notify({
      recipientId: post.authorId,
      type: NotificationType.PostReaction,
      actorId: user.profile.id,
      entityId: post.id,
      preview: post.content,
    });
  }

  unlike(user: UserRecord, post: PostRecord): void {
    post.likedBy.delete(user.profile.id);
  }

  #insert(
    fields: Omit<PostRecord, 'id' | 'createdAt' | 'editedAt' | 'likedBy' | 'deleted'>,
  ): PostRecord {
    const post: PostRecord = {
      id: this.#store.nextPostId(),
      ...fields,
      createdAt: this.#store.now(),
      editedAt: null,
      likedBy: new Set(),
      deleted: false,
    };
    this.#store.posts.set(post.id, post);
    return post;
  }

  #active(viewer: UserRecord | undefined, predicate: (post: PostRecord) => boolean): PostRecord[] {
    return [...this.#store.posts.values()]
      .filter((post) => predicate(post) && this.#visible(post, viewer))
      .sort(newestFirst);
  }

  #repostsBy(user: UserRecord, postId: string): PostRecord[] {
    return [...this.#store.posts.values()].filter(
      (post) =>
        !post.deleted && post.originalPostId === postId && post.authorId === user.profile.id,
    );
  }

  /** Собирает уникальных авторов репостов за один проход по всей странице. */
  repostersFor(ids: ReadonlySet<string>, viewer?: UserRecord): Map<string, Set<string>> {
    const reposters = new Map<string, Set<string>>();
    for (const post of this.#store.posts.values()) {
      const id = post.originalPostId;
      if (!id || !ids.has(id) || !this.#visible(post, viewer)) continue;
      const authors = reposters.get(id) ?? new Set<string>();
      authors.add(post.authorId);
      reposters.set(id, authors);
    }
    return reposters;
  }

  #visible(post: PostRecord, viewer?: UserRecord): boolean {
    if (post.deleted) return false;
    const author = this.#users.get(post.authorId);
    if (!author || author.deactivated) return false;
    if (!post.wallRecipientId) return canReadProfile(author, viewer);
    const owner = this.#users.get(post.wallRecipientId);
    if (!owner || owner.deactivated) return false;
    if (viewer === owner || viewer === author) return !blocked(owner, author);
    return canReadProfile(owner, viewer) && canReadProfile(author, viewer);
  }

  #wallRecipient(author: UserRecord, recipientId: string | null): string | null {
    if (!recipientId || recipientId === author.profile.id) return null;
    const recipient = this.#users.get(recipientId);
    if (!recipient || recipient.deactivated) throw MockDomainError.notFound('User not found');
    if (
      !canReadProfile(recipient, author) ||
      !canAccess(recipient.profile.wallAccess, this.#users.relation(recipient, author))
    ) {
      throw new MockDomainError(
        403,
        ItdErrorCode.WRITE_ACCESS_RESTRICTED,
        'Стена закрыта для записей',
      );
    }
    return recipient.profile.id;
  }
}
