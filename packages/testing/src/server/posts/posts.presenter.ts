import type { LikeResult, OriginalPost, Post, PostStats } from 'itd-api';
import { postFixture } from '../../fixtures/models.fixtures.js';
import type { CommentService } from '../comments/comments.service.js';
import type { CursorSlice } from '../shared/pagination.types.js';
import { cursorPagination } from '../shared/pagination.utils.js';
import type { UserPresenter } from '../users/users.presenter.js';
import type { UserService } from '../users/users.service.js';
import type { UserRecord } from '../users/users.types.js';
import { pollResult } from './posts.poll.js';
import type { PostService } from './posts.service.js';
import type { PostPage, PostRecord, PostUpdateResponse } from './posts.types.js';
import { postgresStamp } from './posts.utils.js';

/** Счётчики запрошенных записей и сведения о репостах без повторного обхода хранилища. */
interface PageCounts {
  comments: Map<string, number>;
  reposters: Map<string, Set<string>>;
}

/** Посты в форме ответов API относительно текущего пользователя. @internal */
export class PostPresenter {
  readonly #users: UserService;
  readonly #posts: PostService;
  readonly #comments: CommentService;
  readonly #userPresenter: UserPresenter;

  constructor(
    users: UserService,
    posts: PostService,
    comments: CommentService,
    userPresenter: UserPresenter,
  ) {
    this.#users = users;
    this.#posts = posts;
    this.#comments = comments;
    this.#userPresenter = userPresenter;
  }

  /** Для страницы учитывает и исходные записи, вложенные в репосты. */
  #counts(posts: readonly PostRecord[], viewer: UserRecord, includeParents: boolean): PageCounts {
    const ids = new Set<string>();
    for (const post of posts) {
      ids.add(post.id);
      if (includeParents && post.originalPostId) ids.add(post.originalPostId);
    }
    if (!ids.size) return { comments: new Map(), reposters: new Map() };
    return {
      comments: this.#comments.countsFor(ids, viewer, 'postId'),
      reposters: this.#posts.repostersFor(ids, viewer),
    };
  }

  /** Одинаковые показатели для одиночной записи, ленты и пакетного запроса. */
  #counters(post: PostRecord, counts: PageCounts) {
    return {
      likesCount: post.likedBy.size,
      commentsCount: counts.comments.get(post.id) ?? 0,
      repostsCount: counts.reposters.get(post.id)?.size ?? 0,
      viewsCount: 0,
    };
  }

  /** Статистика не требует загрузки авторов, содержимого и вложений. */
  stats(posts: readonly PostRecord[], viewer: UserRecord): PostStats[] {
    const counts = this.#counts(posts, viewer, false);
    return posts.map((post) => ({
      id: post.id,
      ...this.#counters(post, counts),
      dominantEmoji: null,
    }));
  }

  /** Собирает поля записи, зависящие от текущего пользователя. */
  post(post: PostRecord, viewer: UserRecord, counts = this.#counts([post], viewer, true)): Post {
    const parent = this.#posts.activeParent(post, viewer);
    return postFixture({
      id: post.id,
      content: post.content,
      spans: structuredClone(post.spans),
      attachments: structuredClone(post.attachments),
      author: this.#author(post),
      wallRecipientId: post.wallRecipientId,
      ...this.#counters(post, counts),
      ...(post.poll && { poll: pollResult(post, viewer.profile.id) }),
      isLiked: post.likedBy.has(viewer.profile.id),
      isReposted: counts.reposters.get(post.id)?.has(viewer.profile.id) ?? false,
      isOwner: post.authorId === viewer.profile.id,
      originalPost: parent ? this.#originalPost(parent, counts) : null,
      editedAt: post.editedAt,
      createdAt: post.createdAt,
    });
  }

  /** Курсорная страница постов в форме ответа API: `{ posts, pagination }`. */
  page(slice: CursorSlice<PostRecord>, viewer: UserRecord): PostPage {
    const counts = this.#counts(slice.items, viewer, true);
    return {
      posts: slice.items.map((post) => this.post(post, viewer, counts)),
      pagination: cursorPagination(slice),
    };
  }

  updateResult(post: PostRecord): PostUpdateResponse {
    return {
      id: post.id,
      content: post.content,
      spans: structuredClone(post.spans),
      updatedAt: post.editedAt ?? post.createdAt,
    };
  }

  likeResult(post: PostRecord, liked: boolean): LikeResult {
    return { liked, likesCount: post.likedBy.size };
  }

  /**
   * Пост, который репостнули: один уровень, без признаков относительно текущего пользователя.
   * Дата — в формате PostgreSQL, как на проде. Удалённый родитель вместо объекта отдаётся `null`,
   * поэтому `isDeleted` здесь всегда `false`.
   */
  #originalPost(post: PostRecord, counts: PageCounts): OriginalPost {
    return {
      id: post.id,
      content: post.content,
      spans: structuredClone(post.spans),
      author: this.#author(post),
      attachments: structuredClone(post.attachments),
      ...this.#counters(post, counts),
      isDeleted: false,
      createdAt: postgresStamp(post.createdAt),
    };
  }

  #author(post: PostRecord): Post['author'] {
    const author = this.#users.get(post.authorId);
    if (!author) throw new Error(`У поста ${post.id} нет автора ${post.authorId}`);
    return this.#userPresenter.author(author);
  }
}
