import { expect, expectTypeOf, it } from 'vitest';
import {
  type BlockedByMeProfile,
  type BlockedByThemProfile,
  type BlockedUser,
  type IsoDate,
  ItdClient,
  type MyProfile,
  type PublicProfile,
} from '../../src/index.js';
import { createMockFetch, json } from '../helpers/mock-fetch.js';

it('различает полный профиль и оба направления блокировки', async () => {
  const mock = createMockFetch([
    json({ bio: ' Описание ', followersCount: 5 }),
    json({ isBlockedByMe: true, canMessage: false }),
    json({ isBlockedByThem: true, canMessage: false, followersCount: 3 }),
    json({ bio: 'Мой профиль' }),
  ]);
  await using itd = new ItdClient({ auth: 'token', fetch: mock.fetch });

  const read = async () => {
    const profile = await itd.users.get('other');
    expectTypeOf(profile.bio).toEqualTypeOf<string | undefined>();
    expectTypeOf(profile.createdAt).toEqualTypeOf<IsoDate | undefined>();
    expectTypeOf(profile.followersCount).toEqualTypeOf<number | undefined>();
    expectTypeOf(profile.banner).toEqualTypeOf<string | null | undefined>();
    expectTypeOf(profile.id).toEqualTypeOf<string>();

    if (profile.bio !== undefined) expectTypeOf(profile).toEqualTypeOf<PublicProfile>();
    if (profile.isBlockedByMe) {
      expectTypeOf(profile).toEqualTypeOf<BlockedByMeProfile>();
      expectTypeOf(profile.canMessage).toEqualTypeOf<false>();
      expectTypeOf(profile.followersCount).toEqualTypeOf<undefined>();
    } else if (profile.isBlockedByThem) {
      expectTypeOf(profile).toEqualTypeOf<BlockedByThemProfile>();
      expectTypeOf(profile.followersCount).toEqualTypeOf<number>();
    } else {
      expectTypeOf(profile).toEqualTypeOf<PublicProfile>();
      expectTypeOf(profile.createdAt).toEqualTypeOf<IsoDate>();
      expectTypeOf(profile.bio).toEqualTypeOf<string>();
    }

    return { bio: profile.bio?.trim(), followers: profile.followersCount ?? 0 };
  };

  expect(await read()).toEqual({ bio: 'Описание', followers: 5 });
  expect(await read()).toEqual({ bio: undefined, followers: 0 });
  expect(await read()).toEqual({ bio: undefined, followers: 3 });
  const me = await itd.users.me();
  expectTypeOf(me).toEqualTypeOf<MyProfile>();
  expectTypeOf(me.bio).toEqualTypeOf<string>();
  expect(me.bio).toBe('Мой профиль');
});

it('сохраняет blockedAt на странице и при переборе заблокированных', async () => {
  const user = {
    id: 'u1',
    username: 'alice',
    displayName: 'Алиса',
    avatar: '🦎',
    verified: false,
    blockedAt: '2026-01-01T12:00:00.123Z',
  } satisfies BlockedUser;
  const mock = createMockFetch(() => json({ users: [user], pagination: { hasMore: false } }));
  await using itd = new ItdClient({ auth: 'token', fetch: mock.fetch });
  const page = await itd.users.blocked();
  const users = await itd.users.iterateBlocked().collect();

  expectTypeOf(page.items).toEqualTypeOf<BlockedUser[]>();
  expectTypeOf(users).toEqualTypeOf<BlockedUser[]>();
  expect(page.items[0]?.blockedAt).toBe(user.blockedAt);
  expect(users).toEqual([user]);
});
