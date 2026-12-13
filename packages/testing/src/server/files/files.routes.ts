import { HttpMethod } from '../../http/http.constants.js';
import { emptyResponse, jsonResponse } from '../../http/responses.utils.js';
import { MockDomainError } from '../shared/domain.errors.js';
import { objectBody, stringField } from '../shared/request.utils.js';
import type { MockRouteContext } from '../shared/route.types.js';

const UPLOAD = '/api/v1/messenger/media/upload';

/** Размер файла и число частей передаются целыми положительными числами. */
function positive(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw MockDomainError.validation('Ожидается положительное целое число');
  }
  return value;
}

/** Обычная multipart-загрузка и загрузка мессенджера по частям. */
export function registerFileRoutes({
  services: { files },
  route,
  requireAuth,
}: MockRouteContext): void {
  route(
    HttpMethod.Post,
    '/api/files/upload',
    requireAuth(({ formData }, { profile }) => {
      const file = formData?.get('file');
      if (!file || typeof file === 'string') throw MockDomainError.validation('Ожидается файл');
      return jsonResponse(files.upload(profile.id, file));
    }),
  );
  route(
    HttpMethod.Delete,
    '/api/files/:fileId',
    requireAuth(({ params }, { profile }) => {
      files.remove(profile.id, params.fileId ?? '');
      return emptyResponse();
    }),
  );
  route(
    HttpMethod.Post,
    `${UPLOAD}/init`,
    requireAuth((request, { profile }) => {
      const body = objectBody(request);
      const mime = stringField(body, 'mime') ?? 'application/octet-stream';
      return jsonResponse({
        uploadId: files.start(profile.id, mime, positive(body.size), positive(body.totalParts)),
      });
    }),
  );
  route(
    HttpMethod.Put,
    `${UPLOAD}/:uploadId/part/:index`,
    requireAuth(({ params, bytes }, { profile }) => {
      files.part(profile.id, params.uploadId ?? '', Number(params.index), bytes?.byteLength ?? 0);
      return emptyResponse();
    }),
  );
  route(
    HttpMethod.Post,
    `${UPLOAD}/:uploadId/finalize`,
    requireAuth((request, { profile }) => {
      const body = objectBody(request);
      return jsonResponse(
        files.finish(profile.id, request.params.uploadId ?? '', {
          filename: stringField(body, 'filename') ?? null,
          width: body.width == null ? null : positive(body.width),
          height: body.height == null ? null : positive(body.height),
          durationMs: body.durationMs == null ? null : positive(body.durationMs),
          waveform: stringField(body, 'waveform') ?? null,
          thumbhash: stringField(body, 'thumbhash') ?? null,
        }),
      );
    }),
  );
}
