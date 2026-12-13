import { ItdClient } from 'itd-api';
import { describe, expect, it } from 'vitest';
import { createMockServer } from '../../../src/index.js';
import { ALICE, BOB, CAROL } from '../test-server.utils.js';

describe('createMockServer: комментарии', () => {
  it('сохраняет готовые ID вложений комментария и ответа без предварительной загрузки', async () => {
    const server = createMockServer({
      seed: {
        users: [{ id: ALICE }, { id: BOB }],
        posts: [{ id: 'post', authorId: BOB }],
        comments: [{ id: 'root', authorId: BOB, postId: 'post' }],
      },
    });
    const client = new ItdClient(server.clientOptions({ as: ALICE }));
    const input = { content: 'Файл', attachmentIds: ['file'] };
    const comment = await client.posts.comment('post', input);
    const reply = await client.comments.reply('root', input);
    expect(comment.attachments).toMatchObject([
      { id: 'file', type: 'image', url: expect.any(String) },
    ]);
    expect(reply.attachments).toEqual(comment.attachments);
    expect((await client.comments.replies('root')).items[0]?.attachments).toEqual(
      reply.attachments,
    );
    await client.close();
  });

  it('отправляет уведомление адресату ответа', async () => {
    const server = createMockServer({
      seed: {
        users: [
          { id: ALICE, username: 'alice' },
          { id: BOB, username: 'bob' },
          { id: CAROL, username: 'carol' },
        ],
        posts: [{ id: 'post-1', authorId: ALICE }],
        comments: [{ id: 'comment-1', postId: 'post-1', authorId: ALICE }],
      },
    });
    const alice = new ItdClient(server.clientOptions({ as: 'alice' }));
    const bob = new ItdClient(server.clientOptions({ as: 'bob' }));
    const carol = new ItdClient(server.clientOptions({ as: 'carol' }));

    await carol.comments.reply('comment-1', (comment) =>
      comment.content('Ответ Бобу').replyTo(BOB),
    );

    expect(await bob.notifications.count()).toBe(1);
    expect(await alice.notifications.count()).toBe(0);

    await carol.comments.reply('comment-1', 'Ответ Алисе');

    expect(await alice.notifications.count()).toBe(1);
  });

  it('отдаёт настоящий признак верификации автора комментария', async () => {
    const server = createMockServer({
      seed: {
        users: [
          { id: ALICE, username: 'alice', verified: true },
          { id: BOB, username: 'bob' },
        ],
        posts: [{ id: 'post-1', authorId: BOB }],
        comments: [{ id: 'comment-1', postId: 'post-1', authorId: ALICE }],
      },
    });
    const bob = new ItdClient(server.clientOptions({ as: 'bob' }));

    const [comment] = (await bob.posts.comments('post-1')).items;
    expect(comment?.author).toMatchObject({ id: ALICE, verified: true });
  });

  it('ставит ответ на ответ в ветку комментария первого уровня', async () => {
    const server = createMockServer({
      seed: {
        users: [
          { id: ALICE, username: 'alice' },
          { id: BOB, username: 'bob' },
          { id: CAROL, username: 'carol' },
        ],
        posts: [{ id: 'post-1', authorId: ALICE }],
        comments: [{ id: 'root', postId: 'post-1', authorId: ALICE }],
      },
    });
    const bob = new ItdClient(server.clientOptions({ as: 'bob' }));
    const carol = new ItdClient(server.clientOptions({ as: 'carol' }));

    const first = await bob.comments.reply('root', 'первый');
    const second = await carol.comments.reply(first.id, 'ответ на ответ');

    expect(second.replyTo).toMatchObject({ id: BOB });
    expect((await bob.comments.replies('root')).items.map((c) => c.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect((await bob.posts.comments('post-1')).items[0]?.repliesCount).toBe(2);
    expect(await bob.notifications.count()).toBe(1);
  });
});
