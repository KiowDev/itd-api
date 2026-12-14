---
title: "Тестирование — @itd-api/testing"
description: "Тестирование приложений и плагинов для itd-api без сети. Подмена методов, HTTP-ответы, сервер в памяти и тестовые часы."
---

# @itd-api/testing

[![Версия @itd-api/testing в npm](https://img.shields.io/npm/v/%40itd-api%2Ftesting?logo=npm)](https://www.npmjs.com/package/@itd-api/testing)

Библиотека для тестирования приложений и плагинов на `itd-api` без сети и реального аккаунта.

## Установка

```bash
npm install itd-api
npm install --save-dev @itd-api/testing
```

Требуется `itd-api >=0.14.0 <1.0.0`. Примеры написаны для Vitest.
Сама библиотека не зависит от среды запуска тестов.

## Первый тест

`createMockOperations()` подменяет результат метода SDK. В примере `users.me()`
возвращает профиль без описания, поэтому `profileText()` выбирает отображаемое имя.

```ts
import { expect, it } from 'vitest';
import { ItdClient } from 'itd-api';
import { createMockOperations, userFixture } from '@itd-api/testing';

async function profileText(itd: ItdClient) {
  const profile = await itd.users.me();
  return profile.bio || profile.displayName;
}

it('показывает имя вместо пустого описания', async () => {
  const mock = createMockOperations()
    .operation('users.me', userFixture({ displayName: 'Алиса', bio: '' }));

  const itd = new ItdClient({ auth: 'test-token' }).use(mock);
  expect(await profileText(itd)).toBe('Алиса');
  mock.assertDone();
  await itd.close();
});
```

`userFixture()` заполняет остальные поля профиля значениями по умолчанию.
`mock.assertDone()` проверяет, что все обязательные ответы использованы
и каждый вызов соответствует заданной операции.

## Выбор инструмента

| Задача | Инструмент | Раздел |
| --- | --- | --- |
| Задать результат вызова или ошибку SDK | `createMockOperations()` | [Подмена методов и тестовые данные](./testing/operations.md) |
| Проверить запрос и обработку ответа | `createMockFetch()` | [HTTP-запросы и ошибки](./testing/http.md) |
| Проверить взаимодействие нескольких пользователей | `createMockServer()` | [Сервер в памяти](./testing/server.md) |
| Подготовить профили, подписки, записи и вложения | `seed` | [Данные и возможности сервера](./testing/data.md) |
| Проверить тайм-аут или задержку перед повтором | `createTestClock()` | [Время и повторы](./testing/time.md) |
| Дождаться уведомления или сообщения | `waitForUpdate()` | [События](./testing/events.md) |

[Справочник методов и типов](/api/generated/testing/)
