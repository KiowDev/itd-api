import type { PaginationOptions, RequestOptions } from '../core/options.js';
import { pickArray } from '../core/unwrap.js';
import { encodePathSegment } from '../core/url.js';
import { defineBuiltInOperation } from '../domain/operations.js';
import type { Hashtag, Post } from '../models/content.js';
import { BaseResource } from './base.js';
import { postPageOperation } from './content-operations.js';
import { type Page, PaginationMode, type Paginator } from './pagination.js';

const HASHTAG_POSTS = postPageOperation('hashtags.posts');
const HASHTAGS_TRENDING = defineBuiltInOperation<Hashtag[]>('hashtags.trending', (body) =>
  pickArray<Hashtag>(body, 'hashtags'),
);

/** Параметры запроса постов по хэштегу. */
export interface HashtagPostsParams {
  /** Постов на странице. По умолчанию 20, максимум 50. */
  limit?: number;
  cursor?: string;
}

/**
 * Хэштеги.
 *
 * Доступна как `itd.hashtags`.
 */
export class HashtagsResource extends BaseResource {
  /** Посты по хэштегу: `/api/hashtags/{tag}/posts`, курсорная пагинация. */
  readonly #posts = this.paginated<Post, HashtagPostsParams & { tag: string }>({
    operation: HASHTAG_POSTS,
    path: (p) => `/api/hashtags/${encodePathSegment(p.tag, 'tag')}/posts`,
    query: (p) => ({ limit: p.limit }),
    start: (p) => (p.cursor ? { cursor: p.cursor } : {}),
    mode: PaginationMode.Cursor,
  });

  /** Загружает трендовые хэштеги. По умолчанию 10, максимум 50. */
  trending(params: { limit?: number } = {}, options: RequestOptions = {}): Promise<Hashtag[]> {
    return this.http.execute(HASHTAGS_TRENDING, {
      path: '/api/hashtags/trending',
      query: { limit: params.limit },
      ...options,
    });
  }

  /**
   * Загружает страницу постов по хэштегу.
   *
   * @param tag название без решётки; кодируется автоматически, поэтому кириллица
   * и пробелы допустимы
   */
  posts(
    tag: string,
    params: HashtagPostsParams = {},
    options: RequestOptions = {},
  ): Promise<Page<Post>> {
    return this.#posts.list({ ...params, tag }, options);
  }

  /** Перебирает посты по хэштегу. */
  iteratePosts(
    tag: string,
    params: HashtagPostsParams = {},
    options: PaginationOptions = {},
  ): Paginator<Post> {
    return this.#posts.iterate({ ...params, tag }, options);
  }
}
