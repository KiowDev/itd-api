import { FeedTab } from 'itd-api';
import { HttpMethod } from '../../http/http.constants.js';
import type { MockRequest } from '../../http/request.types.js';
import { apiResponse, emptyResponse } from '../../http/responses.utils.js';
import type { MockHandler } from '../../http/router.types.js';
import { MockDomainError } from '../shared/domain.errors.js';
import { cursorPage } from '../shared/pagination.utils.js';
import {
  attachmentIds,
  cursorQuery,
  idList,
  objectBody,
  spansField,
  stringField,
} from '../shared/request.utils.js';
import type { MockRouteContext } from '../shared/route.types.js';
import type { UserRecord } from '../users/users.types.js';
import { pollInput, pollResult, vote } from './posts.poll.js';
import type { PostRecord } from './posts.types.js';

export function registerPostRoutes({
  services,
  presenters,
  route,
  requireAuth,
}: MockRouteContext): void {
  const { posts, users } = services;

  /** Лента, стена и понравившиеся записи используют одинаковые ограничения страницы. */
  const postPage = (load: (request: MockRequest, viewer: UserRecord) => PostRecord[]) =>
    requireAuth((request, viewer) => {
      const query = cursorQuery(request, 20, 50);
      return apiResponse(presenters.posts.page(cursorPage(load(request, viewer), query), viewer));
    });

  const feedOf = (request: MockRequest, viewer: UserRecord): PostRecord[] => {
    const tab = request.query.get('tab');
    switch (tab) {
      case null:
      case FeedTab.Popular:
        return posts.feed(viewer);
      case FeedTab.Following:
        return posts.followingFeed(viewer);
      case FeedTab.Clan:
        return posts.clanFeed(viewer);
      default:
        throw MockDomainError.validation(`Неизвестная вкладка ленты ${tab}`);
    }
  };

  route(HttpMethod.Get, '/api/posts', postPage(feedOf));

  route(
    HttpMethod.Get,
    '/api/posts/user/:user',
    postPage(({ params }, viewer) => posts.wall(users.require(params.user ?? '', viewer), viewer)),
  );

  route(
    HttpMethod.Get,
    '/api/posts/user/:user/liked',
    postPage(({ params }, viewer) => posts.likedBy(users.require(params.user ?? ''), viewer)),
  );

  route(
    HttpMethod.Post,
    '/api/posts',
    requireAuth((request, user) => {
      const body = objectBody(request);
      const post = posts.create(user, {
        ...('poll' in body && { poll: pollInput(body.poll) }),
        attachments: services.files.attachments(attachmentIds(body.attachmentIds)),
        content: stringField(body, 'content') ?? '',
        spans: spansField(body) ?? [],
        wallRecipientId: stringField(body, 'wallRecipientId') ?? null,
      });
      return apiResponse(presenters.posts.post(post, user), { status: 201 });
    }),
  );

  route(
    HttpMethod.Get,
    '/api/posts/:postId',
    requireAuth((request, viewer) =>
      apiResponse(
        presenters.posts.post(posts.requireActive(request.params.postId ?? '', viewer), viewer),
      ),
    ),
  );

  route(
    HttpMethod.Put,
    '/api/posts/:postId',
    requireAuth((request, user) => {
      const post = posts.requireOwn(request.params.postId ?? '', user);
      const body = objectBody(request);
      posts.edit(post, { content: stringField(body, 'content'), spans: spansField(body) });
      return apiResponse(presenters.posts.updateResult(post));
    }),
  );

  route(
    HttpMethod.Delete,
    '/api/posts/:postId',
    requireAuth((request, user) => {
      posts.remove(posts.requireOwn(request.params.postId ?? '', user));
      return emptyResponse();
    }),
  );

  route(
    HttpMethod.Post,
    '/api/posts/:postId/restore',
    requireAuth((request, user) => {
      posts.restore(posts.requireOwn(request.params.postId ?? '', user));
      return emptyResponse();
    }),
  );

  route(
    HttpMethod.Post,
    '/api/posts/:postId/repost',
    requireAuth((request, user) => {
      const content = stringField(objectBody(request), 'content') ?? '';
      const repost = posts.repost(user, request.params.postId ?? '', content);
      return apiResponse(presenters.posts.post(repost, user), { status: 201 });
    }),
  );

  route(
    HttpMethod.Delete,
    '/api/posts/:postId/repost',
    requireAuth((request, user) => {
      const repostsCount = posts.unrepost(user, request.params.postId ?? '');
      return apiResponse({ success: true, repostsCount });
    }),
  );

  for (const method of [HttpMethod.Post, HttpMethod.Delete]) {
    route(
      method,
      '/api/posts/:postId/pin',
      requireAuth(({ params }, user) =>
        apiResponse(posts.pin(user, params.postId ?? '', method === HttpMethod.Post)),
      ),
    );
  }

  route(
    HttpMethod.Post,
    '/api/posts/:postId/poll/vote',
    requireAuth((request, user) => {
      const post = posts.requireActive(request.params.postId ?? '', user);
      vote(post, user.profile.id, idList(objectBody(request), 'optionIds'));
      return apiResponse(pollResult(post, user.profile.id));
    }),
  );
  route(
    HttpMethod.Post,
    '/api/posts/stats',
    requireAuth((request, viewer) => {
      const ids = idList(objectBody(request), 'ids');
      return apiResponse({ posts: presenters.posts.stats(posts.byIds(ids, viewer), viewer) });
    }),
  );

  const reaction = (liked: boolean): MockHandler =>
    requireAuth((request, user) => {
      const post = posts.requireActive(request.params.postId ?? '', user);
      if (liked) posts.like(user, post);
      else posts.unlike(user, post);
      return apiResponse(presenters.posts.likeResult(post, liked));
    });
  route(HttpMethod.Post, '/api/posts/:postId/like', reaction(true));
  route(HttpMethod.Delete, '/api/posts/:postId/like', reaction(false));
}
