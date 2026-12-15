import { AccessType, ChatActionType, ItdClient, MessageAccess } from 'itd-api';
import { expect, it, onTestFinished } from 'vitest';
import { createMockServer, createTestClock, MockServerSeedError } from '../../../src/index.js';
import { ALICE, BOB, CAROL } from '../test-server.utils.js';

const pin = {
  slug: 'test',
  name: 'Значок',
  url: 'https://mock.itd.test/test',
  description: 'Тест',
};

function setup() {
  const clock = createTestClock('2026-08-01T10:00:00Z');
  const server = createMockServer({
    clock,
    seed: {
      users: [
        { id: ALICE, username: 'alice', pins: [{ ...pin, grantedAt: '2026-01-01T00:00:00Z' }] },
        { id: BOB, username: 'bob' },
        { id: CAROL, username: 'carol' },
      ],
    },
  });
  const alice = new ItdClient(server.clientOptions({ as: ALICE }));
  const bob = new ItdClient(server.clientOptions({ as: BOB }));
  const carol = new ItdClient(server.clientOptions({ as: CAROL }));
  onTestFinished(async () => {
    await Promise.all([alice.close(), bob.close(), carol.close()]);
    server.assertNoUnsupportedRequests();
  });
  return { server, clock, alice, bob, carol };
}

it('сохраняет частичные изменения приватности и проверяет все поля до записи', async () => {
  const { alice, bob, server } = setup();
  const original = await alice.users.getPrivacy();
  expect(original).toMatchObject({
    isPrivate: false,
    messageAccess: 'everyone',
    showLastSeen: true,
  });
  await alice.users.updatePrivacy({ wallAccess: AccessType.Nobody, showLastSeen: false });
  await expect(
    alice.users.updatePrivacy({ isPrivate: true, messageAccess: 'unknown' }),
  ).rejects.toMatchObject({ status: 400 });
  expect(await alice.users.getPrivacy()).toEqual({
    ...original,
    wallAccess: 'nobody',
    showLastSeen: false,
  });
  expect(await bob.users.get(ALICE)).toMatchObject({ lastSeen: null, wallAccess: 'nobody' });
  await expect(bob.posts.create({ content: 'Пост', wallRecipientId: ALICE })).rejects.toMatchObject(
    { status: 403 },
  );
  await alice.chats.events.connect();
  expect((await bob.users.get(ALICE)).online).toBe(true);
  server.reset();
  expect(await alice.users.getPrivacy()).toEqual(original);
});

it('различает подписку и заявку, закрывает записи, комментарии и хэштеги от посторонних', async () => {
  const { alice, bob, carol, server } = setup();
  await bob.users.follow('alice');
  const post = await alice.posts.create((p) => p.markup((m) => m.hashtag('закрыто')));
  const comment = await bob.posts.comment(post.id, 'Ответ');
  const repost = await bob.posts.repost(post.id);
  await alice.users.updatePrivacy({ isPrivate: true });
  await alice.notifications.markAllRead();
  for (let i = 0; i < 2; i++) {
    expect(await carol.users.follow(ALICE)).toMatchObject({
      following: false,
      status: 'requested',
      followersCount: 1,
    });
  }
  expect(await alice.notifications.count()).toBe(1);
  expect((await alice.notifications.list()).items[0]?.type).toBe('follow_request');
  expect(server.snapshot().users[0]?.followRequests).toEqual([CAROL]);
  expect(await carol.users.followStatus([ALICE, BOB])).toEqual({ [ALICE]: false, [BOB]: false });
  expect(await bob.users.followStatus([ALICE])).toEqual({ [ALICE]: true });
  expect((await bob.posts.byUser(ALICE)).items).toHaveLength(1);
  expect((await carol.posts.byUser(ALICE)).items).toEqual([]);
  expect((await carol.users.followers(ALICE)).items).toEqual([]);
  expect((await carol.posts.get(repost.id)).originalPost).toBeNull();
  expect((await carol.search.all('закрыто')).hashtags).toEqual([]);
  expect(await carol.posts.stats([post.id])).toEqual([]);
  await bob.comments.reply(comment.id, (reply) => reply.content('Закрытый ответ').replyTo(CAROL));
  expect(await carol.notifications.count()).toBe(0);
  await expect(carol.posts.get(post.id)).rejects.toMatchObject({ status: 404 });
  await expect(carol.posts.comment(post.id, 'x')).rejects.toMatchObject({ status: 404 });
  await expect(carol.comments.like(comment.id)).rejects.toMatchObject({ status: 404 });
  await carol.users.unfollow(ALICE);
  expect(server.snapshot().users[0]?.followRequests).toEqual([]);
});

it('проверяет направление подписки и исключения при открытии и отправке', async () => {
  const { alice, bob, carol, clock } = setup();
  const { chatId } = await bob.chats.createDirect(ALICE);
  await alice.users.updatePrivacy({ messageAccess: MessageAccess.Following });
  await bob.users.follow(ALICE);
  expect((await bob.users.get('alice')).canMessage).toBe(false);
  await expect(bob.chats.sendMessage(chatId, { text: '1' })).rejects.toMatchObject({ status: 403 });
  await alice.users.updatePrivacy({ messageAccess: MessageAccess.Followers });
  expect((await bob.users.get('alice')).canMessage).toBe(true);
  await alice.users.updatePrivacy({ messageAccess: MessageAccess.Mutual });
  await expect(bob.chats.createDirect(ALICE)).rejects.toMatchObject({ status: 403 });
  await alice.users.follow(BOB);
  await bob.chats.sendMessage(chatId, { text: '2' });
  await alice.users.updatePrivacy({ messageAccess: MessageAccess.Nobody });
  await expect(carol.chats.sendMessageToUser(ALICE, { text: '3' })).rejects.toMatchObject({
    status: 403,
  });
  expect((await carol.chats.list()).chats).toEqual([]);
  expect(await alice.users.addToMessageAllowlist(BOB)).toEqual({ inMessageAllowlist: true });
  await clock.advanceBy(5000);
  await alice.users.addToMessageAllowlist(BOB);
  await alice.users.addToMessageAllowlist(CAROL);
  await bob.users.updateMe({ username: 'bob_new' });
  expect(await alice.users.iterateMessageAllowlist({ limit: 1 }).collect()).toMatchObject([
    { id: BOB, username: 'bob_new', addedAt: '2026-08-01T10:00:00.000Z' },
    { id: CAROL },
  ]);
  await bob.chats.sendMessage(chatId, { text: '4' });
  expect(await alice.users.removeFromMessageAllowlist(BOB)).toEqual({ inMessageAllowlist: false });
  await expect(bob.chats.sendAction(chatId, ChatActionType.Typing)).rejects.toMatchObject({
    status: 403,
  });
  await expect(alice.users.addToMessageAllowlist('bob_new')).rejects.toMatchObject({ status: 404 });
});

it('при блокировке сокращает профили и скрывает стену и подписчиков только для этой пары', async () => {
  const { alice, bob, carol } = setup();
  await carol.users.follow(ALICE);
  const post = await alice.posts.create({ content: 'Пост' });
  const before = await bob.users.get(ALICE);
  expect((await bob.posts.byUser(ALICE)).items[0]?.id).toBe(post.id);
  expect((await bob.users.followers(ALICE)).items[0]?.id).toBe(CAROL);

  await expect(alice.users.block(BOB)).resolves.toBeUndefined();
  const byMe = await alice.users.get(BOB);
  const byThem = await bob.users.get(ALICE);
  expect(byMe).toMatchObject({ isBlockedByMe: true, canMessage: false });
  expect(byMe).not.toHaveProperty('followersCount');
  expect(byMe).not.toHaveProperty('isBlockedByThem');
  expect(byThem).toMatchObject({
    isBlockedByThem: true,
    canMessage: false,
    isPrivate: false,
    followersCount: 1,
    postsCount: 1,
  });
  expect(byThem).not.toHaveProperty('isBlockedByMe');
  for (const profile of [byMe, byThem]) {
    expect(profile).toMatchObject({ online: false, lastSeen: null });
    expect(profile).not.toHaveProperty('bio');
    expect(profile).not.toHaveProperty('createdAt');
  }

  const missing = { status: 404, code: 'NOT_FOUND' };
  for (const [client, id] of [
    [alice, BOB],
    [bob, ALICE],
  ] as const) {
    await expect(client.posts.byUser(id)).rejects.toMatchObject(missing);
    await expect(client.users.followers(id)).rejects.toMatchObject(missing);
  }
  expect(await carol.users.get(ALICE)).toMatchObject({ bio: '', isFollowing: true });
  expect((await carol.posts.byUser(ALICE)).items[0]?.id).toBe(post.id);
  expect((await carol.users.followers(ALICE)).items[0]?.id).toBe(CAROL);

  await expect(alice.users.unblock(BOB)).resolves.toBeUndefined();
  expect(await bob.users.get(ALICE)).toEqual(before);
  expect((await bob.posts.byUser(ALICE)).items[0]?.id).toBe(post.id);
  expect((await bob.users.followers(ALICE)).items[0]?.id).toBe(CAROL);
});

it('сохраняет время первой блокировки до её снятия', async () => {
  const { alice, clock, server } = setup();
  const path = '/api/users/bob/block';
  expect(await alice.request({ path, method: 'POST', raw: true })).toEqual({ blocked: true });
  await clock.advanceBy(1234);
  await alice.users.block(BOB);
  const [entry] = (await alice.users.blocked()).items;
  expect(entry).toMatchObject({ id: BOB, blockedAt: '2026-08-01T10:00:00.000Z' });
  expect(entry).not.toHaveProperty('isFollowing');
  expect(server.snapshot().users.find((user) => user.id === ALICE)?.blocked).toEqual([BOB]);
  expect(await alice.request({ path, method: 'DELETE', raw: true })).toEqual({ blocked: false });
  expect((await alice.users.blocked()).items).toEqual([]);
  await alice.users.block(BOB);
  expect((await alice.users.iterateBlocked().collect())[0]?.blockedAt).toBe(
    '2026-08-01T10:00:01.234Z',
  );
});

it('блокировка имеет приоритет над исключением и снимает обе подписки', async () => {
  const { alice, bob, carol } = setup();
  await alice.users.follow(BOB);
  await bob.users.follow(ALICE);
  await alice.users.addToMessageAllowlist(BOB);
  const post = await bob.posts.create({ content: 'Пост' });
  const other = await carol.posts.create({ content: 'Открыт' });
  const comment = await bob.posts.comment(other.id, 'Скрытый');
  await alice.users.block('bob');
  await alice.users.block(BOB);
  await alice.users.block(CAROL);
  expect((await alice.users.iterateBlocked({ limit: 1 }).collect()).map((u) => u.id)).toEqual([
    BOB,
    CAROL,
  ]);
  expect((await alice.users.get(BOB)).canMessage).toBe(false);
  expect((await bob.users.get(ALICE)).canMessage).toBe(false);
  expect(await alice.users.followStatus([BOB])).toEqual({ [BOB]: false });
  expect(await bob.users.followStatus([ALICE])).toEqual({ [ALICE]: false });
  await expect(bob.users.follow(ALICE)).rejects.toMatchObject({ status: 403 });
  await expect(bob.chats.createDirect(ALICE)).rejects.toMatchObject({ status: 403 });
  await expect(alice.posts.like(post.id)).rejects.toMatchObject({ status: 404 });
  expect((await alice.search.all('bob')).users).toEqual([]);
  await alice.users.unblock('carol');
  expect((await alice.posts.comments(other.id)).items).toEqual([]);
  await expect(alice.comments.reply(comment.id, 'Ответ')).rejects.toMatchObject({ status: 404 });
  await alice.users.unblock(BOB);
  expect((await alice.users.blocked()).items).toEqual([]);
  expect(await alice.users.get(BOB)).toMatchObject({ isFollowing: false });
  expect((await alice.posts.comments(other.id)).items).toHaveLength(1);
  await expect(alice.users.block(ALICE)).rejects.toMatchObject({ status: 400 });
});

it('после блокировки не передаёт изменения и отметку о прочтении собеседнику', async () => {
  const { alice, bob } = setup();
  const { chatId } = await bob.chats.createDirect(ALICE);
  const { messageId } = await bob.chats.sendMessage(chatId, { text: 'Привет' });
  const { eventSeq } = await bob.chats.list();
  if (eventSeq == null) throw new Error('Нет позиции журнала');
  const { reactionVersion } = await alice.chats.reactions(chatId, messageId);
  await alice.users.block(BOB);
  await expect(bob.chats.editMessage(chatId, messageId, { text: 'Правка' })).rejects.toMatchObject({
    status: 403,
  });
  await expect(
    alice.chats.setReactions(chatId, messageId, {
      reactions: [{ type: 'emoji', emoji: '👍' }],
      expectedVersion: reactionVersion,
      operationId: 'op',
    }),
  ).rejects.toMatchObject({ status: 403 });
  await alice.chats.markRead(chatId, messageId);
  expect((await bob.chats.updates(eventSeq)).events).toEqual([]);
  expect((await alice.chats.get(chatId)).myReadMessageId).toBe(messageId);
  expect((await bob.chats.get(chatId)).otherReadMessageId).toBeNull();
  expect((await bob.chats.messages(chatId)).readCursors).not.toHaveProperty(ALICE);
  expect((await bob.chats.list()).chats[0]?.otherReadMessageId).toBeNull();
});

it('выбирает выданный значок и не раскрывает дату награды и личные настройки', async () => {
  const { alice, bob } = setup();
  const post = await alice.posts.create({ content: 'Тест' });
  await alice.users.setPin('test');
  expect(await alice.users.pins()).toMatchObject({
    activePin: 'test',
    pins: [{ ...pin, grantedAt: expect.any(String) }],
  });
  await expect(alice.users.setPin('missing')).rejects.toMatchObject({ status: 404 });
  expect((await alice.users.me()).pin).toEqual(pin);
  const profile = await bob.users.get(ALICE);
  expect(profile.pin).toEqual(pin);
  for (const key of ['subscription', 'notificationSettings', 'pins', 'blocked', 'messageAllowlist'])
    expect(profile).not.toHaveProperty(key);
  expect((await bob.posts.get(post.id)).author.pin).toEqual(pin);
  await alice.users.removePin();
  expect((await alice.users.pins()).activePin).toBeNull();
  expect((await bob.users.get(ALICE)).pin).toBeNull();
});

it('восстанавливает из seed настройки, значок и подтверждённые подписки', async () => {
  const { server, alice, bob, carol } = setup();
  server.reset({
    users: [
      {
        id: ALICE,
        isPrivate: true,
        pins: [pin],
        activePin: pin.slug,
        messageAccess: MessageAccess.Nobody,
        messageAllowlist: [BOB],
        notificationSettings: { follows: false },
      },
      { id: BOB, following: [ALICE] },
      { id: CAROL },
    ],
    posts: [{ id: 'private', authorId: ALICE }],
  });
  expect(await bob.users.get(ALICE)).toMatchObject({ canMessage: true, pin, isFollowing: true });
  expect((await bob.posts.get('private')).author.pin).toEqual(pin);
  expect((await carol.users.get(ALICE)).canMessage).toBe(false);
  await carol.users.follow(ALICE);
  expect(await alice.notifications.count()).toBe(0);
  await alice.users.updatePrivacy({ isPrivate: false });
  expect(server.snapshot().users[0]?.followRequests).toEqual([]);
  expect(await carol.users.followStatus([ALICE])).toEqual({ [ALICE]: false });
  expect((await carol.users.follow(ALICE)).following).toBe(true);
});

it('проверяет новые связи seed до сброса сервера', () => {
  const { server } = setup();
  const before = server.snapshot();
  for (const user of [
    { blocked: ['missing'] },
    { messageAllowlist: [ALICE] },
    { activePin: 'missing' },
    { messageAccess: 'unknown' },
    { pinnedPostId: 'missing' },
  ]) {
    expect(() => server.reset({ users: [{ id: ALICE, ...user }] })).toThrow(MockServerSeedError);
  }
  expect(server.snapshot()).toEqual(before);
});
