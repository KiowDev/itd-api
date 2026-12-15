---
description: "Методы itd.users: профили, подписки, блокировки, приватность и значки, обращение по UUID или имени пользователя."
---

# Пользователи — `itd.users`

Профили, подписки, блокировки, приватность и значки. Методы принимают
[`UserRef`](./#общие-соглашения) — UUID **или** имя пользователя, если не
указано иное.

## Свой профиль

```ts
me(): Promise<MyProfile>
```
Свой профиль — с подпиской и признаком подтверждённого телефона. См. [`MyProfile`](./models.md#myprofile).

```ts
updateMe(input: UpdateProfileInput): Promise<MyProfile>
```
Обновляет свой профиль. Передавайте только изменяемые поля.

```ts
setBanner(file: FileInput, uploadOptions?: UploadOptions, requestOptions?: RequestOptions): Promise<MyProfile>
removeBanner(options?: RequestOptions): Promise<MyProfile>
```
`setBanner()` сначала загружает файл через `POST /api/files/upload`, затем передаёт
полученный идентификатор в `PUT /api/users/me` как `{ bannerId: file.id }`.
`removeBanner()` отправляет в тот же endpoint `{ bannerId: null }`.

```ts
import { fromPath } from 'itd-api/node';

await itd.users.setBanner(fromPath('./banner.webp'));
await itd.users.removeBanner();
```

Метод принимает любую [форму вложения](./files.md#формы-вложений): в браузере передайте
`File`, `Blob`, `ArrayBuffer` или `Uint8Array`, а `{ url }` работает везде. Для
баннера используйте изображение JPEG, PNG, GIF, WebP, AVIF, HEIC или HEIF. Точный предел
размера и разрешения сервером не опубликован, поэтому библиотека не выдумывает ограничение
и не отклоняет файл по этим признакам до ответа API.

Для [рисунка из операций редактора](./files.md#рисунок-для-баннера) используйте
`files.uploadBannerDrawing()`. Идентификатор рисунка передаётся в том же поле `bannerId`.

Если файл уже загружен, второй запрос можно выполнить напрямую:

```ts
const file = await itd.files.upload(blob, { filename: 'banner.png' });
await itd.users.updateMe({ bannerId: file.id });
```

```ts
createProfile(input: { username: string; displayName: string; avatar?: string }): Promise<MyProfile>
```
Создаёт профиль после регистрации.

Деактивация и восстановление доступны в [`itd.account`](./account.md#деактивация-и-восстановление).

## Чужие профили

```ts
get(user: UserRef): Promise<PublicProfileResult>
```
Профиль по UUID или имени пользователя. См. [`PublicProfile`](./models.md#publicprofile).

```ts
checkUsername(username: string): Promise<UsernameAvailability>
```
Свободно ли имя пользователя. Своё текущее имя сервер считает занятым; при неверном формате
в ответе есть `reason: UsernameUnavailableReason.InvalidFormat`.

## Подписки

```ts
follow(user: UserRef): Promise<FollowResult>
```
Подписывается. У закрытого профиля отправляется заявка — видно по полю `status`. См.
[`FollowResult`](./models.md#followresult).

```ts
unfollow(user: UserRef): Promise<void>
```
Отписывается.

```ts
followStatus(userIds: UserId[]): Promise<Record<string, boolean>>
```
Проверяет подписку сразу для нескольких пользователей. Возвращает «идентификатор → подписаны ли вы».

```ts
followers(user: UserRef, params?: UserListParams): Promise<Page<UserSummary>>
iterateFollowers(user: UserRef, params?: UserListParams): Paginator<UserSummary>
following(user: UserRef, params?: UserListParams): Promise<Page<UserSummary>>
iterateFollowing(user: UserRef, params?: UserListParams): Paginator<UserSummary>
```
Подписчики и подписки. См. [`UserSummary`](./models.md#usersummary).

Свои списки доступны постранично. По умолчанию на странице 20 записей, максимум 100.

> ⚠️ **Чужие списки сервер не листает.** Возвращаются первые 20 записей: `page` игнорируется,
> `limit` больше 20 молча уменьшается, `hasMore` всегда `false`. Полю `total` доверять тоже
> нельзя — оно расходится с `followersCount` из профиля. Итератор по чужому списку закончится
> после первых 20 записей.

## Блокировки

При блокировке `users.get()` возвращает сокращённый профиль без `bio` и `createdAt`.
Если текущий аккаунт заблокировал пользователя (`isBlockedByMe`), счётчики скрыты.
При обратной блокировке (`isBlockedByThem`) они доступны.

```ts
block(user: UserRef): Promise<void>
unblock(user: UserRef): Promise<void>
```
Блокирует / снимает блокировку.

```ts
blocked(params?: UserListParams): Promise<Page<BlockedUser>>
iterateBlocked(params?: UserListParams): Paginator<BlockedUser>
```
Список заблокированных пользователей. В каждой записи `blockedAt` содержит дату и время блокировки в формате ISO 8601.

## Приватность

```ts
getPrivacy(): Promise<PrivacySettings>
updatePrivacy(input: UpdatePrivacyInput): Promise<PrivacySettings>
```
Читает и обновляет [настройки приватности](./models.md#privacysettings).

```ts
messageAllowlist(params?: MessageAllowlistParams): Promise<Page<MessageAllowlistUser>>
iterateMessageAllowlist(params?: MessageAllowlistParams): Paginator<MessageAllowlistUser>
addToMessageAllowlist(userId: UserId): Promise<MessageAllowlistMembership>
removeFromMessageAllowlist(userId: UserId): Promise<MessageAllowlistMembership>
```
Читает и изменяет список пользователей, которым разрешено писать вам личные сообщения.

## Значки профиля («пины»)

```ts
pins(): Promise<PinsResult>
```
Значки профиля и выбранный из них. `activePin` — строка-идентификатор, а не объект. См.
[`PinsResult`](./models.md#pinsresult).

```ts
setPin(slug: string): Promise<void>
removePin(): Promise<void>
```
Выбирает / снимает активный значок.

## Рекомендации

Также описаны в разделе [Поиск и обнаружение](./discovery.md).

```ts
whoToFollow(): Promise<UserSummary[]>
```
Рекомендации, на кого подписаться.

```ts
topClans(): Promise<Clan[]>
```
Рейтинг кланов. См. [`Clan`](./models.md#clan).

## Типы

```ts
interface UpdateProfileInput {
  displayName?: string;
  username?: string;
  avatar?: string;                       // эмодзи-символ клана
  bio?: string;
  bannerId?: string | null;              // ID загруженного файла; null удаляет баннер
}

type UpdatePrivacyInput = Partial<PrivacySettings>;

interface UsernameAvailability {
  available: boolean;
  reason?: UsernameUnavailableReason;    // только при неверном формате
}

interface UserListParams {
  limit?: number;                        // по умолчанию 20, максимум 100 для своих списков и 20 для чужих
  page?: number;                         // для чужого профиля сервер игнорирует
}
```
