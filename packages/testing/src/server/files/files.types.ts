import type { ChatAttachment } from 'itd-api';

/** Метаданные загруженного файла. Вложения сохраняют свою копию после публикации. @internal */
export interface FileRecord {
  ownerId: string;
  attachment: ChatAttachment;
  deleted: boolean;
}

/** Незавершённая загрузка мессенджера. Для проверки полноты достаточно размеров частей. @internal */
export interface ChatUpload {
  ownerId: string;
  mime: string;
  size: number;
  totalParts: number;
  parts: Map<number, number>;
}
