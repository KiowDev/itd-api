import type { ItdClock } from 'itd-api';
import { ChatDelivery } from './chats/chats.delivery.js';
import { ChatService } from './chats/chats.service.js';
import { CommentPresenter } from './comments/comments.presenter.js';
import { CommentService } from './comments/comments.service.js';
import { FileService } from './files/files.service.js';
import { HashtagPresenter } from './hashtags/hashtags.presenter.js';
import { HashtagService } from './hashtags/hashtags.service.js';
import { NotificationDelivery } from './notifications/notification.delivery.js';
import { NotificationPresenter } from './notifications/notifications.presenter.js';
import { NotificationService } from './notifications/notifications.service.js';
import { PostPresenter } from './posts/posts.presenter.js';
import { PostService } from './posts/posts.service.js';
import { SearchPresenter } from './search/search.presenter.js';
import { SearchService } from './search/search.service.js';
import type {
  MockPresenters,
  MockServerSeed,
  MockServerSnapshot,
  MockServices,
} from './server.types.js';
import { TokenAuthenticator } from './shared/token.authenticator.js';
import { ShopPresenter } from './shop/shop.presenter.js';
import { ShopService } from './shop/shop.service.js';
import { MockStore } from './store/mock.store.js';
import { buildStoreContents } from './store/seed.builder.js';
import { createSnapshot } from './store/snapshot.builder.js';
import { UserPresenter } from './users/users.presenter.js';
import { UserService } from './users/users.service.js';

/** Хранилище, сервисы и presenters одного mock-server, связанные через конструкторы. @internal */
export class MockServerRuntime {
  readonly store: MockStore;
  readonly services: MockServices;
  readonly presenters: MockPresenters;
  readonly delivery: NotificationDelivery;
  readonly auth: TokenAuthenticator;

  constructor(clock: ItdClock) {
    const store = new MockStore(clock);
    const notifications = new NotificationService(store);
    const users = new UserService(store, notifications);
    const posts = new PostService(store, users, notifications);
    const comments = new CommentService(store, users, posts, notifications);
    const hashtags = new HashtagService(posts);
    const search = new SearchService(users, hashtags);
    this.auth = new TokenAuthenticator(users);
    const chats = new ChatService(store, users, new ChatDelivery(store, this.auth));
    const files = new FileService(store);
    const shop = new ShopService(store);
    const userPresenter = new UserPresenter(users, posts, chats.events);
    const notificationPresenter = new NotificationPresenter(users, userPresenter);

    this.store = store;
    this.services = { users, posts, comments, notifications, chats, files, hashtags, search, shop };
    const postPresenter = new PostPresenter(users, posts, comments, userPresenter);
    this.presenters = {
      users: userPresenter,
      posts: postPresenter,
      comments: new CommentPresenter(users, comments, userPresenter),
      notifications: notificationPresenter,
      hashtags: new HashtagPresenter(postPresenter),
      search: new SearchPresenter(userPresenter),
      shop: new ShopPresenter(),
    };
    this.delivery = new NotificationDelivery(notifications, notificationPresenter);
  }

  /** Валидирует seed полностью и заменяет данные только после успешной сборки. */
  load(seed: MockServerSeed | undefined): void {
    this.store.load(buildStoreContents(seed, () => this.store.now()));
    this.services.chats.events.reset();
    this.delivery.detachAll();
  }

  snapshot(): MockServerSnapshot {
    return createSnapshot(this.store, this.presenters.users);
  }
}
