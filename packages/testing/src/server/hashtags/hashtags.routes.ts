import { HttpMethod } from '../../http/http.constants.js';
import { apiResponse } from '../../http/responses.utils.js';
import { positiveInt } from '../shared/numbers.utils.js';
import { cursorPage } from '../shared/pagination.utils.js';
import { cursorQuery } from '../shared/request.utils.js';
import type { MockRouteContext } from '../shared/route.types.js';

const TRENDING_LIMIT = 10;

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
      hashtags: hashtags.trending(
        positiveInt(request.query.get('limit'), TRENDING_LIMIT),
        auth.authenticate(request),
      ),
    }),
  );

  route(
    HttpMethod.Get,
    '/api/hashtags/:tag/posts',
    requireAuth((request, viewer) => {
      const tag = request.params.tag ?? '';
      const posts = hashtags.posts(tag, viewer);
      const page = cursorPage(posts, cursorQuery(request));
      return apiResponse(presenters.hashtags.postsPage(hashtags.find(tag, posts), page, viewer));
    }),
  );
}
