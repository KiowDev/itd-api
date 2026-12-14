import type { AuthProvider } from '../auth-provider.js';
import type { OperationCatalog } from '../catalog.js';
import { type ItdClock, systemClock } from '../clock.js';
import { type ResolvedRetryOptions, resolveRetry } from '../config.js';
import {
  ItdAbortError,
  type ItdRateLimitError,
  isItdApiError,
  isItdRateLimitError,
} from '../errors.js';
import type { Logger } from '../logger.js';
import type { ClientHooks, RequestOptions } from '../options.js';
import { dispatchRequestHook, hasRequestHook } from '../plugins/hooks.js';
import type { PluginRegistry } from '../plugins/registry.js';
import {
  createRetryScheduler,
  isRequestBodyReplayable,
  type RetryScheduler,
  rateLimitRetryStep,
  resolveRetryPolicy,
} from '../scheduling/retry.js';
import type { ServiceRegistry } from '../services.js';
import { normalizeBaseUrl } from '../url.js';
import { waitForRequest } from './lifecycle.js';
import {
  beginRateLimitRetry,
  beginTransportAttempt,
  currentTransportAttempt,
  lifecycleSignalOf,
  operationReaderOf,
  type PipelineRequest,
  type RequestHandler,
  type RequestMiddleware,
  requestAuthRecoveryState,
  trackAccountWait,
  withLayerHeaders,
  withOperationState,
} from './pipeline.js';
import type { RequestAccount } from './request-account.js';

/** Сигнал для запроса без lifecycle: никогда не срабатывает. */
const IDLE_SIGNAL = new AbortController().signal;

/** Ожидание повтора, которое уважает отмену запроса. */
function sleep(clock: ItdClock, ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return new Promise((resolve) => clock.schedule(resolve, ms));
  if (signal.aborted) {
    return Promise.reject(new ItdAbortError('Запрос отменён во время ожидания повтора'));
  }

  return new Promise((resolve, reject) => {
    const cancel = clock.schedule(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      cancel();
      reject(new ItdAbortError('Запрос отменён во время ожидания повтора'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Слой плагинов: обёртки логической операции.
 *
 * Transformer видит запрос и результат по одному разу, независимо от повторов и обновления
 * авторизации, и получает запрос с пользовательским `signal`; слои ниже — с общим сигналом
 * операции. Служебное состояние операции переносится на запрос, собранный обёрткой заново.
 * Здесь же к операции привязывается снимок attempt interceptors; сами они выполняются
 * транспортом на каждой попытке.
 */
export function createPluginsMiddleware(plugins: Pick<PluginRegistry, 'run'>): RequestMiddleware {
  return (request, next) => {
    const lifecycle = lifecycleSignalOf(request) ?? request.signal;
    return plugins.run(
      request,
      (prepared) => {
        const scoped = {
          ...(prepared as PipelineRequest),
          ...(lifecycle ? { signal: lifecycle } : {}),
        };
        return next(withOperationState(scoped, request));
      },
      lifecycle ?? IDLE_SIGNAL,
    );
  };
}

/**
 * Слой контракта операции: превращает разобранное тело ответа в публичный результат.
 *
 * Обёртки операции получают готовый результат метода, а не форму ответа сервера. У
 * `raw`-запроса функции чтения нет, тело возвращается как есть.
 */
export function createDecodeMiddleware(): RequestMiddleware {
  return async (request, next) => {
    const body = await next(request);
    const read = operationReaderOf(request);
    return read ? read(body, request) : body;
  };
}

/**
 * Слой очереди: ограничение конкурентности и частоты.
 *
 * Должен стоять непосредственно вокруг одной транспортной попытки: тогда ожидание retry
 * не занимает слот, а каждый реальный HTTP-вызов заново учитывается ограничителем частоты.
 *
 * `skipQueue` оставляет продвинутому вызывающему явный способ обойти планировщик.
 */
export function createQueueMiddleware(
  schedule: <T>(request: PipelineRequest, task: () => Promise<T>) => Promise<T>,
): RequestMiddleware {
  return (request, next) =>
    request.skipQueue ? next(request) : schedule(request, () => next(request));
}

/**
 * Слой сервисов.
 *
 * Запросу с полем `service` подставляет хост сервиса, его заголовки и `skipAuth`, если
 * сервис объявлен публичным. Заданный у запроса `baseUrl` не трогает.
 *
 * Стоит снаружи повторов и авторизации, чтобы выставленный здесь `skipAuth` был ей виден.
 */
export function createServicesMiddleware(registry: ServiceRegistry): RequestMiddleware {
  return async (request, next) => {
    const service = request.service === undefined ? undefined : registry.require(request.service);
    let prepared = request;

    if (request.baseUrl !== undefined) {
      const baseUrl = normalizeBaseUrl(request.baseUrl);
      if (baseUrl !== request.baseUrl) prepared = { ...prepared, baseUrl };

      // Разовый хост не наследует разрешение авторизации от сервиса с другим URL.
      // Явное `skipAuth: false` остаётся способом осознанно отправить токен наружу.
      const matchesService = service?.baseUrl === baseUrl;
      const mayAuthorize = matchesService
        ? service.auth !== false
        : registry.isPrimarySite(baseUrl);
      if (!mayAuthorize && prepared.skipAuth === undefined) {
        prepared = { ...prepared, skipAuth: true };
      }
    }

    if (!service) return next(prepared);

    if (prepared.baseUrl === undefined) prepared = { ...prepared, baseUrl: service.baseUrl };

    if (service.headers) prepared = withLayerHeaders(prepared, service.headers);
    if (service.auth === false && prepared.skipAuth === undefined) {
      prepared = { ...prepared, skipAuth: true };
    }

    return next(prepared);
  };
}

/** Однократная auth-подготовка вне retry исходного запроса. */
export function createAuthPreflightMiddleware(
  getAuth: () => Pick<AuthProvider, 'preflight'>,
  getAccount: () => RequestAccount | undefined,
): RequestMiddleware {
  return (request, next) => {
    if (request.skipAuth) return next(request);

    const account = getAccount();
    if (account) requestAuthRecoveryState(request).account = account;
    const auth = getAuth();
    const preflight = auth.preflight;
    if (!preflight) return next(request);

    return (async () => {
      const pending = preflight.call(auth, request.skipAuthRefresh !== true);
      await (request.signal ? waitForRequest(pending, request.signal) : pending);
      return next(request);
    })();
  };
}

/**
 * Подготавливает auth state до входа транспортной попытки в очередь.
 *
 * Загрузка storage, внешний `getToken` и ленивый sign-in могут быть асинхронными; sign-in
 * сам входит в ту же queue. Поэтому эти действия обязаны завершиться до захвата её слота.
 */
export function createAuthPreparationMiddleware(
  getAuth: () => Pick<AuthProvider, 'prepare'>,
  prepareQueuedAuth?: () => Promise<() => boolean> | undefined,
  getAccount?: () => RequestAccount,
): RequestMiddleware {
  return (request, next) => {
    if (request.skipAuth) return next(request);

    const auth = getAuth();
    const prepare = auth.prepare;
    const state = requestAuthRecoveryState(request);
    state.account?.assertCurrent();
    const queued = prepareQueuedAuth?.();
    if (!queued && !prepare) return next(request);

    return (async () => {
      let isCurrent: (() => boolean) | undefined;
      try {
        if (queued) {
          isCurrent = await (request.signal ? waitForRequest(queued, request.signal) : queued);
        } else if (prepare) {
          const pending = prepare.call(auth);
          await (request.signal ? waitForRequest(pending, request.signal) : pending);
        }
      } catch (error) {
        // Recovery пропускает только эту ошибку; retry не считается восстановлением.
        state.preparationErrors ??= new Set();
        state.preparationErrors.add(error);
        throw error;
      }
      if (isCurrent?.() === false) throw new ItdAbortError('Владелец авторизации изменился');
      // У внешнего источника владелец известен только после чтения токена.
      if (getAccount) state.account ??= getAccount();
      state.account?.assertCurrent();
      return next(request);
    })();
  };
}

/**
 * Добавляет уже подготовленные заголовки непосредственно перед transport.
 *
 * Слой стоит внутри queue, поэтому источник заголовков обязан быть синхронным и не
 * запускать I/O — это выражено типом {@link AuthProvider.currentHeaders}. Если token
 * изменился, пока запрос ждал slot, будет использовано новое значение.
 */
export function createAuthHeadersMiddleware(
  auth: Pick<AuthProvider, 'currentHeaders'>,
): RequestMiddleware {
  return (request, next) => {
    if (request.skipAuth) return next(request);

    const state = requestAuthRecoveryState(request);
    if (state.account) {
      state.account.assertCurrent();
      state.tokenVersion = state.account.tokenVersion;
    }
    const headers = auth.currentHeaders();
    return next(Object.keys(headers).length > 0 ? withLayerHeaders(request, headers) : request);
  };
}

/**
 * Нумерует фактические входы в transport для одной логической операции.
 *
 * Слой находится внутри auth recovery: повтор исходного запроса после успешного refresh
 * получает следующий номер, а сам `auth.refresh` ведёт собственный счётчик.
 */
export function createAttemptMiddleware(): RequestMiddleware {
  return (request, next) => next(beginTransportAttempt(request));
}

/**
 * Обрабатывает `401`: обновляет токен и повторяет транспортную попытку ровно один раз.
 *
 * Стоит снаружи подготовки auth и очереди, поэтому не удерживает её slot во время refresh.
 * Его `next` включает все эти слои: повтор заново готовит auth state и планируется.
 */
export function createAuthRecoveryMiddleware(
  auth: Pick<AuthProvider, 'recover'>,
): RequestMiddleware {
  return async (request, next) => {
    try {
      return await next(request);
    } catch (error) {
      const recovery = requestAuthRecoveryState(request);
      const preparationFailed = recovery.preparationErrors?.delete(error);
      // Обновляем и повторяем ровно один раз, чтобы не зациклиться, если сервер
      // отдаёт 401 и на свежем токене.
      if (
        request.skipAuth ||
        request.skipAuthRefresh ||
        recovery.recovered ||
        preparationFailed ||
        !isItdApiError(error) ||
        error.status !== 401 ||
        !isRequestBodyReplayable(request)
      ) {
        throw error;
      }

      recovery.account?.assertCurrent();
      // Запоздавший 401 после обновления токена требует только повтора.
      if (recovery.tokenVersion === recovery.account?.tokenVersion) {
        const pending = auth.recover();
        const refreshed = await (request.signal
          ? waitForRequest(pending, request.signal)
          : pending);
        if (!refreshed) throw error;
      }

      recovery.recovered = true;
      return next({ ...request, skipAuthRefresh: true });
    }
  };
}

/** Что нужно слою повторов. */
export interface RetryMiddlewareDeps {
  clock?: ItdClock;
  /** Откуда берётся семантика операции: её повторяемость знает домен, а не ядро. */
  catalog: OperationCatalog;
  /** Глобальные настройки повторов. `undefined` — по умолчанию не повторять. */
  retry: ResolvedRetryOptions | undefined;
  /**
   * Паузы перед повторами при ответе `429`.
   *
   * Паузы между повторами HTTP 429 при включённой очереди. Пауза сервера
   * заменяет очередную ступень в пределах максимальной ступени.
   * Пустой список отключает такие повторы. При `undefined` действует политика `retry`.
   */
  rateLimitDelays: readonly number[] | undefined;
  /**
   * Готовит повтор после `429`. `false` отменяет повтор.
   */
  onRateLimitRetry:
    | ((ms: number, request: PipelineRequest, error: ItdRateLimitError) => boolean)
    | undefined;
  hooks: ClientHooks;
  logger: Logger | undefined;
  buildUrl: (request: PipelineRequest) => string;
}

/**
 * Выбирает планировщик отката для конкретного запроса.
 *
 * `retry` у запроса переопределяет глобальную настройку: `false` выключает повторы,
 * объект задаёт свои. Обработка `429` от этого не зависит — она общая.
 */
function resolveBackoff(
  retry: RequestOptions['retry'],
  global: RetryScheduler | undefined,
): RetryScheduler | undefined {
  if (retry === undefined) return global;
  if (retry === false) return undefined;

  const resolved = resolveRetry(retry);
  return resolved ? createRetryScheduler(resolved) : undefined;
}

/**
 * Слой повторов.
 *
 * Ответ `429` обрабатывается отдельно от прочих ошибок лестницей пауз и с придержанием
 * всей очереди; сетевые сбои, таймаут попытки и `5xx` — экспоненциальным откатом.
 * Настройка `retry` у отдельного запроса имеет приоритет над глобальной.
 */
export function createRetryMiddleware(deps: RetryMiddlewareDeps): RequestMiddleware {
  const globalScheduler = deps.retry ? createRetryScheduler(deps.retry) : undefined;
  const ladder = deps.rateLimitDelays;
  const ladderCeiling = ladder && ladder.length > 0 ? Math.max(...ladder) : 0;

  /** Пауза по лестнице `429`; `undefined` — лестница пройдена или пауза сервера слишком велика. */
  const ladderDelay = (error: ItdRateLimitError, request: PipelineRequest): number | undefined => {
    const step = rateLimitRetryStep(request, ladder);
    if (step === undefined) return undefined;
    if (error.retryAfter !== undefined && error.retryAfter > ladderCeiling) return undefined;

    // Паузу, названную сервером, соблюдаем точно; иначе берём очередной шаг лестницы.
    const wait = error.retryAfter ?? step;

    if (deps.onRateLimitRetry?.(wait, request, error) === false) return undefined;
    const rateLimitAttempt = beginRateLimitRetry(request);
    deps.logger?.info(
      `лимит частоты ${request.method.toUpperCase()} ${request.path}, ` +
        `повтор ${rateLimitAttempt} через ${wait} мс`,
    );
    return wait;
  };

  return (request, next) => {
    const backoff = resolveBackoff(request.retry, globalScheduler);
    if (!backoff && (!ladder || ladder.length === 0)) return next(request);

    const method = request.method.toUpperCase();
    const policy = resolveRetryPolicy(request, deps.catalog);

    return (async () => {
      let retryAttempt = 0;

      for (;;) {
        try {
          return await next(request);
        } catch (error) {
          // Отменённую операцию не повторяют и о повторе не сообщают.
          if (request.signal?.aborted) throw error;

          const transportAttempt = currentTransportAttempt(request);
          // Без очереди `429` — рядовая ошибка: её повторяет обычная политика в общий счёт попыток.
          const rateLimited = ladder !== undefined && isItdRateLimitError(error);
          if (!rateLimited) retryAttempt += 1;

          const delay = rateLimited
            ? ladderDelay(error, request)
            : backoff?.(error, retryAttempt, policy);
          if (delay === undefined) throw error;

          const release = trackAccountWait(request);
          try {
            if (hasRequestHook(deps.hooks, 'onRetry')) {
              const notification = dispatchRequestHook(deps.hooks, 'onRetry', {
                operationId: request.operationId,
                signal: request.signal,
                method,
                path: request.path,
                url: deps.buildUrl(request),
                // Умолчания транспорта добавляются после слоя повторов и сюда не входят.
                headers: new Headers({ ...request.layerHeaders, ...request.headers }),
                attempt: transportAttempt,
                error,
                delay,
              });
              await (request.signal ? waitForRequest(notification, request.signal) : notification);
            }

            deps.logger?.info(
              `повтор ${method} ${request.path}, попытка ${transportAttempt + 1} через ${delay} мс`,
            );

            await sleep(deps.clock ?? systemClock, delay, request.signal);
          } finally {
            release?.();
          }
        }
      }
    })();
  };
}

export { composePipeline } from './pipeline.js';
export type { RequestHandler, RequestMiddleware };
