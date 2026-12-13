import { type CreatePollInput, ItdConfigError, type Poll, poll } from 'itd-api';
import { MockDomainError } from '../shared/domain.errors.js';
import { isRecord } from '../shared/request.utils.js';
import type { PollRecord, PostRecord } from './posts.types.js';

/** Применяет к seed и телу запроса те же ограничения, что и публичный билдер SDK. */
export function pollInput(value: unknown): CreatePollInput {
  if (
    !isRecord(value) ||
    typeof value.question !== 'string' ||
    !Array.isArray(value.options) ||
    typeof value.multipleChoice !== 'boolean'
  ) {
    throw MockDomainError.validation('Некорректный опрос');
  }
  const texts = value.options.map((item) =>
    isRecord(item) && typeof item.text === 'string' ? item.text : '',
  );
  try {
    return poll(value.question)
      .options(...texts)
      .multipleChoice(value.multipleChoice)
      .build();
  } catch (error) {
    if (error instanceof ItdConfigError) throw MockDomainError.validation(error.message);
    throw error;
  }
}

/** Идентификаторы вариантов привязаны к посту и позиции, поэтому воспроизводимы после reset(). */
export function createPoll(postId: string, input: CreatePollInput): PollRecord {
  const id = `poll-${postId}`;
  return {
    id,
    question: input.question,
    multipleChoice: input.multipleChoice ?? false,
    options: input.options.map(({ text }, position) => ({
      id: `${id}-option-${position + 1}`,
      text,
      position,
      votesCount: 0,
    })),
    votes: new Map(),
  };
}

/** Повторное голосование заменяет выбор участника после проверки всех вариантов. */
export function vote(post: PostRecord, userId: string, ids: string[]): void {
  const poll = post.poll;
  if (!poll) throw MockDomainError.notFound('Опрос не найден');
  const selected = new Set(ids);
  if (
    !ids.length ||
    selected.size !== ids.length ||
    (!poll.multipleChoice && ids.length > 1) ||
    ids.some((id) => !poll.options.some((option) => option.id === id))
  ) {
    throw MockDomainError.validation('Некорректный выбор вариантов опроса');
  }
  const previous = poll.votes.get(userId);
  for (const option of poll.options) {
    if (previous?.includes(option.id)) option.votesCount--;
    if (selected.has(option.id)) option.votesCount++;
  }
  poll.votes.set(userId, ids);
}

/** В итогах каждый пользователь учитывается один раз независимо от числа выбранных вариантов. */
export function pollResult(post: PostRecord, viewerId: string): Poll {
  const poll = post.poll;
  if (!poll) throw MockDomainError.notFound('Опрос не найден');
  const selected = poll.votes.get(viewerId);
  return {
    id: poll.id,
    postId: post.id,
    createdAt: post.createdAt,
    question: poll.question,
    multipleChoice: poll.multipleChoice,
    options: poll.options,
    totalVotes: poll.votes.size,
    hasVoted: !!selected,
    votedOptionIds: selected ?? [],
  };
}
