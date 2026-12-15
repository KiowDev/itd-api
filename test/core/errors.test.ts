import { describe, expect, it } from 'vitest';
import {
  createApiError,
  getRequestId,
  parseErrorBody,
  parseRetryAfter,
  readRateLimit,
} from '../../src/core/error-factory.js';
import {
  ItdApiError,
  ItdAuthError,
  ItdConflictError,
  ItdFileError,
  ItdFileErrorReason,
  ItdForbiddenError,
  ItdNotFoundError,
  ItdPhoneVerificationError,
  ItdRateLimitError,
  ItdServerError,
  ItdStateError,
  ItdValidationError,
  isItdApiError,
  isItdAuthError,
  isItdError,
  isItdFileError,
  isItdStateError,
  isItdValidationError,
  RateLimitErrorScope,
} from '../../src/core/errors.js';
import { ItdErrorCode } from '../../src/types/enums.js';

const ctx = { method: 'POST', path: '/api/posts', status: 400 };

describe('isItdFileError', () => {
  it('распознаёт ошибку источника файла по kind', () => {
    const error = new ItdFileError('источник недоступен', {
      reason: ItdFileErrorReason.Network,
      retryable: true,
    });

    expect(isItdFileError(error)).toBe(true);
    expect(isItdFileError(new Error('источник недоступен'))).toBe(false);
  });
});

describe('ItdStateError', () => {
  it('имеет отдельную категорию и распознаётся без instanceof', () => {
    const error = new ItdStateError('клиент уже освобождён');
    const copy = Object.assign(Object.create(Object.getPrototypeOf({})), error);

    expect(error.kind).toBe('state');
    expect(isItdStateError(error)).toBe(true);
    expect(isItdStateError(copy)).toBe(true);
    expect(isItdApiError(error)).toBe(false);
  });
});

describe('parseErrorBody', () => {
  it('разбирает форму с обёрткой error', () => {
    const parsed = parseErrorBody(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Проверьте поля',
          detail: 'подробности',
          title: 'Ошибка',
          errors: { email: ['уже занят'] },
        },
      },
      400,
    );

    expect(parsed.code).toBe('VALIDATION_ERROR');
    expect(parsed.message).toBe('Проверьте поля');
    expect(parsed.detail).toBe('подробности');
    expect(parsed.title).toBe('Ошибка');
    expect(parsed.fieldErrors).toEqual({ email: ['уже занят'] });
  });

  it('разбирает плоскую форму с violations', () => {
    const parsed = parseErrorBody(
      {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте поля',
        violations: [
          { field: 'email', message: 'некорректный адрес' },
          { field: 'email', message: 'уже занят' },
          { field: 'password', message: 'слишком короткий' },
        ],
      },
      422,
    );

    expect(parsed.fieldErrors).toEqual({
      email: ['некорректный адрес', 'уже занят'],
      password: ['слишком короткий'],
    });
  });

  it('принимает errors со строкой вместо массива', () => {
    const parsed = parseErrorBody({ errors: { username: 'занято' } }, 400);
    expect(parsed.fieldErrors).toEqual({ username: ['занято'] });
  });

  it('переживает не-JSON тело от прокси', () => {
    const parsed = parseErrorBody('<html>502 Bad Gateway</html>', 502, 'Bad Gateway');
    expect(parsed.code).toBe('UNKNOWN_ERROR');
    expect(parsed.message).toBe('<html>502 Bad Gateway</html>');
  });

  it('распознаёт машинный код в текстовом теле', () => {
    const parsed = parseErrorBody('  NOT_FOUND\n', 404, 'Not Found');

    expect(parsed.code).toBe('NOT_FOUND');
    expect(parsed.message).toBe('NOT_FOUND');
  });

  it('не принимает обычный текст за машинный код', () => {
    const parsed = parseErrorBody('Not found', 404, 'Not Found');

    expect(parsed.code).toBe('UNKNOWN_ERROR');
    expect(parsed.message).toBe('Not found');
  });

  it('понимает форму, которой отвечает сервер на неверный токен', () => {
    // Реальный ответ 401: поле error — строка, а не объект.
    const parsed = parseErrorBody({ error: 'Invalid token' }, 401);

    expect(parsed.message).toBe('Invalid token');
  });

  it('понимает форму отказа проверки параметров', () => {
    // Реальный ответ 422: ни кода, ни текста — только тип и место.
    const parsed = parseErrorBody({ type: 'validation', on: 'query', found: {} }, 422);

    expect(parsed.code).toBe('VALIDATION_ERROR');
    expect(parsed.message).toMatch(/query/);
  });

  it('переживает пустое тело', () => {
    const parsed = parseErrorBody(undefined, 500, 'Internal Server Error');
    expect(parsed.code).toBe('UNKNOWN_ERROR');
    expect(parsed.message).toBe('HTTP 500 Internal Server Error');
    expect(parsed.fieldErrors).toEqual({});
  });

  it('берёт message из detail, если message нет', () => {
    const parsed = parseErrorBody({ code: 'BAD_REQUEST', detail: 'так нельзя' }, 400);
    expect(parsed.message).toBe('так нельзя');
  });
});

describe('createApiError', () => {
  it('сохраняет новый код зарезервированного username', () => {
    const error = createApiError({
      ...ctx,
      status: 409,
      body: {
        code: 'PROFILE_USERNAME_RESERVED',
        message: 'This username is reserved by the system',
      },
    });

    expect(error.code).toBe(ItdErrorCode.PROFILE_USERNAME_RESERVED);
    expect(error.hasCode(ItdErrorCode.PROFILE_USERNAME_RESERVED)).toBe(true);
  });

  it('выбирает класс по коду, а не по статусу', () => {
    // VALIDATION_ERROR со статусом 400 — всё равно ошибка валидации
    const error = createApiError({ ...ctx, body: { code: 'VALIDATION_ERROR', message: 'нет' } });
    expect(error).toBeInstanceOf(ItdValidationError);
  });

  it.each([
    [401, ItdAuthError],
    [403, ItdForbiddenError],
    [404, ItdNotFoundError],
    [409, ItdConflictError],
    [422, ItdValidationError],
    [429, ItdRateLimitError],
    [500, ItdServerError],
    [503, ItdServerError],
  ])('статус %i → %s', (status, expected) => {
    const error = createApiError({ ...ctx, status, body: {} });
    expect(error).toBeInstanceOf(expected);
  });

  it('распознаёт код NOT_FOUND, которым отвечает сервер', () => {
    const error = createApiError({
      ...ctx,
      status: 404,
      body: { error: { code: 'NOT_FOUND', message: 'Post not found' } },
    });

    expect(error).toBeInstanceOf(ItdNotFoundError);
    expect(error.message).toBe('Post not found');
  });

  it('распознаёт текстовый NOT_FOUND, которым отвечает отсутствующий роут', () => {
    const error = createApiError({
      ...ctx,
      status: 404,
      statusText: 'Not Found',
      body: 'NOT_FOUND',
    });

    expect(error).toBeInstanceOf(ItdNotFoundError);
    expect(error.code).toBe(ItdErrorCode.NOT_FOUND);
    expect(error.message).toBe('NOT_FOUND');
  });

  it('форма отказа проверки становится ошибкой валидации', () => {
    const error = createApiError({
      ...ctx,
      status: 422,
      body: { type: 'validation', on: 'query', found: {} },
    });

    expect(error).toBeInstanceOf(ItdValidationError);
    expect(error.code).toBe('VALIDATION_ERROR');
  });

  it('распознаёт разновидность ошибки без instanceof', () => {
    const error = createApiError({ ...ctx, status: 401, body: { code: 'UNAUTHORIZED' } });

    // Проверки опираются на поле apiKind, а не на класс: две копии пакета в дереве
    // зависимостей дают разные классы для одной и той же ошибки.
    const copy = Object.assign(Object.create(Object.getPrototypeOf({})), error);

    expect(isItdAuthError(error)).toBe(true);
    expect(isItdAuthError(copy)).toBe(true);
    expect(isItdValidationError(error)).toBe(false);
  });

  it('не сохраняет в raw пароль, вернувшийся эхом', () => {
    const error = createApiError({
      ...ctx,
      status: 422,
      body: { type: 'validation', on: 'body', found: { email: 'a@b.c', password: 'секрет' } },
    });

    // Ошибка почти всегда доезжает до логов — пароля в ней быть не должно,
    // а имена полей для диагностики остаются.
    expect(error.raw).toEqual({
      type: 'validation',
      on: 'body',
      found: { email: '[скрыто]', password: '[скрыто]' },
    });
  });

  it('маскирует код подтверждения, но сохраняет доменный code', () => {
    const error = createApiError({
      ...ctx,
      status: 422,
      body: {
        type: 'validation',
        found: {
          email: 'buyer@example.test',
          code: '123456',
          to: { code: 44, countryCode: 'RU' },
        },
      },
    });

    expect(error.raw).toEqual({
      type: 'validation',
      found: {
        email: '[скрыто]',
        code: '[скрыто]',
        to: { code: 44, countryCode: 'RU' },
      },
    });
  });

  it('на неизвестный статус отдаёт базовый ItdApiError', () => {
    const error = createApiError({ ...ctx, status: 418, body: {} });
    expect(error).toBeInstanceOf(ItdApiError);
    expect(error).not.toBeInstanceOf(ItdValidationError);
  });

  it('строит ссылку подтверждения телефона', () => {
    const error = createApiError({
      ...ctx,
      status: 403,
      body: { code: 'PHONE_VERIFICATION_REQUIRED', message: 'нужен телефон', userId: 'u-1' },
    });

    expect(error).toBeInstanceOf(ItdPhoneVerificationError);
    expect((error as ItdPhoneVerificationError).verificationUrl).toBe(
      'https://t.me/itd_verification_bot?start=u-1',
    );
  });

  it('оставляет ссылку пустой, если userId не пришёл', () => {
    const error = createApiError({
      ...ctx,
      status: 403,
      body: { code: 'PHONE_VERIFICATION_REQUIRED', message: 'нужен телефон' },
    });
    expect((error as ItdPhoneVerificationError).verificationUrl).toBeUndefined();
  });

  it('сохраняет контекст запроса и сырое тело', () => {
    const body = { code: 'BAD_REQUEST', message: 'нет' };
    const error = createApiError({ ...ctx, body });

    expect(error.method).toBe('POST');
    expect(error.path).toBe('/api/posts');
    expect(error.raw).toBe(body);
  });

  it.each([
    [RateLimitErrorScope.Chat, 'chat'],
    [RateLimitErrorScope.NewRecipientsHour, 'new_recipients_hour'],
    ['future_scope', 'future_scope'],
    [undefined, undefined],
  ])('читает область лимита %s, паузу и ID запроса из заголовков', (scope, expected) => {
    const headers = new Headers({
      'retry-after': '30',
      'x-request-id': 'req-42',
    });
    if (scope !== undefined) headers.set('x-ratelimit-scope', scope);
    const error = createApiError({ ...ctx, status: 429, headers, body: {} });

    expect(error).toBeInstanceOf(ItdRateLimitError);
    expect(error).toHaveProperty('scope', expected);
    expect(error.retryAfter).toBe(30_000);
    expect(error.requestId).toBe('req-42');
  });

  it.each([
    ['1', '723', {}, 723],
    ['112', '111507', {}, 111_507],
    ['2', '723', {}, 2000],
    ['1', '1500', {}, 1500],
    ['1', '723', { retryIn: 3 }, 3000],
    ['1', '723', { error: { retry_after: 2, retryAfter: 1 } }, 2000],
    ['1', '723', { error: { retry_after: 0.5 } }, 723],
    ['0', '723', {}, 723],
    ['1', '0', {}, 1000],
    ['1', '723ms', {}, 1000],
  ])('согласует Retry-After %s и точную паузу %s', (coarse, exact, body, expected) => {
    const headers = new Headers({ 'Retry-After': coarse, 'X-RateLimit-Retry-After-Ms': exact });
    expect(createApiError({ ...ctx, status: 429, headers, body }).retryAfter).toBe(expected);
  });

  it.each([
    ['18', 18],
    ['0', 0],
    ['-1', undefined],
    ['1.5', undefined],
    ['99999999999999999', undefined],
  ])('читает срок проверки %s независимо от паузы до повтора', (header, expected) => {
    const error = createApiError({
      ...ctx,
      headers: new Headers({ 'X-ITD-Flow-Expires-In': header, 'Retry-After': '30' }),
      body: {},
    });
    expect(error.flowExpiresIn).toBe(expected);
    expect(error.retryAfter).toBe(30_000);
  });

  it('считает HTTP-дату Retry-After относительно переданного времени', () => {
    const headers = new Headers({ 'retry-after': 'Thu, 01 Jan 1970 00:00:05 GMT' });
    const error = createApiError({ ...ctx, status: 429, headers, body: {}, now: 0 });

    expect(error.retryAfter).toBe(5_000);
  });

  it('выбирает наибольшую паузу из заголовка и тела ошибки доставки', () => {
    const error = createApiError({
      ...ctx,
      status: 429,
      headers: new Headers({ 'retry-after': '10' }),
      body: { error: { code: 'PHONE_VERIFICATION_PENDING', retryIn: 60, retryAfter: 30 } },
    });
    expect(error.retryAfter).toBe(60000);
    expect(error.code).toBe('PHONE_VERIFICATION_PENDING');
  });

  it('берёт положительную паузу из тела при нулевом Retry-After', () => {
    const headers = new Headers({ 'Retry-After': '0' });
    expect(
      createApiError({ ...ctx, status: 429, headers, body: { retryIn: 0 } }).retryAfter,
    ).toBeUndefined();
    expect(
      createApiError({ ...ctx, status: 429, headers, body: { retryAfter: 15 } }).retryAfter,
    ).toBe(15_000);
  });

  it('отбрасывает неподдерживаемые значения паузы в теле', () => {
    for (const delay of [
      0,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_VALUE,
      '60',
      null,
    ]) {
      expect(
        createApiError({ ...ctx, status: 429, body: { error: { retryIn: delay } } }).retryAfter,
      ).toBeUndefined();
    }
  });
});

describe('parseRetryAfter', () => {
  it('понимает число секунд', () => {
    expect(parseRetryAfter('30')).toBe(30_000);
  });

  it('понимает HTTP-дату', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:30 GMT', now)).toBe(30_000);
  });

  it('игнорирует неположительную паузу и дату в прошлом', () => {
    const now = Date.parse('2026-01-01T00:01:00Z');
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:00 GMT', now)).toBeUndefined();
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:01:00 GMT', now)).toBeUndefined();
    expect(parseRetryAfter('0')).toBeUndefined();
    expect(parseRetryAfter('-1')).toBeUndefined();
  });

  it('возвращает undefined на мусор и на отсутствие заголовка', () => {
    expect(parseRetryAfter('скоро')).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter(undefined)).toBeUndefined();
  });
});

describe('readRateLimit', () => {
  it('отбрасывает нулевую и отрицательную ёмкость бакета', () => {
    expect(
      readRateLimit(new Headers({ 'x-ratelimit-limit': '0', 'x-ratelimit-remaining': '0' })),
    ).toEqual({ limit: undefined, remaining: 0 });
    expect(readRateLimit(new Headers({ 'x-ratelimit-limit': '-5' })).limit).toBeUndefined();
  });

  it('сохраняет положительную ёмкость бакета', () => {
    expect(readRateLimit(new Headers({ 'x-ratelimit-limit': '150' })).limit).toBe(150);
  });
});

describe('getRequestId', () => {
  it('перебирает известные имена заголовков', () => {
    expect(getRequestId(new Headers({ 'x-correlation-id': 'c-1' }))).toBe('c-1');
    expect(getRequestId(new Headers())).toBeUndefined();
    expect(getRequestId(undefined)).toBeUndefined();
  });
});

describe('type guards', () => {
  it('распознают ошибки библиотеки', () => {
    const error = createApiError({ ...ctx, status: 422, body: {} });

    expect(isItdError(error)).toBe(true);
    expect(isItdApiError(error)).toBe(true);
    expect(isItdValidationError(error)).toBe(true);
  });

  it('не срабатывают на посторонних ошибках', () => {
    expect(isItdError(new Error('обычная'))).toBe(false);
    expect(isItdApiError(null)).toBe(false);
    expect(isItdApiError('строка')).toBe(false);
  });
});

describe('ItdApiError', () => {
  it('hasCode проверяет несколько кодов сразу', () => {
    const error = createApiError({ ...ctx, body: { code: 'OTP_INVALID', message: 'нет' } });
    expect(error.hasCode('OTP_INVALID', 'MISSING_FLOW_TOKEN')).toBe(true);
    expect(error.hasCode('BAD_REQUEST')).toBe(false);
  });

  it('isRetryable истинно только для 429 и 5xx', () => {
    expect(createApiError({ ...ctx, status: 429, body: {} }).isRetryable).toBe(true);
    expect(createApiError({ ...ctx, status: 503, body: {} }).isRetryable).toBe(true);
    expect(createApiError({ ...ctx, status: 404, body: {} }).isRetryable).toBe(false);
  });
});
