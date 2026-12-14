# @itd-api/testing

Библиотека для тестирования приложений и плагинов на [`itd-api`](https://github.com/KiowDev/itd-api)
без сети и реального аккаунта.

[Руководство](https://kiowdev.github.io/itd-api/packages/testing) ·
[Справочник методов и типов](https://kiowdev.github.io/itd-api/api/generated/testing/)

## Установка

```bash
npm install itd-api
npm install --save-dev @itd-api/testing
```

Требуется `itd-api >=0.14.0 <1.0.0`.

## Сервер в памяти

`createMockServer()` хранит данные между запросами. Клиенты одного сервера видят
изменения друг друга. Параметр `as` принимает ID пользователя или его текущее имя.

```ts
import { strict as assert } from 'node:assert';
import { ItdClient } from 'itd-api';
import { createMockServer } from '@itd-api/testing';

const server = createMockServer({
  seed: {
    users: [
      { id: 'user-alice', username: 'alice' },
      { id: 'user-bob', username: 'bob' },
    ],
  },
});

const alice = new ItdClient(server.clientOptions({ as: 'alice' }));
const bob = new ItdClient(server.clientOptions({ as: 'bob' }));

const post = await alice.posts.create({ content: 'Проверяем сценарий' });
await bob.posts.like(post.id);

assert.equal((await alice.posts.get(post.id)).likesCount, 1);
await Promise.all([alice.close(), bob.close()]);
```

Начальные данные задаются в `seed`. Сервер проверяет уникальность ID и связи между объектами.
`server.snapshot()` возвращает независимую копию данных, а `server.reset()` восстанавливает
исходное состояние.

Сервер поддерживает профили и подписки, ленты, записи, опросы, комментарии, реакции,
хэштеги, поиск, уведомления, личные сообщения, вложения и магазин.
Для неизвестного маршрута сервер возвращает `501` с кодом `MOCK_ROUTE_NOT_IMPLEMENTED`.

[Данные и возможности сервера](https://kiowdev.github.io/itd-api/packages/testing/data)

## HTTP-запросы и ошибки

`createMockFetch()` позволяет задать ответ для каждого запроса.
В примере клиент после ошибки `503` повторяет запрос и получает профиль.

```ts
import { ItdClient } from 'itd-api';
import { apiErrorResponse, apiResponse, createMockFetch, userFixture } from '@itd-api/testing';

const mock = createMockFetch();
mock.get('/api/users/me', [
  apiErrorResponse(503, 'TEMPORARY', 'Повторите запрос'),
  apiResponse(userFixture()),
]);

const itd = new ItdClient({
  fetch: mock.fetch,
  auth: 'test-token',
  retry: { attempts: 2, baseDelay: 10, jitter: 0 },
});
await itd.users.me();
mock.assertDone();
await itd.close();
```

Маршрут может содержать параметры пути, например `/api/posts/:postId`.
Обработчик получает параметры пути и запроса, заголовки и тело запроса.
В истории `mock.requests` скрыты токены, cookie, пароли и одноразовые коды.
`sseResponse()` создаёт поток Server-Sent Events для проверки разбора событий.

## Подмена методов

`createMockOperations()` подменяет результат метода SDK без HTTP-запроса.
В примере `users.me()` возвращает профиль с именем `alice`.

```ts
import { ItdClient } from 'itd-api';
import { createMockOperations, userFixture } from '@itd-api/testing';

const mock = createMockOperations().operation('users.me', userFixture({ username: 'alice' }));
const itd = new ItdClient({ auth: 'test-token' }).use(mock);

await itd.users.me();
mock.assertDone();
await itd.close();
```

`mock.assertDone()` проверяет, что все обязательные ответы использованы
и каждый вызов соответствует заданной операции.

## Управляемое время и события

`createTestClock()` позволяет управлять временем в тесте. `MockEventTransport`
имитирует события потока уведомлений, например изменение счётчика непрочитанных.

```ts
import { ItdClient } from 'itd-api';
import { createTestClock, MockEventTransport } from '@itd-api/testing';

const clock = createTestClock('2026-08-01T10:00:00Z');
const transport = new MockEventTransport();

const itd = new ItdClient({
  auth: 'test-token',
  clock,
  events: { notifications: { transport, syncCount: false, jitter: 0 } },
});
const stream = itd.notifications.events;
await stream.connect();
await transport.waitForConnection(0);

transport.unreadCount(3);
await stream.drain();

await itd.close();
```

[Время и повторы](https://kiowdev.github.io/itd-api/packages/testing/time) ·
[События](https://kiowdev.github.io/itd-api/packages/testing/events)
