import { HttpMethod } from '../../http/http.constants.js';
import { apiResponse, emptyResponse, jsonResponse } from '../../http/responses.utils.js';
import { positiveInt } from '../shared/numbers.utils.js';
import { numberedPage } from '../shared/pagination.utils.js';
import { idList, numberedQuery, objectBody, stringField } from '../shared/request.utils.js';
import type { MockRouteContext } from '../shared/route.types.js';
import { selectPin } from './users.pins.js';
import { privacy, updatePrivacy } from './users.privacy.js';

/** Личные настройки, списки доступа и значки текущего пользователя. */
export function registerUserSettings({
  services,
  presenters,
  route,
  requireAuth,
}: MockRouteContext): void {
  const { users } = services;

  route(
    HttpMethod.Get,
    '/api/users/me/privacy',
    requireAuth((_, user) => apiResponse(privacy(user))),
  );
  route(
    HttpMethod.Put,
    '/api/users/me/privacy',
    requireAuth((request, user) => apiResponse(updatePrivacy(user, objectBody(request)))),
  );

  route(
    HttpMethod.Post,
    '/api/users/follow-status',
    requireAuth((request, user) => {
      const ids = idList(objectBody(request), 'userIds');
      return apiResponse(
        Object.fromEntries(ids.map((id) => [id, user.following.has(id) && users.isActive(id)])),
      );
    }),
  );

  route(
    HttpMethod.Get,
    '/api/users/me/blocked',
    requireAuth((request, user) => {
      const query = numberedQuery(request);
      const page = numberedPage(users.byIds(user.blocked.keys()), query);
      return apiResponse(presenters.users.blockedPage(page, user));
    }),
  );
  route(
    HttpMethod.Post,
    '/api/users/:user/block',
    requireAuth(({ params }, user) => {
      users.block(user, users.require(params.user ?? ''));
      return jsonResponse({ blocked: true });
    }),
  );
  route(
    HttpMethod.Delete,
    '/api/users/:user/block',
    requireAuth(({ params }, user) => {
      users.unblock(user, users.require(params.user ?? ''));
      return jsonResponse({ blocked: false });
    }),
  );

  route(
    HttpMethod.Get,
    '/api/users/me/message-allowlist',
    requireAuth((request, user) => {
      const query = numberedQuery(request, positiveInt(request.query.get('limit'), 20));
      const page = numberedPage(users.byIds(user.messageAllowlist.keys()), query);
      return apiResponse(presenters.users.allowlistPage(page, user));
    }),
  );
  for (const method of [HttpMethod.Post, HttpMethod.Delete]) {
    route(
      method,
      '/api/users/:userId/message-allowlist',
      requireAuth(({ params }, user) => {
        const inMessageAllowlist = method === HttpMethod.Post;
        users.setAllowed(user, params.userId ?? '', inMessageAllowlist);
        return apiResponse({ inMessageAllowlist });
      }),
    );
  }

  route(
    HttpMethod.Get,
    '/api/users/me/pins',
    requireAuth((_, user) =>
      apiResponse({ pins: [...user.pins.values()], activePin: user.profile.pin?.slug ?? null }),
    ),
  );
  route(
    HttpMethod.Put,
    '/api/users/me/pin',
    requireAuth((request, user) => {
      selectPin(user, stringField(objectBody(request), 'slug') ?? '');
      return emptyResponse({ status: 200 });
    }),
  );
  route(
    HttpMethod.Delete,
    '/api/users/me/pin',
    requireAuth((_, user) => {
      selectPin(user, null);
      return emptyResponse({ status: 200 });
    }),
  );
}
