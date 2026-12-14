---
title: "Подмена методов и тестовые данные"
description: "Результаты вызовов SDK, последовательности ответов и готовые данные для тестов."
---

# Подмена методов и тестовые данные

`createMockOperations()` создаёт плагин для `itd.use(mock)`. Плагин возвращает
готовый результат метода SDK без HTTP-запроса. Для проверки заголовков, тела запроса
и повторных попыток подходит [`createMockFetch()`](./http.md).

## Результаты вызовов

Операция определяется по `operationId`, например `users.me` или `posts.get`.

| Метод | Поведение |
| --- | --- |
| `mock.operation(id, value)` | Возвращает готовое значение без обёртки `apiResponse()` |
| `mock.operation(id, error)` | Завершает вызов ошибкой, если `error` — экземпляр `Error` |
| `mock.operation(id, handler)` | Вызывает обработчик с параметрами запроса |
| `mock.sequence(id, results)` | Выдаёт результаты в порядке вызовов |

В примере два вызова `posts.get('welcome')` возвращают разные версии одной записи.

```ts
import { expect, it } from 'vitest';
import { ItdClient } from 'itd-api';
import { createMockOperations, postFixture } from '@itd-api/testing';

it('получает новую версию записи', async () => {
  const mock = createMockOperations().sequence('posts.get', [
    postFixture({ id: 'welcome', content: 'Черновик' }),
    postFixture({ id: 'welcome', content: 'Готово' }),
  ]);
  const itd = new ItdClient({ auth: 'test-token' }).use(mock);

  expect((await itd.posts.get('welcome')).content).toBe('Черновик');
  expect((await itd.posts.get('welcome')).content).toBe('Готово');
  expect(mock.calls.map(call => call.operationId)).toEqual(['posts.get', 'posts.get']);
  mock.assertDone();
  await itd.close();
});
```

Оба метода принимают настройки последним аргументом. С `repeat: true` после окончания
последовательности повторяется последний ответ. С `optional: true` неиспользованные
ответы этой операции не вызывают ошибку при `mock.assertDone()`.

## Незарегистрированные операции

По умолчанию вызов операции без подходящего ответа завершается ошибкой `UnhandledOperationError`.
С `createMockOperations({ passthrough: true })` такой вызов обрабатывает сам клиент.
В этом режиме клиент может обратиться к реальному API, если в его настройках нет
[тестового `fetch`](./http.md) или [сервера в памяти](./server.md).

## История вызовов

`mock.calls` содержит вызовы в порядке выполнения. У каждого вызова есть `operationId`
и параметры запроса в `request`. `mock.clearCalls()` очищает историю, а `mock.reset()`
дополнительно удаляет заданные ответы.

## Готовые данные

Функции с суффиксом `Fixture` создают объекты со значениями по умолчанию.
Например, `userFixture({ username: 'alice' })` задаёт только имя пользователя.

| Данные | Функции |
| --- | --- |
| Свой профиль, чужой профиль и автор | `userFixture()`, `publicProfileFixture()`, `authorFixture()` |
| Запись, оригинал репоста и комментарий | `postFixture()`, `originalPostFixture()`, `commentFixture()` |
| Страница списка | `pageFixture([postFixture()])` |
| Уведомление | `notificationFixture()` |
| Диалог, сообщение и события | `chatSummaryFixture()`, `chatMessageFixture()`, `chatUpdateFixture()`, `chatUpdatesPageFixture()` |
| Сессия и токены | `sessionFixture()`, `accessTokenFixture()`, `jwtFixture()` |

Тестовые JWT позволяют проверить чтение полей токена. Для авторизации в рабочем API они не подходят.
