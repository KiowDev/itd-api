import {
  ChatActionType,
  ChatMediaCategory,
  type ChatReaction,
  type ChatTextEntity,
  type ForwardChatMessagesInput,
  type SetChatReactionsInput,
} from 'itd-api';
import type { FileService } from '../files/files.service.js';
import { MockDomainError } from '../shared/domain.errors.js';
import { attachmentIds, idList, isRecord, stringField } from '../shared/request.utils.js';
import type { MessageContent, NewMessage } from './chats.types.js';
import { requireContent } from './chats.utils.js';

/** JSON-объект до проверки полей запроса. */
type Body = Record<string, unknown>;

/** Категория обязательна, ноль обозначает фото и видео. */
export function mediaCategory(value: string | null): ChatMediaCategory {
  const category = Object.values(ChatMediaCategory).find((item) => String(item) === value);
  if (category === undefined) throw MockDomainError.validation('Неизвестная категория вложений');
  return category;
}

/** Проверяет непустую строку, сохраняя исходные пробелы. */
export function requiredField(body: Body, key: string): string {
  const value = stringField(body, key);
  if (!value?.trim()) throw MockDomainError.validation(`${key}: ожидается непустая строка`);
  return value;
}

/** Принимает только логическое значение без преобразования строк и чисел. */
export function flag(body: Body, key: string): boolean {
  const value = body[key];
  if (typeof value !== 'boolean') throw MockDomainError.validation(`${key}: ожидается boolean`);
  return value;
}

/** Читает координаты разметки и преобразует поля карточек в формат SDK. */
function entity(value: unknown): ChatTextEntity {
  if (!isRecord(value)) throw MockDomainError.validation('Некорректная разметка сообщения');
  const result: ChatTextEntity = { type: requiredField(value, 'type') };
  for (const key of ['offset', 'length'] as const) {
    const field = value[key];
    if (field === undefined) continue;
    if (typeof field !== 'number' || !Number.isInteger(field) || field < 0) {
      throw MockDomainError.validation(`Некорректное поле разметки ${key}`);
    }
    result[key] = field;
  }
  if ('post_id' in value) result.postId = requiredField(value, 'post_id');
  if ('sticker_id' in value) result.stickerId = requiredField(value, 'sticker_id');
  if ('url' in value) result.url = requiredField(value, 'url');
  return result;
}

/** Различает пропущенные списки и явную очистку разметки или вложений. */
export function content(body: Body, files: FileService): MessageContent {
  if (body.entities !== undefined && !Array.isArray(body.entities)) {
    throw MockDomainError.validation('entities: ожидается массив');
  }
  const result: MessageContent = { text: stringField(body, 'text') ?? '' };
  if (body.entities) result.entities = body.entities.map(entity);
  if (body.attachments !== undefined) {
    result.attachments = files.chatAttachments(attachmentIds(body.attachments));
  }
  return result;
}

/** Дополняет содержимое данными ответа и клиентским ID для повторной отправки. */
export function messageInput(body: Body, files: FileService): NewMessage {
  const input: NewMessage = content(body, files);
  requireContent(input);
  if (body.reply_to_id != null) input.replyToId = requiredField(body, 'reply_to_id');
  if (body.client_message_id != null) {
    input.clientMessageId = requiredField(body, 'client_message_id');
  }
  return input;
}

/** Непустой список идентификаторов в порядке запроса. */
export function requiredIds(body: Body, key: string): string[] {
  const ids = idList(body, key);
  if (!ids.length) {
    throw MockDomainError.validation(`${key}: ожидается непустой список ID`);
  }
  return ids;
}

/** Сопоставляет исходным сообщениям клиентские ID их копий. */
export function forwardInput(body: Body): ForwardChatMessagesInput {
  const sourceChatId = requiredField(body, 'source_chat_id');
  const ids = requiredIds(body, 'message_ids');
  const clients = body.client_message_ids;
  if (clients === undefined) return { sourceChatId, messageIds: ids };
  if (!isRecord(clients)) throw MockDomainError.validation('client_message_ids: ожидается объект');
  const clientMessageIds = Object.fromEntries(
    Object.keys(clients).map((id) => [id, requiredField(clients, id)]),
  );
  return { sourceChatId, messageIds: ids, clientMessageIds };
}

/** Разбирает эмодзи или ссылку на файл пользовательской реакции. */
function reaction(value: unknown): ChatReaction {
  if (isRecord(value)) {
    if (value.type === 'emoji') return { type: 'emoji', emoji: requiredField(value, 'emoji') };
    if (value.type === 'custom') return { type: 'custom', fileId: requiredField(value, 'file_id') };
  }
  throw MockDomainError.validation('Некорректная реакция');
}

/** Читает новый выбор, ожидаемую версию и ID операции замены реакций. */
export function reactionInput(body: Body): SetChatReactionsInput {
  if (!Array.isArray(body.reactions)) {
    throw MockDomainError.validation('reactions: ожидается массив');
  }
  return {
    reactions: body.reactions.map(reaction),
    expectedVersion: requiredField(body, 'expected_version'),
    operationId: requiredField(body, 'operation_id'),
  };
}

/** Доля загрузки допустима только для действий передачи файла. */
export function chatAction(body: Body) {
  const action = Object.values(ChatActionType).find((type) => type === body.type);
  if (!action) throw MockDomainError.validation('Неизвестное действие пользователя');
  const { progress } = body;
  if (
    progress !== undefined &&
    (!action.startsWith('upload_') ||
      typeof progress !== 'number' ||
      !Number.isFinite(progress) ||
      progress < 0 ||
      progress > 1)
  ) {
    throw MockDomainError.validation('Для загрузки ожидается progress от 0 до 1');
  }
  return { action, progress };
}
