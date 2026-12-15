import { HttpMethod } from '../../http/http.constants.js';
import { apiResponse, emptyResponse } from '../../http/responses.utils.js';
import type { MockHandler } from '../../http/router.types.js';
import { cursorPage, numberedPage } from '../shared/pagination.utils.js';
import {
  attachmentIds,
  cursorQuery,
  numberedQuery,
  objectBody,
  pageLimit,
  stringField,
} from '../shared/request.utils.js';
import type { MockRouteContext } from '../shared/route.types.js';

export function registerCommentRoutes({
  services,
  presenters,
  route,
  requireAuth,
}: MockRouteContext): void {
  const { comments, posts } = services;

  route(
    HttpMethod.Get,
    '/api/posts/:postId/comments',
    requireAuth((request, viewer) => {
      const query = cursorQuery(request, 10, 500);
      const all = comments.topLevel(
        posts.requireActive(request.params.postId ?? '', viewer),
        viewer,
      );
      const page = cursorPage(all, query);
      return apiResponse(presenters.comments.page(page, viewer, all.length));
    }),
  );

  route(
    HttpMethod.Post,
    '/api/posts/:postId/comments',
    requireAuth((request, user) => {
      const post = posts.requireActive(request.params.postId ?? '', user);
      const body = objectBody(request);
      const comment = comments.create(
        post,
        user,
        stringField(body, 'content') ?? '',
        services.files.attachments(attachmentIds(body.attachmentIds)),
      );
      return apiResponse(presenters.comments.comment(comment, user), { status: 201 });
    }),
  );

  route(
    HttpMethod.Get,
    '/api/comments/:commentId/replies',
    requireAuth((request, viewer) => {
      const query = numberedQuery(request, pageLimit(request, 10, 100));
      const parent = comments.requireActive(request.params.commentId ?? '', viewer);
      const page = numberedPage(comments.replies(parent, viewer), query);
      return apiResponse(presenters.comments.replyPage(page, viewer));
    }),
  );

  route(
    HttpMethod.Post,
    '/api/comments/:commentId/replies',
    requireAuth((request, user) => {
      const parent = comments.requireActive(request.params.commentId ?? '', user);
      const body = objectBody(request);
      const reply = comments.reply(
        parent,
        user,
        stringField(body, 'content') ?? '',
        stringField(body, 'replyToUserId'),
        services.files.attachments(attachmentIds(body.attachmentIds)),
      );
      return apiResponse(presenters.comments.comment(reply, user), { status: 201 });
    }),
  );

  route(
    HttpMethod.Patch,
    '/api/comments/:commentId',
    requireAuth((request, user) => {
      const comment = comments.requireOwn(request.params.commentId ?? '', user);
      comments.edit(comment, stringField(objectBody(request), 'content'));
      return apiResponse(presenters.comments.updateResult(comment));
    }),
  );

  route(
    HttpMethod.Delete,
    '/api/comments/:commentId',
    requireAuth((request, user) => {
      comments.remove(comments.requireOwn(request.params.commentId ?? '', user));
      return emptyResponse();
    }),
  );

  route(
    HttpMethod.Post,
    '/api/comments/:commentId/restore',
    requireAuth((request, user) => {
      comments.restore(comments.requireOwn(request.params.commentId ?? '', user));
      return emptyResponse();
    }),
  );

  const reaction = (liked: boolean): MockHandler =>
    requireAuth((request, user) => {
      const comment = comments.requireActive(request.params.commentId ?? '', user);
      if (liked) comments.like(user, comment);
      else comments.unlike(user, comment);
      return apiResponse(presenters.comments.likeResult(comment, liked));
    });
  route(HttpMethod.Post, '/api/comments/:commentId/like', reaction(true));
  route(HttpMethod.Delete, '/api/comments/:commentId/like', reaction(false));
}
