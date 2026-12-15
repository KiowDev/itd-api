import { ItdClient, ItdValidationError, SpanType } from 'itd-api';
import { expect, it } from 'vitest';
import { createMockServer, createTestClock } from '../../src/index.js';
import { ALICE, BOB } from './test-server.utils.js';

/** В каждом списке больше записей, чем помещается на максимальную страницу. */
async function checkLimit(
  list: (params: { limit?: number }) => Promise<{ items: unknown[] }>,
  defaultSize: number,
  maximum: number,
) {
  expect((await list({})).items).toHaveLength(defaultSize);
  expect((await list({ limit: maximum })).items).toHaveLength(maximum);
  const overflow = list({ limit: maximum + 1 });
  await expect(overflow).rejects.toBeInstanceOf(ItdValidationError);
  await expect(overflow).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
}

it('соблюдает размеры страниц постов и трендовых хэштегов', async () => {
  const posts = Array.from({ length: 51 }, (_, i) => ({
    id: `post-${i}`,
    authorId: ALICE,
    likedBy: [ALICE],
    content: `#all #tag${i}`,
    spans: [
      { type: SpanType.Hashtag, offset: 0, length: 4, tag: 'all' },
      { type: SpanType.Hashtag, offset: 5, length: `#tag${i}`.length, tag: `tag${i}` },
    ],
  }));
  const server = createMockServer({ seed: { users: [{ id: ALICE }], posts } });
  await using client = new ItdClient(server.clientOptions({ as: ALICE }));
  await checkLimit((p) => client.posts.list(p), 20, 50);
  await checkLimit((p) => client.posts.byUser(ALICE, p), 20, 50);
  await checkLimit((p) => client.posts.likedByUser(ALICE, p), 20, 50);
  await checkLimit((p) => client.hashtags.posts('all', p), 20, 50);
  await checkLimit(async (p) => ({ items: await client.hashtags.trending(p) }), 10, 50);
  const items = await client.hashtags.iteratePosts('all').collect();
  expect(items.map((item) => item.id).sort()).toEqual(posts.map((post) => post.id).sort());
});

it('различает лимиты комментариев и ответов', async () => {
  const parent = { postId: 'post', authorId: ALICE };
  const comments = Array.from({ length: 501 }, (_, i) => ({ ...parent, id: `c${i}` }));
  const replies = Array.from({ length: 101 }, (_, i) => ({
    ...parent,
    id: `r${i}`,
    parentCommentId: 'c0',
  }));
  const server = createMockServer({
    seed: {
      users: [{ id: ALICE }],
      posts: [{ id: 'post', authorId: ALICE }],
      comments: [...comments, ...replies],
    },
  });
  await using client = new ItdClient(server.clientOptions({ as: ALICE }));
  await checkLimit((p) => client.posts.comments('post', p), 10, 500);
  await checkLimit((p) => client.comments.replies('c0', p), 10, 100);
  const items = await client.comments.iterateReplies('c0', { limit: 100 }).collect();
  expect(items.map((item) => item.id).sort()).toEqual(replies.map((reply) => reply.id).sort());
});

it('листает свои списки, а для чужих подписок и подписчиков отдаёт только первую страницу', async () => {
  const ids = Array.from({ length: 101 }, (_, i) => `user-${i}`);
  const server = createMockServer({
    clock: createTestClock(),
    seed: {
      users: [
        { id: ALICE, following: ids },
        { id: BOB, blocked: ids },
        { id: 'viewer' },
        ...ids.map((id) => ({ id, following: [ALICE] })),
      ],
    },
  });
  await using alice = new ItdClient(server.clientOptions({ as: ALICE }));
  await using bob = new ItdClient(server.clientOptions({ as: BOB }));
  await using viewer = new ItdClient(server.clientOptions({ as: 'viewer' }));
  await checkLimit((p) => alice.users.followers(ALICE, p), 20, 100);
  await checkLimit((p) => alice.users.following(ALICE, p), 20, 100);
  await checkLimit((p) => bob.users.blocked(p), 20, 100);
  const blocked = await bob.users.iterateBlocked({ limit: 100 }).collect();
  expect(blocked.map((entry) => entry.id)).toEqual(ids);
  expect(blocked[0]?.blockedAt).toBe('1970-01-01T00:00:00.000Z');

  for (const list of ['followers', 'following'] as const) {
    const first = await viewer.users[list](ALICE);
    expect(first.items.map((user) => user.id)).toEqual(ids.slice(0, 20));
    const page = await viewer.users[list](ALICE, { page: 2, limit: 100 });
    expect(page).toMatchObject({ page: 1, limit: 20, hasMore: false, items: first.items });
    expect((await viewer.users[list](ALICE, { page: 2, limit: 3 })).items).toEqual(
      first.items.slice(0, 3),
    );
  }
  const visible = await viewer.users.iterateFollowers(ALICE, { limit: 100 }).collect();
  expect(visible.map((user) => user.id)).toEqual(ids.slice(0, 20));
});

it('считает nextOffset по фактическому числу уведомлений, включая страницы больше 100', async () => {
  const notifications = Array.from({ length: 108 }, (_, i) => ({ id: `n${i}`, userId: ALICE }));
  const server = createMockServer({ seed: { users: [{ id: ALICE }], notifications } });
  await using client = new ItdClient(server.clientOptions({ as: ALICE }));
  const first = await client.notifications.list();
  expect(first).toMatchObject({ nextOffset: 20, hasMore: true });
  expect(first.items).toHaveLength(20);
  const all = await client.notifications.list({ limit: 1001 });
  expect(all).toMatchObject({ nextOffset: 108, hasMore: false });
  expect(all.items.map((item) => item.id)).toEqual(notifications.map((item) => item.id));
  const tail = await client.notifications.list({ offset: 100, limit: 1001 });
  expect(tail).toMatchObject({ nextOffset: 108, hasMore: false, items: all.items.slice(100) });
});
