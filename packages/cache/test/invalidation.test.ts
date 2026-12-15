import { createMockServer } from '@itd-api/testing';
import { ItdClient, MessageAccess } from 'itd-api';
import { expect, it, onTestFinished } from 'vitest';
import { type CacheOperationId, cache } from '../src/index.js';

function setup(...operations: CacheOperationId[]) {
  const server = createMockServer({
    seed: {
      users: [{ id: 'alice' }, { id: 'bob' }],
      posts: [{ id: 'post', authorId: 'alice', content: 'Пост' }],
    },
  });
  const cached = cache({ ttl: 60_000, operations });
  const alice = new ItdClient(server.clientOptions({ as: 'alice' })).use(cached);
  const bob = new ItdClient(server.clientOptions({ as: 'bob' })).use(cached);
  onTestFinished(async () => {
    await Promise.all([alice.close(), bob.close()]);
    server.assertNoUnsupportedRequests();
  });
  return { alice, bob, cached };
}

it('обновляет число комментариев на стене и в понравившихся постах', async () => {
  const { alice, bob } = setup('posts.byUser', 'posts.likedByUser');
  await bob.posts.like('post');
  const counts = async () => [
    (await alice.posts.byUser('alice')).items[0]?.commentsCount,
    (await bob.posts.likedByUser('bob')).items[0]?.commentsCount,
  ];
  expect(await counts()).toEqual([0, 0]);
  const comment = await bob.posts.comment('post', 'Комментарий');
  expect(await counts()).toEqual([1, 1]);
  await bob.comments.remove(comment.id);
  expect(await counts()).toEqual([0, 0]);
});

it('после закрытия профиля учитывает подписку и последующую отписку', async () => {
  const { alice, bob } = setup('posts.get', 'posts.byUser', 'posts.stats');
  expect((await bob.posts.byUser('alice')).items).toHaveLength(1);
  expect(await bob.posts.stats(['post'])).toHaveLength(1);
  await alice.users.updatePrivacy({ isPrivate: true });
  expect((await bob.posts.byUser('alice')).items).toEqual([]);
  expect(await bob.posts.stats(['post'])).toEqual([]);

  await alice.users.updatePrivacy({ isPrivate: false });
  await bob.users.follow('alice');
  await alice.users.updatePrivacy({ isPrivate: true });
  expect((await bob.posts.get('post')).id).toBe('post');
  await bob.users.unfollow('alice');
  await expect(bob.posts.get('post')).rejects.toMatchObject({ status: 404 });
});

it('учитывает блокировку и её снятие в общем кэше', async () => {
  const { alice, bob } = setup('posts.get', 'posts.byUser');
  expect((await bob.posts.get('post')).id).toBe('post');
  expect((await bob.posts.byUser('alice')).items).toHaveLength(1);
  await alice.users.block('bob');
  await expect(bob.posts.get('post')).rejects.toMatchObject({ status: 404 });
  await expect(bob.posts.byUser('alice')).rejects.toMatchObject({ status: 404 });
  await alice.users.unblock('bob');
  expect((await bob.posts.byUser('alice')).items).toHaveLength(1);
});

it('обновляет canMessage у отправителя и исключения только у владельца списка', async () => {
  const { alice, bob, cached } = setup('users.get', 'users.messageAllowlist');
  await alice.users.updatePrivacy({ messageAccess: MessageAccess.Nobody });
  const canMessage = async () => (await bob.users.get('alice')).canMessage;
  expect(await canMessage()).toBe(false);
  await alice.users.messageAllowlist();
  await bob.users.messageAllowlist();
  await alice.users.addToMessageAllowlist('bob');
  expect(cached.size).toBe(1);
  expect(await canMessage()).toBe(true);
  expect((await alice.users.messageAllowlist()).items).toMatchObject([{ id: 'bob' }]);
  await bob.users.updateMe({ username: 'bob_new' });
  expect((await alice.users.messageAllowlist()).items[0]?.username).toBe('bob_new');
  expect(await canMessage()).toBe(true);
  await alice.users.removeFromMessageAllowlist('bob');
  expect(await canMessage()).toBe(false);
});
