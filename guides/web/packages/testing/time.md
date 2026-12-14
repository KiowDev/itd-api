---
title: "Время и повторы"
description: "Тестовые часы, задержка перед повторным запросом и тайм-аут ответа."
---

# Время и повторы

`createTestClock(initial)` создаёт тестовые часы. Время меняется только при вызове `advanceBy()` или `advanceTo()`.
Параметр `initial` принимает число миллисекунд с начала 1970 года по UTC, строку с датой
или объект `Date`. По умолчанию `initial` равен `0`.

Клиент `ItdClient` и `createMockFetch()` могут использовать одни и те же часы `clock`.
У [сервера в памяти](./server.md) часы задаются в `createMockServer({ clock })`.
Клиент получает их через `server.clientOptions()`.

## Задержка перед повторным запросом

`retry.attempts` задаёт общее число попыток, включая первую. При `attempts: 2`,
`baseDelay: 1000` и `jitter: 0` клиент после ошибки `503` повторяет запрос один раз
ровно через секунду.

```ts
import { expect, it } from 'vitest';
import { ItdClient } from 'itd-api';
import {
  apiErrorResponse, apiResponse, createMockFetch, createTestClock, userFixture,
} from '@itd-api/testing';

it('повторяет запрос через секунду', async () => {
  const clock = createTestClock('2026-08-01T10:00:00Z');
  const mock = createMockFetch({ clock });
  mock.get('/api/users/me', [
    apiErrorResponse(503, 'TEMPORARY', 'Повторите запрос позже'),
    apiResponse(userFixture({ username: 'alice' })),
  ]);
  const itd = new ItdClient({
    auth: 'test-token',
    fetch: mock.fetch,
    clock,
    timeout: 0,
    rateLimit: false,
    retry: { attempts: 2, baseDelay: 1000, jitter: 0 },
  });

  const profile = itd.users.me();
  await expect.poll(() => clock.pending).toBe(1);
  await clock.advanceBy(999);
  expect(mock.requests).toHaveLength(1);
  await clock.advanceBy(1);
  expect((await profile).username).toBe('alice');
  mock.assertDone();
  await itd.close();
});
```

`clock.pending` показывает число запланированных задач. В примере тайм-аут и ограничение
частоты запросов отключены, поэтому единственная задача — повтор запроса.
Ожидание `clock.pending` гарантирует, что к моменту перевода часов клиент уже запланировал повтор.

## Управление временем

| Метод | Действие |
| --- | --- |
| `await clock.advanceBy(ms)` | Переводит часы вперёд на `ms` миллисекунд |
| `await clock.advanceTo(date)` | Переводит часы к указанной дате |
| `clock.clear()` | Отменяет запланированные задачи, сохраняя текущее время |

При переводе часов выполняются задачи, срок которых наступил. Перевести время назад нельзя.

## Тайм-аут и задержка ответа

`mock.get(path, hangingResponse)` оставляет запрос без ответа до отмены.
При `timeout: 500` и `retry: false` клиент прерывает запрос через 500 мс и возвращает ошибку тайм-аута.

`delayedResponse(500, apiResponse(value), clock)` возвращает ответ через 500 мс.
Третий аргумент связывает задержку с тестовыми часами. Без него задержка отсчитывается
в реальном времени.
