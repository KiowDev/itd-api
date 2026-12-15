import { ItdClient, poll } from 'itd-api';
import { expect, it, onTestFinished } from 'vitest';
import { createMockServer, createTestClock, MockServerSeedError } from '../../../src/index.js';
import { ALICE, BOB } from '../test-server.utils.js';

function setup() {
  const clock = createTestClock();
  const server = createMockServer({
    clock,
    seed: {
      users: [{ id: ALICE, pinnedPostId: 'seed' }, { id: BOB }],
      posts: [
        {
          id: 'seed',
          authorId: ALICE,
          poll: { question: 'Выбор', options: [{ text: 'А' }, { text: 'Б' }] },
        },
      ],
    },
  });
  const alice = new ItdClient(server.clientOptions({ as: ALICE }));
  const bob = new ItdClient(server.clientOptions({ as: BOB }));
  onTestFinished(async () => {
    await Promise.all([alice.close(), bob.close()]);
    server.assertNoUnsupportedRequests();
  });
  return { alice, bob, server, clock };
}

it('закрепляет запись только на стене владельца и снимает закрепление при удалении', async () => {
  const { alice, bob, clock } = setup();
  await clock.advanceBy(1000);
  const recent = await alice.posts.create({ content: 'Новое' });
  expect((await bob.posts.list()).items.map((p) => p.id)).toEqual([recent.id, 'seed']);
  expect((await bob.posts.iterateByUser(ALICE, { limit: 1 }).collect()).map((p) => p.id)).toEqual([
    'seed',
    recent.id,
  ]);
  await expect(bob.posts.pin(recent.id)).rejects.toMatchObject({ status: 403 });
  expect(await alice.posts.pin(recent.id)).toEqual({ success: true, pinnedPostId: recent.id });
  expect(await alice.posts.unpin('seed')).toEqual({ success: true, pinnedPostId: recent.id });
  expect(await bob.users.get(ALICE)).toMatchObject({ pinnedPostId: recent.id });
  await alice.posts.remove(recent.id);
  expect(await bob.users.get(ALICE)).toMatchObject({ pinnedPostId: null });
  await expect(alice.posts.pin(recent.id)).rejects.toMatchObject({ status: 404 });
  expect(await alice.posts.unpin('seed')).toEqual({ success: true, pinnedPostId: null });
});

it('разделяет выбор участников и заменяет его без повторного подсчёта голосов', async () => {
  const { alice, bob, server } = setup();
  const post = await alice.posts.create({
    poll: poll('Вопрос').options('Первый', 'Второй', 'Третий').multipleChoice(),
  });
  const options = post.poll?.options ?? [];
  const [a, b, c] = options.map((option) => option.id);
  if (!a || !b || !c) throw new Error('Варианты не получены');
  expect(post.poll).toMatchObject({
    postId: post.id,
    multipleChoice: true,
    totalVotes: 0,
    hasVoted: false,
    votedOptionIds: [],
  });
  expect((await bob.posts.vote(post.id, [a, b])).totalVotes).toBe(1);
  await bob.posts.vote(post.id, [a, b]);
  await alice.posts.vote(post.id, [b]);
  const before = server.snapshot();
  expect(before.posts[1]?.poll?.votes).toEqual({ [BOB]: [a, b], [ALICE]: [b] });
  const result = await bob.posts.vote(post.id, [c]);
  expect(result).toMatchObject({ totalVotes: 2, hasVoted: true, votedOptionIds: [c] });
  expect(result.options.map((o) => o.votesCount)).toEqual([0, 1, 1]);
  expect((await alice.posts.get(post.id)).poll?.votedOptionIds).toEqual([b]);
  expect((await bob.posts.byUser(ALICE)).items.find((p) => p.id === post.id)?.poll).toEqual(result);
  expect(before.posts[1]?.poll?.votes[BOB]).toEqual([a, b]);
  expect(result).not.toHaveProperty('votes');
});

it('отклоняет чужие варианты и недопустимые голоса без частичной записи', async () => {
  const { alice, bob, server } = setup();
  const post = await alice.posts.get('seed');
  const ids = post.poll?.options.map((option) => option.id) ?? [];
  const id = ids[0];
  if (!id) throw new Error('Вариант не получен');
  await bob.posts.vote('seed', [id]);
  const before = server.snapshot();
  for (const invalid of [ids, [id, id], ['missing'], []]) {
    await expect(bob.posts.vote('seed', invalid)).rejects.toMatchObject({ status: 400 });
  }
  expect(() =>
    server.reset({
      users: [{ id: ALICE }],
      posts: [{ authorId: ALICE, poll: { question: '?', options: [] } }],
    }),
  ).toThrow(MockServerSeedError);
  expect(server.snapshot()).toEqual(before);
  server.reset();
  expect((await bob.posts.get('seed')).poll).toEqual(post.poll);
  const plain = await alice.posts.create({ content: 'Текст' });
  await expect(bob.posts.vote(plain.id, [id])).rejects.toMatchObject({ status: 404 });
});

it('согласует пакетную статистику с лентой и учитывает только видимые записи', async () => {
  const { alice, bob } = setup();
  const second = await bob.posts.create({ content: 'Второй' });
  const comment = await bob.posts.comment('seed', 'Комментарий');
  await alice.comments.reply(comment.id, 'Ответ');
  await bob.posts.like('seed');
  await bob.posts.repost('seed');
  await bob.posts.repost('seed');
  const stats = await alice.posts.stats([second.id, 'missing', 'seed', 'seed']);
  expect(stats).toEqual([
    {
      id: second.id,
      likesCount: 0,
      commentsCount: 0,
      repostsCount: 0,
      viewsCount: 0,
      dominantEmoji: null,
    },
    {
      id: 'seed',
      likesCount: 1,
      commentsCount: 2,
      repostsCount: 1,
      viewsCount: 0,
      dominantEmoji: null,
    },
  ]);
  expect(await alice.posts.get('seed')).toMatchObject({
    likesCount: 1,
    commentsCount: 2,
    repostsCount: 1,
  });
  await bob.posts.unrepost('seed');
  await bob.posts.remove(second.id);
  expect(await alice.posts.stats([second.id, 'seed'])).toMatchObject([
    { id: 'seed', repostsCount: 0 },
  ]);
  expect(await alice.posts.stats([])).toEqual([]);
});
