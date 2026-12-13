import { ChatMediaCategory, ItdClient } from 'itd-api';
import { expect, it, onTestFinished } from 'vitest';
import { createMockServer, createTestClock } from '../../src/index.js';
import { ALICE, BOB, CAROL } from './test-server.utils.js';

const voice = { fileId: 'voice', url: '/voice', mime: 'audio/webm', waveform: 'AQ==' };
const photo = { fileId: 'photo', url: '/photo', mime: 'image/png' };
const clip = { fileId: 'clip', url: '/clip', mime: 'video/mp4' };
const song = { fileId: 'song', url: '/song', mime: 'audio/ogg' };

function setup() {
  const server = createMockServer({
    clock: createTestClock('2026-08-01T10:00:00Z'),
    seed: {
      users: [{ id: ALICE }, { id: BOB }, { id: CAROL }],
      chats: [
        {
          id: 'dm',
          participants: [{ userId: ALICE }, { userId: BOB }],
          messages: [
            { id: 'first', senderId: ALICE, text: '', attachments: [photo] },
            { id: 'audio', senderId: ALICE, text: '', attachments: [voice], heardBy: [BOB] },
            {
              id: 'album:1',
              senderId: BOB,
              text: '',
              attachments: [clip, song, photo, { fileId: 'doc', url: '/doc' }],
            },
          ],
        },
      ],
    },
  });
  const alice = new ItdClient(server.clientOptions({ as: ALICE }));
  const bob = new ItdClient(server.clientOptions({ as: BOB }));
  const carol = new ItdClient(server.clientOptions({ as: CAROL }));
  onTestFinished(async () => {
    await Promise.all([alice.close(), bob.close(), carol.close()]);
    server.assertNoUnsupportedRequests();
  });
  return { server, alice: alice.chats, bob: bob.chats, carol: carol.chats };
}

it('листает вложения по категориям, сохраняя порядок внутри сообщения и между сообщениями', async () => {
  const { alice } = setup();
  const first = await alice.media('dm', ChatMediaCategory.Media, { limit: 1 });
  expect(first.items).toEqual([
    { messageId: 'album:1', senderId: BOB, createdAt: '2026-08-01T10:00:00.000Z', file: clip },
  ]);
  if (!first.nextBefore) throw new Error('Нет курсора вложений');
  await alice.sendMessage('dm', { text: '', files: [new Blob(['new'], { type: 'image/jpeg' })] });
  const last = await alice.media('dm', ChatMediaCategory.Media, {
    before: first.nextBefore,
    limit: 2,
  });
  expect(last.items.map(({ messageId, file }) => [messageId, file])).toEqual([
    ['album:1', photo],
    ['first', photo],
  ]);
  expect(last.nextBefore).toBeNull();
  expect((await alice.media('dm', ChatMediaCategory.Files)).items).toMatchObject([
    { file: { fileId: 'doc' } },
  ]);
  expect((await alice.media('dm', ChatMediaCategory.Music)).items).toMatchObject([{ file: song }]);
  expect((await alice.media('dm', ChatMediaCategory.Voice)).items).toMatchObject([{ file: voice }]);
});

it('разделяет отметки участников и не меняет счётчики или журнал при прослушивании', async () => {
  const { alice, bob, server } = setup();
  const initial = server.snapshot();
  const unread = await alice.unread();
  expect(await alice.heardMessages('dm', ['audio'])).toEqual([]);
  expect(await bob.heardMessages('dm', ['missing', 'audio', 'audio', 'first'])).toEqual(['audio']);
  await alice.markHeard('dm', 'audio');
  await alice.markHeard('dm', 'audio');
  expect(await alice.unread()).toEqual(unread);
  expect(await alice.heardMessages('dm', ['audio'])).toEqual(['audio']);
  expect(await alice.heardMessages('dm', [])).toEqual([]);
  expect(server.snapshot().chats[0]?.messages[1]?.heardBy).toEqual([BOB, ALICE]);
  expect(initial.chats[0]?.messages[1]?.heardBy).toEqual([BOB]);
  server.reset();
  expect(server.snapshot()).toEqual(initial);
});

it('учитывает правку и пересылку голосовой записи без переноса отметок на новую запись', async () => {
  const { alice, bob } = setup();
  const upload = () =>
    alice.uploadFile(new Uint8Array([1, 2]), {
      contentType: 'audio/ogg',
      filename: 'voice.ogg',
      waveform: 'AA==',
      durationMs: 1200,
    });
  const { fileId } = await upload();
  const { messageId } = await alice.sendMessage('dm', { text: '', attachmentIds: [fileId] });
  const page = await bob.media('dm', ChatMediaCategory.Voice);
  expect(page.items[0]?.file).toMatchObject({
    fileId,
    waveform: 'AA==',
    durationMs: 1200,
    sizePlain: 2,
  });
  const before = await bob.unread();
  await bob.markHeard('dm', messageId);
  expect(await bob.unread()).toEqual(before);
  expect(await alice.heardMessages('dm', [messageId])).toEqual([]);
  await alice.editMessage('dm', messageId, { text: 'Подпись', attachmentIds: [fileId, 'doc'] });
  const forwarded = await bob.forwardMessages('dm', {
    sourceChatId: 'dm',
    messageIds: [messageId],
  });
  const copy = forwarded.ok[0]?.messageId;
  if (!copy) throw new Error('Нет копии сообщения');
  expect(await bob.heardMessages('dm', [copy, messageId, 'audio'])).toEqual([messageId, 'audio']);
  const replacement = await upload();
  await alice.editMessage('dm', messageId, { text: '', attachmentIds: [replacement.fileId] });
  expect(await bob.heardMessages('dm', [messageId])).toEqual([]);
  await bob.markHeard('dm', messageId);
  await alice.editMessage('dm', messageId, { text: 'Текст', attachmentIds: [] });
  expect(await bob.heardMessages('dm', [messageId])).toEqual([]);
  expect(
    (await bob.media('dm', ChatMediaCategory.Voice)).items.map(({ file }) => file.fileId),
  ).toEqual([fileId, 'voice']);
});

it('применяет видимость истории к файлам и отметкам прослушивания', async () => {
  const { alice, bob, carol } = setup();
  const category = ChatMediaCategory.Voice;
  await expect(carol.media('dm', category)).rejects.toMatchObject({ status: 404 });
  await expect(carol.markHeard('dm', 'audio')).rejects.toMatchObject({ status: 404 });
  await expect(carol.heardMessages('dm', ['audio'])).rejects.toMatchObject({ status: 404 });
  await bob.deleteMessagesForMe('dm', ['audio']);
  expect((await bob.media('dm', category)).items).toEqual([]);
  expect(await bob.heardMessages('dm', ['audio'])).toEqual([]);
  await expect(bob.markHeard('dm', 'audio')).rejects.toMatchObject({ status: 404 });
  expect((await alice.media('dm', category)).items).toHaveLength(1);
  await alice.deleteMessagesForAll('dm', ['audio']);
  expect((await alice.media('dm', category)).items).toEqual([]);
  await bob.clearHistory('dm');
  expect((await bob.media('dm', ChatMediaCategory.Media)).items).toEqual([]);
  expect((await alice.media('dm', ChatMediaCategory.Media)).items).toHaveLength(3);
});

it('проверяет категорию и видимость сообщения при продолжении выборки', async () => {
  const { alice, bob } = setup();
  const { nextBefore } = await alice.media('dm', ChatMediaCategory.Media, { limit: 1 });
  if (!nextBefore) throw new Error('Нет курсора вложений');
  await expect(
    alice.media('dm', ChatMediaCategory.Music, { before: nextBefore }),
  ).rejects.toMatchObject({ status: 400 });
  await alice.deleteMessagesForMe('dm', ['album:1']);
  await expect(
    alice.media('dm', ChatMediaCategory.Media, { before: nextBefore }),
  ).rejects.toMatchObject({ status: 400 });
  expect(
    (await bob.media('dm', ChatMediaCategory.Media, { before: nextBefore })).items,
  ).toHaveLength(2);
});

it('отклоняет неизвестный курсор, категорию и прослушивание обычных файлов', async () => {
  const { alice } = setup();
  await expect(
    alice.media('dm', ChatMediaCategory.Media, { before: 'unknown' }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(alice.media('dm', 42 as ChatMediaCategory)).rejects.toMatchObject({ status: 400 });
  await expect(alice.markHeard('dm', 'album:1')).rejects.toMatchObject({ status: 400 });
  await expect(alice.markHeard('dm', 'missing')).rejects.toMatchObject({ status: 404 });
});
