import { ItdClient } from 'itd-api';
import { expect, it } from 'vitest';
import {
  createMockServer,
  createTestClock,
  type MockChatSeed,
  MockServerSeedError,
} from '../../src/index.js';
import { ALICE, BOB, CAROL } from './test-server.utils.js';

const users = [{ id: ALICE }, { id: BOB }, { id: CAROL }];
const participants = [{ userId: ALICE }, { userId: BOB }] as const;
const first = { id: 'm1', senderId: ALICE, text: 'Первое' };
const dialog: MockChatSeed = { id: 'dm', participants, messages: [first] };

it('возвращает независимый снимок и сбрасывает настройки, индексы и счётчики', async () => {
  const server = createMockServer({
    clock: createTestClock('2026-08-01T10:00:00Z'),
    seed: {
      users,
      chats: [
        {
          id: 'chat-2',
          participants: [
            { userId: ALICE, readMessageId: 'message-3' },
            { userId: BOB, isMuted: true },
          ],
          messages: [
            { ...first, clientMessageId: 'sent', createdAt: '2026-08-01T12:00:00+03:00' },
            {
              id: 'message-3',
              senderId: BOB,
              text: 'Второе',
              replyToId: 'm1',
              reactions: { [ALICE]: [{ type: 'emoji', emoji: '👍' }] },
            },
          ],
        },
      ],
    },
  });
  const client = new ItdClient(server.clientOptions({ as: ALICE }));
  const chats = client.chats;
  const snapshot = server.snapshot();
  expect(await chats.unread()).toMatchObject({ total: 0 });
  expect((await chats.messages('chat-2')).messages[0]).toMatchObject({
    replyTo: { messageId: 'm1' },
    reactions: [{ chosen: true, count: 1 }],
  });
  expect(
    await chats.sendMessage('chat-2', { text: 'Первое', clientMessageId: 'sent' }),
  ).toMatchObject({ messageId: 'm1', replayed: true });
  await chats.setPinned('chat-2', true);
  await chats.deleteMessagesForMe('chat-2', ['m1']);
  const sent = await chats.sendMessageToUser(CAROL, { text: 'Новое' });
  expect(sent).toMatchObject({ chatId: 'chat-3', messageId: 'message-4', eventSeq: 4 });
  expect(snapshot.chats[0]?.messages[0]).toMatchObject({
    hiddenFor: [],
    createdAt: '2026-08-01T09:00:00.000Z',
  });
  expect(snapshot.chats[0]?.participants[0].isPinned).toBe(false);
  expect(server.snapshot().chats[0]?.messages[0]?.hiddenFor).toEqual([ALICE]);
  server.reset();
  expect(server.snapshot()).toEqual(snapshot);
  expect((await chats.list()).eventSeq).toBe(0);
  expect(await chats.sendMessageToUser(CAROL, { text: 'Новое' })).toEqual({ ...sent, eventSeq: 2 });
  await client.close();
});

const invalid: [string, MockChatSeed[]][] = [
  ['нет участника', [{ participants: [{ userId: ALICE }, { userId: 'missing' }] }]],
  ['диалог с собой', [{ participants: [{ userId: ALICE }, { userId: ALICE }] }]],
  ['повтор диалога', [dialog, { participants: [{ userId: BOB }, { userId: ALICE }] }]],
  ['повтор ID чата', [dialog, { id: 'dm', participants: [{ userId: CAROL }, { userId: ALICE }] }]],
  ['повтор ID сообщения', [{ participants, messages: [first, first] }]],
  ['чужой автор', [{ participants, messages: [{ ...first, senderId: CAROL }] }]],
  ['прослушивание текста', [{ participants, messages: [{ ...first, heardBy: [BOB] }] }]],
  [
    'прослушивание посторонним',
    [
      {
        participants,
        messages: [
          {
            ...first,
            heardBy: [CAROL],
            attachments: [{ fileId: 'voice', url: '/voice', mime: 'audio/ogg', waveform: 'AQ==' }],
          },
        ],
      },
    ],
  ],
  [
    'чужая реакция',
    [
      {
        participants,
        messages: [{ ...first, reactions: { [CAROL]: [{ type: 'emoji', emoji: '👍' }] } }],
      },
    ],
  ],
  ['неизвестная цитата', [{ participants, messages: [{ ...first, replyToId: 'missing' }] }]],
  [
    'неизвестная позиция чтения',
    [{ participants: [{ userId: ALICE, readMessageId: 'missing' }, { userId: BOB }] }],
  ],
  ['некорректная дата', [{ participants, messages: [{ ...first, createdAt: 'вчера' }] }]],
];

it.each(invalid)('отклоняет seed без частичной замены состояния (%s)', (_, chats) => {
  const server = createMockServer({ seed: { users, chats: [dialog] } });
  const snapshot = server.snapshot();
  expect(() => server.reset({ users, chats })).toThrow(MockServerSeedError);
  expect(server.snapshot()).toEqual(snapshot);
});
