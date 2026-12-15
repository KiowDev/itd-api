import { HttpMethod } from '../../http/http.constants.js';
import { apiResponse } from '../../http/responses.utils.js';
import { cursorPage } from '../shared/pagination.utils.js';
import { cursorQuery, pageLimit } from '../shared/request.utils.js';
import type { MockRouteContext } from '../shared/route.types.js';

export function registerHashtagRoutes({
  services,
  presenters,
  route,
  auth,
  requireAuth,
}: MockRouteContext): void {
  const { hashtags } = services;

  route(HttpMethod.Get, '/api/hashtags/trending', (request) =>
    apiResponse({
      hashtags: hashtags.trending(pageLimit(request, 10, 50), auth.authenticate(request)),
    }),
  );

  route(
    HttpMethod.Get,
    '/api/hashtags/:tag/posts',
    requireAuth((request, viewer) => {
      const query = cursorQuery(request, 20, 50);
      const tag = request.params.tag ?? '';
      const posts = hashtags.posts(tag, viewer);
      const page = cursorPage(posts, query);
      return apiResponse(presenters.hashtags.postsPage(hashtags.find(tag, posts), page, viewer));
    }),
  );
}
