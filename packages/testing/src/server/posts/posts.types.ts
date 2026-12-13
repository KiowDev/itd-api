import type { Attachment, CreatePollInput, Poll, Post, PostUpdateResult, Span } from 'itd-api';
import type { CursorPagination } from '../shared/pagination.types.js';

/** Счётчики вариантов и один набор выбранных ID на каждого участника. @internal */
export interface PollRecord extends Pick<Poll, 'id' | 'question' | 'multipleChoice' | 'options'> {
  votes: Map<string, string[]>;
}

/** Пост в хранилище mock-server. @internal */
export interface PostRecord {
  id: string;
  authorId: string;
  content: string;
  spans: Span[];
  attachments: Attachment[];
  poll?: PollRecord;
  /** Пост, который репостнули: непосредственный родитель, а не начало цепочки. */
  originalPostId: string | null;
  wallRecipientId: string | null;
  createdAt: string;
  editedAt: string | null;
  likedBy: Set<string>;
  deleted: boolean;
}

/** Данные нового поста. @internal */
export interface NewPost {
  content: string;
  spans: Span[];
  attachments?: Attachment[];
  poll?: CreatePollInput;
  wallRecipientId: string | null;
}

/** Изменение поста. Новый текст без разметки сбрасывает прежнюю разметку. @internal */
export interface PostEdit {
  content?: string | undefined;
  spans?: Span[] | undefined;
}

/** Ответ на редактирование поста в форме API: время правки в `updatedAt`. @internal */
export interface PostUpdateResponse extends Omit<PostUpdateResult, 'editedAt'> {
  updatedAt: string;
}

/** Курсорная страница постов в форме ответа API. @internal */
export interface PostPage {
  posts: Post[];
  pagination: CursorPagination;
}
