import { ItdClient } from 'itd-api';
import { expect, it, onTestFinished } from 'vitest';
import { BOB, makeServer } from '../test-server.utils.js';

const image = new Blob(['abc'], { type: 'image/png' });

function setup() {
  const server = makeServer();
  const alice = new ItdClient(server.clientOptions({ as: 'alice' }));
  const bob = new ItdClient(server.clientOptions({ as: 'bob' }));
  onTestFinished(async () => {
    await Promise.all([alice.close(), bob.close()]);
    server.assertNoUnsupportedRequests();
  });
  return { server, alice, bob };
}

it('сохраняет ссылки и порядок загруженных и готовых вложений поста', async () => {
  const { server, alice, bob } = setup();
  const file = await alice.files.upload(image, { filename: 'photo.png' });
  expect(file).toMatchObject({ filename: 'photo.png', size: 3, mimeType: 'image/png' });
  expect(file.url).toBe(`https://mock.itd.test/files/${file.id}`);
  const post = await alice.posts.create({
    attachmentIds: ['existing', file.id],
    files: [new Blob(['clip'], { type: 'video/mp4' })],
  });
  expect(post.attachments).toMatchObject([
    { id: 'existing', order: 0 },
    { ...file, type: 'image', order: 1 },
    { type: 'video', size: 4, order: 2 },
  ]);
  expect((await bob.posts.get(post.id)).attachments).toEqual(post.attachments);
  expect(server.snapshot().posts[0]?.attachments).toEqual(post.attachments);
  expect(
    server.requests.every((request) => new URL(request.url).hostname === 'mock.itd.test'),
  ).toBe(true);
});

it('возвращает стабильные ссылки для одинаковых ID и разные для разных ID', async () => {
  const { alice } = setup();
  const attachmentIds = ['a/b', 'a%2Fb'];
  const post = await alice.posts.create({ attachmentIds });
  const comment = await alice.posts.comment(post.id, { attachmentIds });
  const urls = post.attachments.map(({ url }) => url);
  expect(urls).toEqual([
    'https://mock.itd.test/files/a%2Fb',
    'https://mock.itd.test/files/a%252Fb',
  ]);
  expect(comment.attachments?.map(({ url }) => url)).toEqual(urls);
});

it('не занимает ID готовых вложений при обычной и частичной загрузке', async () => {
  const { server, alice } = setup();
  const { id } = await alice.users.me();
  const seed = {
    users: [{ id, username: 'alice' }, { id: BOB }],
    chats: [
      {
        participants: [{ userId: id }, { userId: BOB }] as const,
        messages: [
          { senderId: id, text: '', attachments: [{ fileId: 'mock-file-2', url: '/old' }] },
        ],
      },
    ],
  };
  server.reset(seed);
  await alice.posts.create({ attachmentIds: ['mock-file-1'] });
  expect((await alice.files.upload(image)).id).toBe('mock-file-3');
  expect((await alice.chats.uploadFile(image)).fileId).toBe('mock-file-4');
  server.reset();
  expect((await alice.files.upload(image)).id).toBe('mock-file-1');
  expect((await alice.chats.uploadFile(image)).fileId).toBe('mock-file-3');
});

it('возвращает вложения комментариев и ответов при повторном чтении', async () => {
  const { alice, bob } = setup();
  const post = await alice.posts.create({ content: 'Пост' });
  const comment = await bob.posts.comment(post.id, { files: [image] });
  const reply = await alice.comments.reply(comment.id, {
    files: [new Blob(['voice'], { type: 'audio/ogg' })],
  });
  expect(comment.attachments).toMatchObject([{ type: 'image', size: 3 }]);
  expect(reply.attachments).toMatchObject([{ type: 'audio', mimeType: 'audio/ogg', size: 5 }]);
  expect((await alice.posts.comments(post.id)).items[0]?.attachments).toEqual(comment.attachments);
  expect((await bob.comments.replies(comment.id)).items[0]?.attachments).toEqual(reply.attachments);
});

it('удаляет загрузку только у владельца и очищает её при сбросе', async () => {
  const { alice, bob, server } = setup();
  const file = await alice.files.upload(image);
  await expect(bob.files.remove(file.id)).rejects.toMatchObject({ status: 403 });
  await alice.files.remove(file.id);
  await expect(alice.posts.create({ attachmentIds: [file.id] })).rejects.toMatchObject({
    status: 404,
  });
  expect(server.snapshot().posts).toEqual([]);
  server.reset();
  await expect(alice.files.remove(file.id)).rejects.toMatchObject({ status: 404 });
  expect(await alice.files.upload(image)).toEqual(file);
});

it('передаёт файл без текста и сохраняет вложения при правке и пересылке', async () => {
  const { alice, bob, server } = setup();
  const { chatId, messageId, attachments } = await alice.chats.sendMessageToUser(BOB, {
    text: '',
    files: [image],
  });
  expect(attachments).toMatchObject([
    { fileId: expect.any(String), mime: 'image/png', sizePlain: 3, url: expect.any(String) },
  ]);
  const file = attachments?.[0];
  if (!file) throw new Error('Вложение не получено');
  expect(await bob.chats.fileLinks(chatId, [file.fileId, 'other'])).toMatchObject([
    { fileId: file.fileId, url: file.url },
  ]);
  expect((await bob.chats.messages(chatId)).messages[0]?.attachments).toEqual(attachments);
  await expect(
    alice.chats.editMessage(chatId, messageId, { text: '', attachmentIds: [] }),
  ).rejects.toMatchObject({ status: 400 });
  expect((await alice.chats.editMessage(chatId, messageId, { text: '' })).attachments).toEqual(
    attachments,
  );
  expect(
    (await alice.chats.editMessage(chatId, messageId, { text: 'Подпись' })).attachments,
  ).toEqual(attachments);
  await bob.chats.forwardMessages(chatId, { sourceChatId: chatId, messageIds: [messageId] });
  expect(server.snapshot().chats[0]?.messages[1]?.attachments).toEqual(attachments);
  expect(
    (await alice.chats.editMessage(chatId, messageId, { text: 'Без файла', attachmentIds: [] }))
      .attachments,
  ).toEqual([]);
  expect((await bob.chats.messages(chatId)).messages[1]?.attachments).toEqual([]);
});

it('обновляет доступ к ссылке после правки и удаления сообщения у получателя', async () => {
  const { alice, bob } = setup();
  const { chatId, messageId } = await alice.chats.sendMessageToUser(BOB, { text: 'Фото' });
  const attachmentIds = ['shared'];
  await alice.chats.editMessage(chatId, messageId, { text: 'Фото', attachmentIds });
  const links = await bob.chats.fileLinks(chatId, attachmentIds);
  expect(links).toMatchObject([{ fileId: 'shared' }]);
  await bob.chats.deleteMessagesForMe(chatId, [messageId]);
  expect(await bob.chats.fileLinks(chatId, attachmentIds)).toEqual([]);
  expect(await alice.chats.fileLinks(chatId, attachmentIds)).toEqual(links);
  await alice.chats.editMessage(chatId, messageId, { text: 'Фото', attachmentIds: [] });
  expect(await alice.chats.fileLinks(chatId, attachmentIds)).toEqual([]);
});

it('проверяет размер загрузки мессенджера по всем частям и возвращает метаданные', async () => {
  const { alice, server } = setup();
  const size = 5 * 1024 * 1024 + 1;
  const { fileId, sizeCipher } = await alice.chats.uploadFile(new Uint8Array(size), {
    filename: 'photo.jpg',
    contentType: 'image/jpeg',
    width: 320,
    height: 240,
  });
  expect(sizeCipher).toBe(size);
  expect(server.requests.filter((request) => request.path.includes('/part/'))).toHaveLength(2);
  const sent = await alice.chats.sendMessageToUser(BOB, { text: '', attachmentIds: [fileId] });
  expect(sent.attachments).toMatchObject([
    { fileId, sizePlain: size, mime: 'image/jpeg', width: 320, height: 240, filename: 'photo.jpg' },
  ]);
});
