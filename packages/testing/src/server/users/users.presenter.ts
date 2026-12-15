import type {
  Author,
  AuthState,
  AuthUser,
  CommentReplyTo,
  FollowResult,
  MyProfile,
  PublicProfileResult,
  UsernameAvailability,
  UserSummary,
} from 'itd-api';
import { publicProfileFixture } from '../../fixtures/models.fixtures.js';
import type { ChatDelivery } from '../chats/chats.delivery.js';
import type { PostService } from '../posts/posts.service.js';
import type { NumberedSlice } from '../shared/pagination.types.js';
import { numberedPagination } from '../shared/pagination.utils.js';
import { UsernameIssue, UserRole } from './users.constants.js';
import { blocked, canMessage, canReadProfile } from './users.privacy.js';
import type { UserService } from './users.service.js';
import type { UserPage, UserRecord, UserReference } from './users.types.js';
import { clanOf } from './users.utils.js';

/** Профили в форме ответов API. Счётчики вычисляются при каждом вызове. @internal */
export class UserPresenter {
  readonly #users: UserService;
  readonly #posts: PostService;
  readonly #presence: ChatDelivery;

  constructor(users: UserService, posts: PostService, presence: ChatDelivery) {
    this.#users = users;
    this.#posts = posts;
    this.#presence = presence;
  }

  reference(user: UserRecord): UserReference {
    return {
      id: user.profile.id,
      username: user.profile.username,
      displayName: user.profile.displayName,
      avatar: user.profile.avatar,
    };
  }

  /** Автор поста или комментария: краткая запись с признаком верификации. */
  author(user: UserRecord): Author {
    const { pin, verified } = user.profile;
    return { ...this.reference(user), verified, ...(pin && { pin }) };
  }

  /** Адресат ответа на комментарий. */
  replyTo(user: UserRecord): CommentReplyTo {
    return {
      id: user.profile.id,
      username: user.profile.username,
      displayName: user.profile.displayName,
    };
  }

  /** Состояние авторизации для `/api/profile`; без пользователя — неавторизованный ответ. */
  authState(user: UserRecord | undefined): AuthState {
    return {
      authenticated: user !== undefined,
      banned: false,
      user: user ? this.sessionUser(user) : null,
    };
  }

  /** Заявка не считается действующей подпиской. */
  followResult(viewer: UserRecord, target: UserRecord): FollowResult {
    const following = this.#users.isFollowing(viewer, target);
    return {
      following,
      followersCount: this.#users.followersCount(target),
      ...(!following && { status: 'requested' }),
    };
  }

  userPage(slice: NumberedSlice<UserRecord>, viewer: UserRecord): UserPage {
    return {
      users: slice.items.map((user) => this.userSummary(viewer, user)),
      pagination: numberedPagination(slice),
    };
  }

  /** Время блокировки хранится у владельца списка и сохраняется при повторной блокировке. */
  blockedPage(slice: NumberedSlice<UserRecord>, owner: UserRecord) {
    return {
      users: slice.items.map((user) => ({
        ...this.reference(user),
        verified: user.profile.verified,
        blockedAt: owner.blocked.get(user.profile.id),
      })),
      pagination: numberedPagination(slice),
    };
  }

  /** Дата добавления относится к исключению, остальные поля берутся из текущего профиля. */
  allowlistPage(slice: NumberedSlice<UserRecord>, owner: UserRecord) {
    return {
      users: slice.items.map((sender) => ({
        ...this.reference(sender),
        verified: sender.profile.verified,
        hasNuksta: sender.profile.subscription.isActive,
        addedAt: owner.messageAllowlist.get(sender.profile.id),
      })),
      pagination: numberedPagination(slice),
    };
  }

  sessionUser(user: UserRecord): AuthUser {
    return {
      id: user.profile.id,
      username: user.profile.username,
      displayName: user.profile.displayName,
      avatar: user.profile.avatar,
      clanAvatar: clanOf(user),
      bio: user.profile.bio,
      verified: user.profile.verified,
      ...(user.profile.isPhoneVerified !== undefined
        ? { isPhoneVerified: user.profile.isPhoneVerified }
        : {}),
      roles: [UserRole.User],
    };
  }

  myProfile(user: UserRecord): MyProfile {
    return {
      ...user.profile,
      ...this.#counters(user),
      subscription: { ...user.profile.subscription },
    };
  }

  /** При блокировке видимые поля зависят от того, кто её установил. */
  publicProfile(viewer: UserRecord, user: UserRecord): PublicProfileResult {
    if (blocked(viewer, user)) {
      const { id, verified, pin, banner, isPrivate, wallAccess } = user.profile;
      const profile = {
        ...this.reference(user),
        verified,
        pin: pin ?? null,
        canMessage: false,
        online: false,
        lastSeen: null,
      } as const;
      if (viewer.blocked.has(id)) return { ...profile, isBlockedByMe: true };
      return {
        ...profile,
        ...this.#counters(user),
        isBlockedByThem: true,
        banner,
        isPrivate,
        wallAccess,
        isFollowing: false,
        isFollowedBy: false,
        pinnedPostId: null,
      };
    }

    const { subscription, isPhoneVerified, isPrivate, ...profile } = user.profile;
    const online = this.#presence.online(profile.id, viewer);
    return publicProfileFixture({
      ...profile,
      ...this.#counters(user),
      hasNuksta: subscription.isActive,
      pinnedPostId: canReadProfile(user, viewer) ? user.pinnedPostId : null,
      canMessage: canMessage(viewer, user),
      online,
      ...((online || !user.showLastSeen) && { lastSeen: null }),
      isFollowing: this.#users.isFollowing(viewer, user),
      isFollowedBy: this.#users.isFollowing(user, viewer),
    });
  }

  /** Запись списка подписчиков или подписок относительно текущего пользователя. */
  userSummary(viewer: UserRecord, user: UserRecord): UserSummary {
    return {
      ...this.reference(user),
      verified: user.profile.verified,
      isFollowing: this.#users.isFollowing(viewer, user),
    };
  }

  /** Пользователь в результатах поиска. */
  searchUser(user: UserRecord): UserSummary {
    return {
      ...this.author(user),
      hasNuksta: user.profile.subscription.isActive,
      followersCount: this.#users.followersCount(user),
    };
  }

  /** Свободно ли имя. Причину ответ называет только для неверного формата. */
  usernameAvailability(issue: UsernameIssue | undefined): UsernameAvailability {
    if (issue === undefined) return { available: true };
    return issue === UsernameIssue.InvalidFormat
      ? { available: false, reason: UsernameIssue.InvalidFormat }
      : { available: false };
  }

  #counters(user: UserRecord): Pick<MyProfile, 'followersCount' | 'followingCount' | 'postsCount'> {
    return {
      followersCount: this.#users.followersCount(user),
      followingCount: this.#users.followingCount(user),
      postsCount: this.#posts.activeCountBy(user),
    };
  }
}
