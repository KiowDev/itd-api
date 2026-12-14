import type { ChatAttachment, ChatReaction, ChatTextEntity } from 'itd-api';

/** Настройки и позиция чтения одного участника диалога. */
export interface MockChatParticipantSeed {
  userId: string;
  readMessageId?: string | null;
  isPinned?: boolean;
  isMuted?: boolean;
  markedUnread?: boolean;
  isRequest?: boolean;
}

/** Сообщение в начальной истории. Ответ ссылается на более раннее сообщение этого диалога. */
export interface MockChatMessageSeed {
  id?: string;
  senderId: string;
  text: string;
  createdAt?: string;
  entities?: readonly ChatTextEntity[];
  attachments?: readonly ChatAttachment[];
  replyToId?: string | null;
  clientMessageId?: string;
  /** Выбранные реакции по ID участника. */
  reactions?: Readonly<Record<string, readonly ChatReaction[]>>;
  /** ID участников, прослушавших голосовую запись. */
  heardBy?: readonly string[];
}

/** Личный диалог. Сообщения задаются от старых к новым. */
export interface MockChatSeed {
  id?: string;
  participants: readonly [MockChatParticipantSeed, MockChatParticipantSeed];
  messages?: readonly MockChatMessageSeed[];
}

/** Настройки участника в снимке сервера. */
export type MockChatParticipantSnapshot = Readonly<Required<MockChatParticipantSeed>> & {
  /** Участник удалил диалог у себя. */
  readonly deleted: boolean;
};

/** Сообщение в снимке сервера, включая данные о пересылке и видимости. */
export interface MockChatMessageSnapshot {
  readonly id: string;
  readonly senderId: string;
  readonly text: string;
  readonly createdAt: string;
  readonly editedAt: string | null;
  readonly entities: readonly Readonly<ChatTextEntity>[];
  readonly attachments: readonly Readonly<ChatAttachment>[];
  readonly replyToId: string | null;
  readonly clientMessageId: string | undefined;
  readonly forwardedFrom: Readonly<ForwardSource> | null;
  readonly hiddenFor: readonly string[];
  /** Отметки прослушивания по ID участника. */
  readonly heardBy: readonly string[];
  readonly reactions: Readonly<Record<string, readonly Readonly<ChatReaction>[]>>;
  readonly reactionVersion: string;
}

/** Диалог в снимке сервера. Порядок сообщений совпадает с порядком в seed. */
export interface MockChatSnapshot {
  readonly id: string;
  readonly participants: readonly [MockChatParticipantSnapshot, MockChatParticipantSnapshot];
  readonly messages: readonly MockChatMessageSnapshot[];
}

/** Личные настройки и видимость диалога для одного пользователя. @internal */
export interface ChatParticipant extends Required<MockChatParticipantSeed> {
  deleted: boolean;
}

/** Диалог с общей историей и индексами для пагинации и повторных отправок. @internal */
export interface ChatRecord {
  id: string;
  participants: [ChatParticipant, ChatParticipant];
  /** Порядок вставки определяет историю и при одинаковом времени отправки. */
  messages: ChatMessageRecord[];
  /** Только сообщения с вложениями, общие для обоих участников. */
  withAttachments: Set<ChatMessageRecord>;
  /** Последняя позиция чтения, переданная собеседнику до возможной блокировки. */
  readReceipts: Map<string, string>;
  activity: Map<string, ChatActivity>;
  positions: Map<string, number>;
  clientMessages: Map<string, ChatMessageRecord>;
}

/** Последнее видимое сообщение и число непрочитанных входящих одного участника. @internal */
export interface ChatActivity {
  latest: ChatMessageRecord | undefined;
  unread: number;
}

/** Ссылка на исходное сообщение и его автора, сохраняемая при пересылке. @inline */
export interface ForwardSource {
  chatId: string;
  messageId: string;
  senderId: string;
}

/** Редактируемая часть сообщения. Пропущенные списки сохраняют прежние значения. @internal */
export type MessageContent = Pick<MockChatMessageSeed, 'text' | 'entities' | 'attachments'>;

/** Содержимое и идентификаторы для отправки сообщения. @internal */
export type NewMessage = MessageContent &
  Pick<MockChatMessageSeed, 'replyToId' | 'clientMessageId'>;

/** Сообщение в общей истории диалога. Видимость и реакции зависят от участника. @internal */
export interface ChatMessageRecord {
  id: string;
  senderId: string;
  text: string;
  createdAt: string;
  editedAt: string | null;
  entities: readonly ChatTextEntity[];
  attachments: readonly ChatAttachment[];
  replyToId: string | null;
  clientMessageId: string | undefined;
  forwardedFrom: ForwardSource | null;
  /** Участники, для которых сообщение скрыто. */
  hiddenFor?: Set<string>;
  /** Создаётся при первом прослушивании голосового сообщения. */
  heardBy?: Set<string>;
  reactions?: Map<string, readonly ChatReaction[]>;
  reactionVersion: number;
  /** Уже применённые операции замены реакций по ID участника. */
  reactionOperations?: Map<string, Set<string>>;
}

/** Проверенный доступ к диалогу от лица одного участника. */
export interface ChatView {
  chat: ChatRecord;
  self: ChatParticipant;
  other: ChatParticipant;
}
