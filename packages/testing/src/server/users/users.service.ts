import { type Clan, ItdErrorCode, NotificationType } from 'itd-api';
import type { NotificationService } from '../notifications/notifications.service.js';
import type { AccessRelation } from '../shared/access.types.js';
import { MockErrorCode } from '../shared/domain.constants.js';
import { MockDomainError } from '../shared/domain.errors.js';
import type { MockStore } from '../store/mock.store.js';
import { UsernameIssue } from './users.constants.js';
import { blocked } from './users.privacy.js';
import type { ProfilePatch, UserRecord } from './users.types.js';
import { clanOf, isImageAvatar, isUsernameFormatValid, usernameKey } from './users.utils.js';

/** Пользователи, их профили и граф подписок. @internal */
export class UserService {
  readonly #store: MockStore;
  readonly #notifications: NotificationService;

  constructor(store: MockStore, notifications: NotificationService) {
    this.#store = store;
    this.#notifications = notifications;
  }

  get(userId: string): UserRecord | undefined {
    return this.#store.users.get(userId);
  }

  /** Ищет по `id`, затем по текущему username. */
  find(reference: string): UserRecord | undefined {
    return (
      this.#store.users.get(reference) ??
      [...this.#store.users.values()].find((user) => user.profile.username === reference)
    );
  }

  /**
   * Активный пользователь по ID или имени. Для маршрутов, скрывающих ресурс
   * при блокировке в любую сторону, передаётся запрашивающий пользователь.
   */
  require(reference: string, viewer?: UserRecord): UserRecord {
    const user = this.find(reference);
    if (!user || user.deactivated || (viewer && blocked(user, viewer))) {
      throw MockDomainError.notFound('User not found');
    }
    return user;
  }

  /** Существует ли пользователь и не деактивирован ли он. */
  isActive(userId: string): boolean {
    const user = this.#store.users.get(userId);
    return user !== undefined && !user.deactivated;
  }

  /**
   * Проверяет, можно ли занять имя. Имя `owner` и его `id` не считаются занятыми — так
   * пользователь может оставить своё имя или сменить в нём регистр.
   */
  validateUsername(username: string, owner?: UserRecord): UsernameIssue | undefined {
    if (!isUsernameFormatValid(username)) return UsernameIssue.InvalidFormat;
    const key = usernameKey(username);
    for (const user of this.#store.users.values()) {
      if (user === owner) continue;
      if (usernameKey(user.profile.username) === key || usernameKey(user.profile.id) === key) {
        return UsernameIssue.Taken;
      }
    }
    return undefined;
  }

  /** Применяет изменения целиком или не применяет ни одного, если новое имя занять нельзя. */
  updateProfile(user: UserRecord, patch: ProfilePatch): void {
    if (patch.username !== undefined) this.#assertUsername(user, patch.username);
    Object.assign(user.profile, patch);
    if (patch.avatar !== undefined && !isImageAvatar(patch.avatar)) {
      user.profile.clanAvatar = patch.avatar;
    }
  }

  deactivate(user: UserRecord): void {
    user.deactivated = true;
  }

  restore(user: UserRecord): void {
    user.deactivated = false;
  }

  /** Блокировка отменяет подписки и заявки в обе стороны. Снятие их не восстанавливает. */
  block(owner: UserRecord, target: UserRecord): void {
    if (owner === target) throw MockDomainError.validation('Нельзя заблокировать себя');
    if (owner.blocked.has(target.profile.id)) return;
    owner.blocked.set(target.profile.id, this.#store.now());
    this.unfollow(owner, target);
    this.unfollow(target, owner);
  }

  /** Снимает только блокировку со стороны владельца. */
  unblock(owner: UserRecord, target: UserRecord): void {
    owner.blocked.delete(target.profile.id);
  }

  /** Возвращает активных пользователей в порядке переданных идентификаторов. */
  byIds(ids: Iterable<string>): UserRecord[] {
    const result: UserRecord[] = [];
    for (const id of ids) {
      const user = this.get(id);
      if (user && !user.deactivated) result.push(user);
    }
    return result;
  }

  /** Исключение привязано к ID отправителя. Повторное добавление сохраняет дату. */
  setAllowed(owner: UserRecord, id: string, allowed: boolean): void {
    if (owner.profile.id === id)
      throw MockDomainError.validation('Нельзя добавить себя в исключения');
    if (!this.isActive(id)) throw MockDomainError.notFound('Пользователь не найден');
    if (!allowed) owner.messageAllowlist.delete(id);
    else if (!owner.messageAllowlist.has(id)) owner.messageAllowlist.set(id, this.#store.now());
  }

  /** Подписка на закрытый профиль создаёт заявку без изменения счётчиков. */
  follow(follower: UserRecord, target: UserRecord): void {
    if (follower === target) {
      throw MockDomainError.badRequest(
        MockErrorCode.CannotFollowSelf,
        'Нельзя подписаться на себя',
      );
    }
    if (blocked(follower, target)) throw MockDomainError.forbidden('Подписка недоступна');
    if (follower.following.has(target.profile.id)) return;
    if (target.profile.isPrivate) {
      if (target.followRequests.has(follower.profile.id)) return;
      target.followRequests.add(follower.profile.id);
    } else {
      follower.following.add(target.profile.id);
    }
    this.#notifications.notify({
      recipientId: target.profile.id,
      type: target.profile.isPrivate ? NotificationType.FollowRequest : NotificationType.Follow,
      actorId: follower.profile.id,
      entityId: follower.profile.id,
    });
  }

  unfollow(follower: UserRecord, target: UserRecord): void {
    follower.following.delete(target.profile.id);
    target.followRequests.delete(follower.profile.id);
  }

  isFollowing(follower: UserRecord, target: UserRecord): boolean {
    return follower.following.has(target.profile.id);
  }

  /** Подписчики пользователя в порядке хранения. */
  followers(user: UserRecord): UserRecord[] {
    return [...this.#store.users.values()].filter(
      (candidate) => !candidate.deactivated && candidate.following.has(user.profile.id),
    );
  }

  /** Подписки пользователя в порядке подписки. */
  following(user: UserRecord): UserRecord[] {
    return this.byIds(user.following);
  }

  /** Кланы — группы активных пользователей с одним `clanAvatar`, самые большие первыми. */
  topClans(limit: number): Clan[] {
    const members = new Map<string, number>();
    for (const user of this.#store.users.values()) {
      if (user.deactivated) continue;
      const clan = clanOf(user);
      members.set(clan, (members.get(clan) ?? 0) + 1);
    }
    return [...members]
      .map(([avatar, memberCount]) => ({ avatar, memberCount }))
      .sort((a, b) => b.memberCount - a.memberCount || a.avatar.localeCompare(b.avatar))
      .slice(0, limit);
  }

  /**
   * Активные пользователи, у которых запрос входит в username или отображаемое имя без учёта
   * регистра. Сначала точное совпадение username, затем совпадение начала username.
   */
  search(query: string, limit: number, viewer?: UserRecord): UserRecord[] {
    const needle = query.toLowerCase();
    if (!needle) return [];
    const rank = (user: UserRecord): number => {
      const username = usernameKey(user.profile.username);
      if (username === needle) return 0;
      return username.startsWith(needle) ? 1 : 2;
    };
    return [...this.#store.users.values()]
      .filter(
        (user) =>
          !user.deactivated &&
          (!viewer || !blocked(user, viewer)) &&
          (usernameKey(user.profile.username).includes(needle) ||
            user.profile.displayName.toLowerCase().includes(needle)),
      )
      .sort(
        (a, b) =>
          rank(a) - rank(b) ||
          usernameKey(a.profile.username).localeCompare(usernameKey(b.profile.username)),
      )
      .slice(0, limit);
  }

  /** Отношение владельца ресурса к обращающемуся для проверки политик доступа. */
  relation(owner: UserRecord, viewer: UserRecord): AccessRelation {
    return {
      isOwner: owner === viewer,
      follows: this.isFollowing(viewer, owner),
      followedBy: this.isFollowing(owner, viewer),
    };
  }

  followersCount(user: UserRecord): number {
    let count = 0;
    for (const candidate of this.#store.users.values()) {
      if (!candidate.deactivated && candidate.following.has(user.profile.id)) count += 1;
    }
    return count;
  }

  followingCount(user: UserRecord): number {
    let count = 0;
    for (const id of user.following) {
      if (this.isActive(id)) count += 1;
    }
    return count;
  }

  #assertUsername(user: UserRecord, username: string): void {
    switch (this.validateUsername(username, user)) {
      case UsernameIssue.InvalidFormat:
        throw MockDomainError.validation(
          'Имя пользователя: от 3 до 20 латинских букв, цифр и _: начинается с буквы, без _ в конце и двух _ подряд',
        );
      case UsernameIssue.Taken:
        throw new MockDomainError(409, ItdErrorCode.USERNAME_TAKEN, 'Username is already taken');
    }
  }
}
