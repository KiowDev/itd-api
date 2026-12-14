---
title: "События"
description: "Доставка уведомлений и сообщений, ожидание события и восстановление связи после обрыва."
---

# События

`waitForUpdate(stream, options)` ждёт следующее событие, которое подходит под условие `predicate`.
Порядок вызовов важен. Если сообщение уже доставлено к моменту вызова `waitForUpdate()`,
тест пропустит это событие.

| Параметр | Назначение |
| --- | --- |
| `predicate` | Функция отбора событий. По умолчанию подходит любое обновление |
| `signal` | `AbortSignal` для отмены ожидания |

## Уведомления

`server.notificationEvents({ as })` создаёт транспорт уведомлений для одного пользователя.
Он подключается через `events.notifications.transport` в настройках клиента.
Для потока уведомлений `waitForUpdate()` возвращает контекст с полем `update`.

```ts
import { expect, it } from 'vitest';
import { ItdClient, NotificationUpdateType } from 'itd-api';
import { createMockServer, waitForUpdate } from '@itd-api/testing';

it('уведомляет о новом подписчике', async () => {
  const server = createMockServer({
    seed: { users: [{ id: 'alice' }, { id: 'bob' }] },
  });
  const transport = server.notificationEvents({ as: 'alice' });
  const options = server.clientOptions({ as: 'alice' });
  const alice = new ItdClient({
    ...options,
    events: { ...options.events, notifications: { transport, syncCount: false } },
  });
  const bob = new ItdClient(server.clientOptions({ as: 'bob' }));

  const stream = alice.notifications.events;
  await stream.connect();
  await transport.waitForConnection();
  const next = waitForUpdate(stream);
  await bob.users.follow('alice');

  expect((await next).update.type).toBe(NotificationUpdateType.Notification);
  await stream.drain();
  await Promise.all([alice.close(), bob.close()]);
});
```

`syncCount: false` отключает запрос счётчика при подключении.
`transport.waitForConnection()` ждёт подключения, а `stream.drain()` — завершения обработчиков.

## События вручную

`new MockEventTransport()` позволяет отправлять события без сервера.
Экземпляр подключается через ту же настройку `events.notifications.transport`.

| Событие | Вызов после подключения |
| --- | --- |
| Готовность потока | `transport.ready()` |
| Новое уведомление | `transport.notification(notificationFixture())` |
| Изменение счётчика | `transport.unreadCount(3)` |
| Произвольное событие | `transport.message(name, data)` |
| Ошибка разбора | `transport.parseError(error, raw)` |
| Обрыв связи или закрытие потока | `transport.fail()` или `transport.close()` |

`transport.connections` показывает число попыток подключения.
Если `previous` — значение счётчика до обрыва, `transport.waitForConnection(previous)`
дождётся следующего подключения. Задержкой перед повтором управляют [тестовые часы](./time.md).

## Сообщения

`server.clientOptions()` настраивает WebSocket в памяти. При отправке сообщения
через SDK получателю приходит событие `new_message`. Для `itd.chats.events`
функция `waitForUpdate()` возвращает само событие типа `ChatUpdate`.

```ts
import { expect, it } from 'vitest';
import { ItdClient } from 'itd-api';
import { createMockServer, waitForUpdate } from '@itd-api/testing';

it('доставляет отправленное сообщение', async () => {
  const server = createMockServer({
    seed: { users: [{ id: 'alice' }, { id: 'bob' }] },
  });
  const alice = new ItdClient(server.clientOptions({ as: 'alice' }));
  const bob = new ItdClient(server.clientOptions({ as: 'bob' }));

  await alice.chats.events.connect();
  const next = waitForUpdate(alice.chats.events, {
    predicate: event => event.type === 'new_message',
  });
  const sent = await bob.chats.sendMessageToUser('alice', { text: 'Привет!' });

  expect((await next).messageId).toBe(sent.messageId);
  await Promise.all([alice.close(), bob.close()]);
});
```

## Восстановление связи

`server.dropChatConnections({ as: 'alice' })` обрывает все WebSocket-соединения Алисы.
При переподключении клиент запрашивает изменения, которые пропустил за время обрыва.

`chats.events.connect(eventSeq)` возобновляет получение событий с сохранённой позиции.
Начальная позиция доступна в поле `eventSeq` результата `chats.list()`.

`chats.updates(since, limit)` возвращает изменения после позиции `since`.
Курсор следующей страницы хранится в `nextEventSeq`. Сервер хранит последние 1 000 изменений
каждого пользователя и выдаёт до 100 за запрос. При `resetRequired: true` для подключения
нужен новый `eventSeq` из `chats.list()`.

Сведения о присутствии и действиях собеседника приходят только в реальном времени.
