import { systemClock } from 'itd-api';
import { accessTokenFixture } from '../fixtures/auth.fixtures.js';
import type { RecordedRequest } from '../http/request.types.js';
import { readMockRequest, recordRequest } from '../http/request-capture.utils.js';
import { apiErrorResponse } from '../http/responses.utils.js';
import type { MockHandler } from '../http/router.types.js';
import { compileRoute, defineRoute, matchRoute } from '../http/router.utils.js';
import { ItdTestingError } from '../testing.errors.js';
import { registerChatRoutes } from './chats/chats.routes.js';
import { registerCommentRoutes } from './comments/comments.routes.js';
import { registerFileRoutes } from './files/files.routes.js';
import { registerHashtagRoutes } from './hashtags/hashtags.routes.js';
import { registerNotificationRoutes } from './notifications/notifications.routes.js';
import { registerPostRoutes } from './posts/posts.routes.js';
import { registerSearchRoutes } from './search/search.routes.js';
import { MockServerRuntime } from './server.runtime.js';
import type { CreateMockServerOptions, MockServer, MockServerSeed } from './server.types.js';
import { MockErrorCode } from './shared/domain.constants.js';
import { createRouteContext } from './shared/route.context.js';
import type { RegisteredHandler } from './shared/route.types.js';
import { registerShopRoutes } from './shop/shop.routes.js';
import { registerUserRoutes } from './users/users.routes.js';
import { registerUserSettings } from './users/users.settings.routes.js';

export type {
  CreateMockServerOptions,
  MockCommentSeed,
  MockCommentSnapshot,
  MockNotificationSeed,
  MockNotificationSnapshot,
  MockPostSeed,
  MockPostSnapshot,
  MockServer,
  MockServerClientOptions,
  MockServerSeed,
  MockServerSnapshot,
  MockShopOrderSeed,
  MockShopOrderSnapshot,
  MockUserSeed,
  MockUserSnapshot,
} from './server.types.js';

/** Создаёт сервер API в памяти. Он принимает обычный `fetch`, но не открывает порт. */
export function createMockServer(options: CreateMockServerOptions = {}): MockServer {
  const clock = options.clock ?? systemClock;
  const baseUrl = (options.baseUrl ?? 'https://mock.itd.test').replace(/\/$/, '');
  const runtime = new MockServerRuntime(clock);
  const routes: RegisteredHandler[] = [];
  const overrides: RegisteredHandler[] = [];
  const failures: RegisteredHandler[] = [];
  const requests: RecordedRequest[] = [];
  const unsupportedRequests: RecordedRequest[] = [];
  let initialSeed: MockServerSeed | undefined = options.seed;
  let requestSequence = 0;

  const context = createRouteContext(
    {
      services: runtime.services,
      presenters: runtime.presenters,
      auth: runtime.auth,
    },
    routes,
  );
  registerUserRoutes(context);
  registerUserSettings(context);
  registerPostRoutes(context);
  registerCommentRoutes(context);
  registerNotificationRoutes(context);
  registerChatRoutes(context);
  registerFileRoutes(context);
  registerHashtagRoutes(context);
  registerSearchRoutes(context);
  registerShopRoutes(context);

  const fetchImpl: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const method = request.method.toUpperCase();
    const url = new URL(request.url);
    for (const group of [failures, overrides, routes]) {
      for (const registered of group) {
        const match = matchRoute(registered.compiled, method, url.pathname);
        if (!match) continue;
        if (group === failures) failures.splice(failures.indexOf(registered), 1);
        const parsed = await readMockRequest(request, url, match.params);
        requests.push(recordRequest(parsed, ++requestSequence, clock.now()));
        const response = await registered.handler(parsed);
        // Только внешний обработчик может вернуть тот же Response повторно.
        return group === routes ? response : response.clone();
      }
    }

    const parsed = await readMockRequest(request, url);
    const recorded = recordRequest(parsed, ++requestSequence, clock.now());
    requests.push(recorded);
    unsupportedRequests.push(recorded);
    return apiErrorResponse(
      501,
      MockErrorCode.RouteNotImplemented,
      `Mock server не реализует ${request.method} ${url.pathname}`,
    );
  };

  const registerExternal = (
    collection: RegisteredHandler[],
    method: string,
    path: string,
    handler: MockHandler,
  ): RegisteredHandler => {
    const route = defineRoute(method, path);
    const registered = { route, compiled: compileRoute(route), handler };
    collection.unshift(registered);
    return registered;
  };

  const requireUser = (reference: string) => {
    const user = runtime.services.users.find(reference);
    if (!user) {
      throw new ItdTestingError(`Нет пользователя с id или текущим username ${reference}`);
    }
    return user;
  };

  runtime.load(initialSeed);

  return {
    fetch: fetchImpl,
    get requests() {
      return Object.freeze([...requests]);
    },
    get unsupportedRequests() {
      return Object.freeze([...unsupportedRequests]);
    },
    clientOptions({ as }) {
      const user = requireUser(as);
      return {
        baseUrl,
        fetch: fetchImpl,
        events: {
          chats: { webSocketImpl: runtime.services.chats.events.webSocketImpl, jitter: 0 },
        },
        auth: accessTokenFixture({
          userId: user.profile.id,
          issuedAt: Math.floor(clock.now() / 1000),
        }),
        clock,
        retry: false,
        rateLimit: false,
        userAgent: false,
      };
    },
    snapshot() {
      return runtime.snapshot();
    },
    reset(seed = initialSeed) {
      runtime.load(seed);
      initialSeed = seed;
      requests.length = 0;
      unsupportedRequests.length = 0;
      failures.length = 0;
      requestSequence = 0;
    },
    failNext(method, path, responder) {
      registerExternal(failures, method, path, async (request) => {
        if (responder instanceof Error) throw responder;
        return responder instanceof Response ? responder : responder(request);
      });
    },
    override(method, path, handler) {
      const registered = registerExternal(overrides, method, path, handler);
      return () => {
        const index = overrides.indexOf(registered);
        if (index >= 0) overrides.splice(index, 1);
      };
    },
    notificationEvents({ as }) {
      const user = requireUser(as);
      return runtime.delivery.connect(user);
    },
    dropChatConnections({ as }) {
      runtime.services.chats.events.drop(requireUser(as).profile.id);
    },
    assertNoUnsupportedRequests() {
      if (unsupportedRequests.length > 0) {
        const first = unsupportedRequests[0];
        throw new ItdTestingError(`Mock server не реализует ${first?.method} ${first?.path}`);
      }
    },
    clearRequests() {
      requests.length = 0;
      unsupportedRequests.length = 0;
    },
  };
}
