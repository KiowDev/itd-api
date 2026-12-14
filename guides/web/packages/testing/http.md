---
title: "HTTP-запросы и ошибки"
description: "Настройка ответов по маршрутам, проверка HTTP-запросов и воспроизведение ошибок API."
---

# HTTP-запросы и ошибки

`createMockFetch()` создаёт тестовую реализацию `fetch`. Клиент с настройкой
`fetch: mock.fetch` отправляет запросы в зарегистрированные обработчики.
Каждый обработчик получает запрос со всеми изменениями, которые внесли клиент и плагины.

## Последовательность ответов

`mock.get(path, responses)` связывает путь с одним ответом или массивом ответов.
Каждый запрос получает следующий ответ из массива. В примере автоматические повторы
отключены, поэтому первый вызов `users.me()` завершается ошибкой `503`, а второй возвращает профиль.

```ts
import { expect, it } from 'vitest';
import { ItdClient } from 'itd-api';
import { apiErrorResponse, apiResponse, createMockFetch, userFixture } from '@itd-api/testing';

it('получает профиль со второй попытки', async () => {
  const mock = createMockFetch();
  mock.get('/api/users/me', [
    apiErrorResponse(503, 'TEMPORARY', 'Повторите запрос позже'),
    apiResponse(userFixture({ username: 'alice' })),
  ]);
  const itd = new ItdClient({ fetch: mock.fetch, auth: 'test-token', retry: false });

  await expect(itd.users.me()).rejects.toMatchObject({ status: 503 });
  expect((await itd.users.me()).username).toBe('alice');
  expect(mock.requests).toHaveLength(2);
  mock.assertDone();
  await itd.close();
});
```

`mock.assertDone()` сообщает о запросах без подходящего маршрута и об обязательных
ответах, которые клиент не использовал.

| Настройка маршрута | Поведение |
| --- | --- |
| `{ optional: true }` | `mock.assertDone()` допускает неиспользованные ответы |
| `{ repeat: true }` | После исчерпания последовательности каждый запрос получает последний ответ |

Для сценария с обновлением токена после `401` клиенту нужны `auth.accessToken` и `auth.refreshToken`.
В этом случае между первой и второй попытками клиент отправляет `POST /api/v1/auth/refresh`.
Для этого маршрута нужен отдельный ответ с новым `accessToken`.

## Параметры запроса

В пути `:postId` обозначает переменную часть. Для запроса к `/api/posts/welcome/comments`
обработчик получает `params.postId` со значением `welcome`.

```ts
import { expect, it } from 'vitest';
import { ItdClient } from 'itd-api';
import { apiResponse, commentFixture, createMockFetch } from '@itd-api/testing';

it('отправляет комментарий к выбранной записи', async () => {
  const mock = createMockFetch();
  mock.post('/api/posts/:postId/comments', ({ params, json }) => {
    expect(params.postId).toBe('welcome');
    expect(json).toMatchObject({ content: 'Привет!' });
    return apiResponse(commentFixture({ content: 'Привет!' }), { status: 201 });
  });
  const itd = new ItdClient({ fetch: mock.fetch, auth: 'test-token', retry: false });

  await itd.posts.comment('welcome', 'Привет!');
  mock.assertDone();
  await itd.close();
});
```

Обработчику доступны исходный `request`, параметры пути `params`, параметры запроса `query`,
заголовки `headers` и тело запроса в полях `json`, `formData`, `text` или `bytes`.

## История запросов

`mock.requests` и `server.requests` содержат все отправленные запросы, включая повторные.
Если плагин вернул ответ из кэша, новая запись в истории не появляется.

В истории скрыты токены, пароли и cookie. Для двоичного тела сохраняется только размер.
Обработчик получает исходные данные.

## Ответы и ошибки

| Сценарий | Функция |
| --- | --- |
| Ответ API с полем `data` | `apiResponse(value)` |
| JSON без обёртки, текст, файл или ответ без тела | `jsonResponse()`, `textResponse()`, `binaryResponse()`, `emptyResponse()` |
| Ошибка с кодом и сообщением | `apiErrorResponse(status, code, message)` |
| Сетевая ошибка | `networkError()` |
| Задержка ответа | `delayedResponse(ms, response, clock)` |
| Ожидание до отмены запроса | `hangingResponse` |
| Поток Server-Sent Events | `sseResponse()` |

[Тестовые часы](./time.md) позволяют проверить автоматический повтор и тайм-аут без ожидания в реальном времени.
