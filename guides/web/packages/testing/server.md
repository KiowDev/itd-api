---
title: "Сервер в памяти"
description: "Общие данные нескольких клиентов, снимки состояния, сброс сервера и собственные маршруты."
---

# Сервер в памяти

`createMockServer()` создаёт сервер, который хранит данные между запросами.
У каждого экземпляра сервера свои пользователи, записи и история запросов.

## Несколько клиентов

`server.clientOptions({ as })` возвращает настройки `ItdClient` для одного пользователя.
Параметр `as` принимает ID или текущее имя пользователя. ID сохраняется при смене имени.
Без `seed` сервер создаёт одного пользователя с именем `test_user_1`.

Клиенты одного сервера работают с общими данными. Когда Боб ставит лайк записи Алисы,
у записи меняется счётчик, а Алиса получает уведомление.

```ts
import { expect, it } from 'vitest';
import { ItdClient } from 'itd-api';
import { createMockServer } from '@itd-api/testing';

it('автор видит лайк другого пользователя', async () => {
  const server = createMockServer({
    seed: { users: [{ id: 'alice' }, { id: 'bob' }] },
  });
  const alice = new ItdClient(server.clientOptions({ as: 'alice' }));
  const bob = new ItdClient(server.clientOptions({ as: 'bob' }));

  const post = await alice.posts.create({ content: 'Привет!' });
  await bob.posts.like(post.id);

  expect((await alice.posts.get(post.id)).likesCount).toBe(1);
  expect(await alice.notifications.count()).toBe(1);
  server.assertNoUnsupportedRequests();

  server.reset();
  expect(server.snapshot().posts).toEqual([]);
  await Promise.all([alice.close(), bob.close()]);
});
```

`clientOptions()` настраивает адрес сервера, `fetch`, тестовый токен, часы и WebSocket.
Автоматические повторы и ограничение частоты запросов по умолчанию отключены.
Настройки отдельного клиента можно изменить, как в [примере с повторами](./time.md).

## Снимок и сброс данных

| Метод | Результат |
| --- | --- |
| `createMockServer({ seed })` | Новый сервер с [начальными данными](./data.md) |
| `server.snapshot()` | Независимая копия текущих данных |
| `server.clearRequests()` | Пустая история запросов без изменения данных |
| `server.reset()` | Возврат к исходным данным |
| `server.reset(newSeed)` | Замена текущих и исходных данных на `newSeed` |

Сервер проверяет уникальность ID и связи между объектами. При ошибке `reset()`
выбрасывает `MockServerSeedError` и сохраняет прежнее состояние.

Успешный сброс очищает историю запросов, разовые ошибки и журналы событий.
Прежние подписки перестают получать события. Для новой подписки нужны
[настройки подключения](./events.md) из `clientOptions()` или `notificationEvents()`.

## Разовая ошибка и свой маршрут

`server.failNext()` меняет ответ на один запрос. `server.override()` регистрирует
обработчик и возвращает функцию для его удаления. Обработчик сохраняется после `reset()`.

```ts
import { expect, it } from 'vitest';
import { ItdClient } from 'itd-api';
import { apiErrorResponse, apiResponse, createMockServer, HttpMethod } from '@itd-api/testing';

it('после сбоя снова получает статус сервиса', async () => {
  const server = createMockServer();
  const itd = new ItdClient(server.clientOptions({ as: 'test_user_1' }));
  const path = '/api/service/status';
  const remove = server.override(HttpMethod.Get, path, () => apiResponse({ active: true }));
  server.failNext(HttpMethod.Get, path, apiErrorResponse(503, 'TEMPORARY', 'Сервис занят'));

  const status = () => itd.request({ method: HttpMethod.Get, path });
  await expect(status()).rejects.toMatchObject({ status: 503 });
  expect(await status()).toEqual({ active: true });

  remove();
  await itd.close();
});
```

Сервер сначала проверяет разовые ответы `failNext()`, затем обработчики `override()`.
Если ни один из них не подошёл, запрос обрабатывает встроенный маршрут. Для неизвестного маршрута сервер возвращает `501`
с кодом `MOCK_ROUTE_NOT_IMPLEMENTED`.

`server.assertNoUnsupportedRequests()` сообщает о первом неизвестном маршруте,
даже если приложение перехватило ошибку. После `clearRequests()` или `reset()`
проверка учитывает только новые запросы.
