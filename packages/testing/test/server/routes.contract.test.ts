import { describe, expect, it } from 'vitest';
import { createMockServer, HttpMethod } from '../../src/index.js';
import { ALICE, BOB, CAROL } from './test-server.utils.js';

const MESSENGER = '/api/v1/messenger';
const CHATS = `${MESSENGER}/chats`;
const CHAT = `${CHATS}/dialog`;
const MESSAGES = `${CHAT}/messages`;
const UPLOAD = `${MESSENGER}/media/upload`;
const form = new FormData();
form.set('file', new Blob(['x'], { type: 'image/png' }), 'photo.png');

const ORDER = {
  items: [{ productId: 'hoodie', size: 'M', color: null, qty: 1 }],
  recipient: {
    name: 'Покупатель',
    phone: '+70000000000',
    email: 'buyer@example.test',
    country: 'Россия',
    city: 'Москва',
    address: 'Тестовая улица, 1',
    cityCode: 44,
    deliveryPoint: '',
    comment: '',
  },
  consents: [],
  consentContext: { form: 'checkout', page: '/shop', visitorId: 'visitor' },
};

/** Каждый встроенный маршрут mock-server с допустимыми параметрами. */
const SUPPORTED: ReadonlyArray<readonly [string, string, unknown?]> = [
  [HttpMethod.Get, '/api/profile'],
  [HttpMethod.Get, '/api/users/me'],
  [HttpMethod.Put, '/api/users/me', { displayName: 'Алиса' }],
  [HttpMethod.Get, '/api/users/check-username?username=free_name'],
  [HttpMethod.Get, '/api/users/bob'],
  [HttpMethod.Get, '/api/users/bob/followers'],
  [HttpMethod.Get, '/api/users/bob/following'],
  [HttpMethod.Get, '/api/users/stats/top-clans'],
  [HttpMethod.Post, '/api/users/bob/follow'],
  [HttpMethod.Post, '/api/users/follow-status', { userIds: [BOB, CAROL] }],
  [HttpMethod.Delete, '/api/users/bob/follow'],
  [HttpMethod.Post, '/api/users/bob/block'],
  [HttpMethod.Get, '/api/users/me/blocked'],
  [HttpMethod.Delete, '/api/users/bob/block'],
  [HttpMethod.Get, '/api/users/me/privacy'],
  [HttpMethod.Put, '/api/users/me/privacy', { showLastSeen: false }],
  [HttpMethod.Post, `/api/users/${BOB}/message-allowlist`],
  [HttpMethod.Get, '/api/users/me/message-allowlist'],
  [HttpMethod.Delete, `/api/users/${BOB}/message-allowlist`],
  [HttpMethod.Get, '/api/users/me/pins'],
  [HttpMethod.Put, '/api/users/me/pin', { slug: 'test' }],
  [HttpMethod.Delete, '/api/users/me/pin'],
  [HttpMethod.Get, '/api/posts'],
  [HttpMethod.Get, '/api/posts?tab=following'],
  [HttpMethod.Get, '/api/posts/user/bob'],
  [HttpMethod.Get, '/api/posts/user/bob/liked'],
  [HttpMethod.Post, '/api/posts', { content: 'Пост' }],
  [HttpMethod.Get, '/api/posts/post-1'],
  [HttpMethod.Post, '/api/posts/own-post/pin'],
  [HttpMethod.Delete, '/api/posts/own-post/pin'],
  [HttpMethod.Post, '/api/posts/post-1/poll/vote', { optionIds: ['poll-post-1-option-1'] }],
  [HttpMethod.Post, '/api/posts/stats', { ids: ['post-1', 'own-post'] }],
  [HttpMethod.Put, '/api/posts/own-post', { content: 'Изменён' }],
  [HttpMethod.Post, '/api/posts/post-1/like'],
  [HttpMethod.Delete, '/api/posts/post-1/like'],
  [HttpMethod.Post, '/api/posts/post-1/repost', { content: '' }],
  [HttpMethod.Delete, '/api/posts/post-1/repost'],
  [HttpMethod.Delete, '/api/posts/own-post'],
  [HttpMethod.Post, '/api/posts/own-post/restore'],
  [HttpMethod.Get, '/api/posts/post-1/comments'],
  [HttpMethod.Post, '/api/posts/post-1/comments', { content: 'Комментарий' }],
  [HttpMethod.Get, '/api/comments/comment-1/replies'],
  [HttpMethod.Post, '/api/comments/comment-1/replies', { content: 'Ответ' }],
  [HttpMethod.Patch, '/api/comments/own-comment', { content: 'Изменён' }],
  [HttpMethod.Post, '/api/comments/comment-1/like'],
  [HttpMethod.Delete, '/api/comments/comment-1/like'],
  [HttpMethod.Delete, '/api/comments/own-comment'],
  [HttpMethod.Post, '/api/comments/own-comment/restore'],
  [HttpMethod.Get, '/api/hashtags/trending'],
  [HttpMethod.Get, '/api/hashtags/итд/posts'],
  [HttpMethod.Get, '/api/search?q=bob'],
  [HttpMethod.Get, '/api/notifications/'],
  [HttpMethod.Get, '/api/notifications/count'],
  [HttpMethod.Get, '/api/notifications/settings'],
  [HttpMethod.Put, '/api/notifications/settings', { sound: false }],
  [HttpMethod.Post, '/api/notifications/notification-1/read'],
  [HttpMethod.Post, '/api/notifications/read-batch', { ids: ['notification-1'] }],
  [HttpMethod.Post, '/api/notifications/read-all'],
  [HttpMethod.Post, '/api/files/upload', form],
  [HttpMethod.Delete, '/api/files/mock-file-1'],
  [HttpMethod.Post, `${UPLOAD}/init`, { mime: 'image/png', size: 1, totalParts: 1 }],
  [
    HttpMethod.Put,
    `${UPLOAD}/upload-1/part/0`,
    new Blob(['x'], { type: 'application/octet-stream' }),
  ],
  [HttpMethod.Post, `${UPLOAD}/upload-1/finalize`, { filename: 'photo.png' }],
  [HttpMethod.Get, CHATS],
  [HttpMethod.Get, `${CHATS}/unread`],
  [HttpMethod.Get, `${MESSENGER}/updates?since=0&limit=2`],
  [HttpMethod.Get, `${MESSENGER}/presence/${BOB}`],
  [HttpMethod.Post, `${MESSENGER}/presence`, { user_ids: [BOB, CAROL] }],
  [HttpMethod.Post, `${CHAT}/action`, { type: 'typing' }],
  [HttpMethod.Get, CHAT],
  [HttpMethod.Post, `${CHATS}/dm`, { target_user_id: BOB }],
  [HttpMethod.Post, `${MESSENGER}/users/${BOB}/messages`, { text: 'Привет' }],
  [HttpMethod.Post, MESSAGES, { text: 'Сообщение', attachments: ['mock-file-2'] }],
  [HttpMethod.Post, `${CHAT}/file-links`, { file_ids: ['mock-file-2'] }],
  [HttpMethod.Get, `${CHAT}/media?category=0`],
  [HttpMethod.Post, `${MESSAGES}/second/heard`],
  [HttpMethod.Post, `${CHAT}/heard`, { message_ids: ['second'] }],
  [HttpMethod.Get, MESSAGES],
  [HttpMethod.Get, `${MESSAGES}/around/first`],
  [HttpMethod.Patch, `${MESSAGES}/first`, { text: 'Правка' }],
  [HttpMethod.Post, `${MESSAGES}/forward`, { source_chat_id: 'source', message_ids: ['original'] }],
  [HttpMethod.Get, `${MESSENGER}/reactions/available`],
  [HttpMethod.Get, `${MESSAGES}/first/reactions`],
  [
    HttpMethod.Put,
    `${MESSAGES}/first/reactions`,
    { reactions: [], expected_version: '0', operation_id: 'op' },
  ],
  [HttpMethod.Patch, `${CHAT}/pin`, { is_pinned: true }],
  [HttpMethod.Patch, `${CHAT}/mute`, { is_muted: true }],
  [HttpMethod.Patch, `${CHAT}/unread`, { unread: true }],
  [HttpMethod.Post, `${CHAT}/accept`],
  [HttpMethod.Post, `${CHAT}/read`, { last_read_message: 'first' }],
  [HttpMethod.Post, `${MESSAGES}/delete-for-me`, { message_ids: ['second'] }],
  [HttpMethod.Post, `${MESSAGES}/delete-for-all`, { message_ids: ['first'] }],
  [HttpMethod.Post, `${CHAT}/clear-history`],
  [HttpMethod.Post, `${CHAT}/clear-history-all`],
  [HttpMethod.Post, `${CHAT}/delete`, { for_everyone: true }],
  [HttpMethod.Get, '/api/v1/shop/products'],
  [HttpMethod.Get, '/api/v1/shop/products/hoodie'],
  [HttpMethod.Get, '/api/v1/shop/delivery/countries'],
  [HttpMethod.Get, '/api/v1/shop/delivery/cities?q=Москва'],
  [HttpMethod.Get, '/api/v1/shop/delivery/points?cityCode=44'],
  [HttpMethod.Post, '/api/v1/shop/delivery/calculate', {}],
  [HttpMethod.Post, '/api/v1/shop/orders', ORDER],
  [HttpMethod.Get, '/api/v1/shop/orders/my'],
  [HttpMethod.Post, '/api/v1/shop/orders/lookup/request', { email: 'buyer@example.test' }],
  [HttpMethod.Post, '/api/v1/shop/orders/lookup/verify', { email: 'a@b.test', code: '123456' }],
  [HttpMethod.Get, '/api/v1/shop/orders/SHOP-000001'],
  [HttpMethod.Post, '/api/v1/shop/orders/SHOP-000001/pay'],
  [HttpMethod.Post, '/api/v1/shop/consents', {}],
  [HttpMethod.Delete, '/api/users/me'],
  [HttpMethod.Post, '/api/users/me/restore'],
];

function makeContractServer() {
  const server = createMockServer({
    seed: {
      users: [
        {
          id: ALICE,
          username: 'alice',
          pins: [
            {
              slug: 'test',
              name: 'Значок',
              description: 'Тест',
              url: 'https://mock.itd.test/pins/test',
            },
          ],
        },
        { id: BOB, username: 'bob' },
        { id: CAROL, username: 'carol' },
      ],
      chats: [
        {
          id: 'dialog',
          participants: [{ userId: ALICE, isRequest: true }, { userId: BOB }],
          messages: [
            { id: 'first', senderId: ALICE, text: 'Первое' },
            {
              id: 'second',
              senderId: BOB,
              text: 'Второе',
              attachments: [
                { fileId: 'voice', url: '/voice', mime: 'audio/webm', waveform: 'AA==' },
              ],
            },
          ],
        },
        {
          id: 'source',
          participants: [{ userId: ALICE }, { userId: CAROL }],
          messages: [{ id: 'original', senderId: CAROL, text: 'Для пересылки' }],
        },
      ],
      shopProducts: [
        {
          id: 'hoodie',
          title: 'Худи',
          category: 'apparel',
          price: 4000,
          images: [],
          sizes: ['M'],
          colors: [],
          description: '',
          specs: [],
          status: 'available',
          stockLeft: 10,
          saleEndsAt: null,
          preorderShipsAt: null,
        },
      ],
      posts: [
        {
          id: 'post-1',
          authorId: BOB,
          poll: { question: 'Да?', options: [{ text: 'Да' }, { text: 'Нет' }] },
        },
        { id: 'own-post', authorId: ALICE },
      ],
      comments: [
        { id: 'comment-1', postId: 'post-1', authorId: BOB },
        { id: 'own-comment', postId: 'post-1', authorId: ALICE },
      ],
      notifications: [{ id: 'notification-1', userId: ALICE, actorIds: [BOB] }],
    },
  });
  const options = server.clientOptions({ as: 'alice' });
  const send = (method: string, path: string, body?: unknown) => {
    const raw = body instanceof FormData || body instanceof Blob;
    return server.fetch(`${options.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${String(options.auth)}`,
        ...(!raw && { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
    });
  };
  return { server, send };
}

describe('createMockServer: контракт маршрутов', () => {
  it('возвращает 2xx для каждого встроенного маршрута с корректными данными', async () => {
    const { server, send } = makeContractServer();

    for (const [method, path, body] of SUPPORTED) {
      const response = await send(method, path, body);
      expect.soft(response.ok, `${method} ${path} → ${response.status}`).toBe(true);
    }
    expect(server.unsupportedRequests).toEqual([]);
  });

  it('регистрирует обращение к неизвестному маршруту', async () => {
    const { server, send } = makeContractServer();
    const path = '/api/unknown';
    const response = await send(HttpMethod.Get, path);

    expect(response.status).toBe(501);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'MOCK_ROUTE_NOT_IMPLEMENTED' },
    });
    expect(() => server.assertNoUnsupportedRequests()).toThrow(path);
  });
});
