import { type Attachment, AttachmentType, type ChatAttachment, type UploadedFile } from 'itd-api';
import { MockDomainError } from '../shared/domain.errors.js';
import type { MockStore } from '../store/mock.store.js';
import type { ChatUpload } from './files.types.js';

/** Один ID даёт одинаковую ссылку во всех ресурсах сервера. */
function fileUrl(id: string): string {
  return `https://mock.itd.test/files/${encodeURIComponent(id)}`;
}

/** Приводит метаданные файла к формату обычной загрузки. */
function uploaded({ fileId, url, filename, mime, sizePlain }: ChatAttachment): UploadedFile {
  return {
    id: fileId,
    url,
    ...(filename != null && { filename }),
    ...(mime != null && { mimeType: mime }),
    ...(sizePlain != null && { size: sizePlain }),
  };
}

/** Хранит метаданные загрузок без сетевых запросов и копий содержимого файлов. @internal */
export class FileService {
  readonly #store: MockStore;

  constructor(store: MockStore) {
    this.#store = store;
  }

  /** Загруженные и переданные напрямую ID можно смешивать в одном списке. */
  #resolve(fileId: string): ChatAttachment {
    const record = this.#store.files.get(fileId);
    if (record?.deleted) throw MockDomainError.notFound('Файл удалён');
    if (record) return record.attachment;
    this.#store.reserveFileId(fileId);
    return { fileId, url: fileUrl(fileId) };
  }

  /** Сохраняет порядок вложений поста или комментария. */
  attachments(ids: readonly string[]): Attachment[] {
    return ids.map((id, order) => {
      const file = uploaded(this.#resolve(id));
      const type = file.mimeType?.startsWith('video/')
        ? AttachmentType.Video
        : file.mimeType?.startsWith('audio/')
          ? AttachmentType.Audio
          : AttachmentType.Image;
      return { ...file, type, order };
    });
  }

  /** В мессенджере поля размера и MIME отличаются от полей вложений поста. */
  chatAttachments(ids: readonly string[]): ChatAttachment[] {
    return ids.map((id) => this.#resolve(id));
  }

  /** Генерирует одну ссылку на загрузку, общую для всех последующих чтений. */
  #save(ownerId: string, metadata: Omit<ChatAttachment, 'fileId' | 'url'>): ChatAttachment {
    const fileId = this.#store.nextFileId();
    const attachment = { ...metadata, fileId, url: fileUrl(fileId) };
    this.#store.files.set(fileId, { ownerId, attachment, deleted: false });
    return attachment;
  }

  /** Сохраняет имя, MIME и размер из multipart-формы. */
  upload(ownerId: string, file: File): UploadedFile {
    return uploaded(
      this.#save(ownerId, { filename: file.name, mime: file.type, sizePlain: file.size }),
    );
  }

  /** Запрещает повторное использование удалённого файла, сохраняя опубликованные вложения. */
  remove(ownerId: string, id: string): void {
    const record = this.#store.files.get(id);
    if (!record || record.deleted) throw MockDomainError.notFound('Файл не найден');
    if (record.ownerId !== ownerId) {
      throw MockDomainError.forbidden('Файл принадлежит другому пользователю');
    }
    record.deleted = true;
  }

  /** Открывает загрузку с известным размером и числом частей. */
  start(ownerId: string, mime: string, size: number, totalParts: number): string {
    const id = this.#store.nextUploadId();
    this.#store.chatUploads.set(id, { ownerId, mime, size, totalParts, parts: new Map() });
    return id;
  }

  /** Части и завершение загрузки доступны только её инициатору. */
  #pending(ownerId: string, id: string): ChatUpload {
    const upload = this.#store.chatUploads.get(id);
    if (upload?.ownerId !== ownerId) throw MockDomainError.notFound('Загрузка не найдена');
    return upload;
  }

  /** Повторная передача части заменяет её размер. */
  part(ownerId: string, id: string, index: number, size: number): void {
    const upload = this.#pending(ownerId, id);
    if (!Number.isInteger(index) || index < 0 || index >= upload.totalParts || !size) {
      throw MockDomainError.validation('Некорректная часть файла');
    }
    upload.parts.set(index, size);
  }

  /** Выдаёт ID файла после получения всех частей заявленного размера. */
  finish(
    ownerId: string,
    id: string,
    metadata: Pick<
      ChatAttachment,
      'filename' | 'width' | 'height' | 'durationMs' | 'waveform' | 'thumbhash'
    >,
  ) {
    const { parts, totalParts, size, mime } = this.#pending(ownerId, id);
    if (parts.size !== totalParts || [...parts.values()].reduce((sum, n) => sum + n, 0) !== size) {
      throw MockDomainError.validation('Файл загружен не полностью');
    }
    const { fileId } = this.#save(ownerId, { ...metadata, mime, sizePlain: size });
    this.#store.chatUploads.delete(id);
    return { fileId, sizeCipher: size };
  }
}
