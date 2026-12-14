import type {
  AuthIdentity,
  ClientPlugin,
  EventMiddleware,
  NotificationEventContext,
  NotificationEvents,
  OperationId,
  OperationMetadata,
  OperationRequestOptions,
  OperationTransformer,
  Unsubscribe,
} from 'itd-api';
import { isBuiltInOperationId, NotificationUpdateType } from 'itd-api';
import { LRUCache } from 'lru-cache';
import { CacheError } from './errors.js';
import { buildCacheKey } from './key.js';
import { type CacheMutation, cacheMutation } from './mutations.js';
import { cacheOperation, isCacheOperationId } from './operations.js';
import { CacheInvalidation, CachePolicyKind, CachePolicyScope } from './policy.js';

/** Режимы кэширования отдельного запроса. */
export const CacheModes = Object.freeze({
  /** Отдать свежий кэш, иначе выполнить запрос и сохранить ответ. */
  Default: 'default',
  /** Пропустить сохранённое значение, выполнить запрос и перезаписать кэш. */
  Reload: 'reload',
  /** Не читать и не писать кэш для этого запроса. */
  NoStore: 'no-store',
} as const);

/** Поведение кэша для отдельного запроса. */
export type CacheMode = (typeof CacheModes)[keyof typeof CacheModes];

/** Настройки плагина. */
export interface CacheOptions {
  /** Сколько миллисекунд хранить успешный ответ. */
  ttl: number;
  /** Какие операции itd-api кэшировать. */
  operations: readonly OperationId[];
  /** Максимальное количество ответов. По умолчанию 500. */
  maxEntries?: number | undefined;
  /** Объединять ли одновременные одинаковые запросы. По умолчанию `true`. */
  deduplicate?: boolean | undefined;
}

/** Плагин и управление созданным им хранилищем. */
export interface CachePlugin extends ClientPlugin {
  /** Количество готовых ответов во всех разделах кэша. */
  readonly size: number;
  /** Удаляет все ответы и не даёт выполняющимся запросам вернуть устаревший результат. */
  clear(): void;
  /** Удаляет все варианты названных операций во всех подключённых клиентах. */
  invalidate(...operations: OperationId[]): void;
  /**
   * Подключает инвалидацию к нормализованным событиям уведомлений.
   *
   * Удаляет сохранённые список и счётчик, затем отслеживает обновления через промежуточный
   * обработчик. Подключайте его до обработчиков, способных остановить цепочку.
   */
  attachNotificationEvents<C extends NotificationEventContext>(
    stream: NotificationEvents<C>,
  ): Unsubscribe;
}

interface CacheTarget {
  accountScope: string;
  operation: OperationId;
}

interface CacheEntry extends CacheTarget {
  value: unknown;
}

interface LoadedValue {
  cacheable: boolean;
  value: unknown;
}

interface CacheIdentity {
  accountScope: string;
  sessionScope: string;
}

type NotificationStreamIdentity = Pick<
  NotificationEvents,
  'baseUrl' | 'getAuthIdentity' | 'getAuthScope'
>;

/** Запросы одного ключа, результаты которых ещё можно сохранить. */
interface ActiveLoad extends CacheTarget {
  active: number;
  pending?: Promise<unknown> | undefined;
}

const DEFAULT_MAX_ENTRIES = 500;
const CACHE_MODES: ReadonlySet<string> = new Set(Object.values(CacheModes));

function assertPositive(value: number, name: string, integer = false): void {
  if (!Number.isFinite(value) || value <= 0 || (integer && !Number.isInteger(value))) {
    throw new CacheError(
      `${name} должен быть ${integer ? 'целым ' : ''}положительным числом, получено: ${value}`,
    );
  }
}

function resolveOptions(options: CacheOptions): {
  ttl: number;
  operations: ReadonlySet<OperationId>;
  maxEntries: number;
  deduplicate: boolean;
} {
  if (!options || typeof options !== 'object') {
    throw new CacheError('cache() принимает объект настроек');
  }

  assertPositive(options.ttl, 'cache.ttl');

  if (!Array.isArray(options.operations) || options.operations.length === 0) {
    throw new CacheError('cache.operations должен содержать хотя бы одну операцию');
  }

  const operations = new Set<OperationId>();
  for (const operation of options.operations as readonly string[]) {
    if (
      typeof operation !== 'string' ||
      (isBuiltInOperationId(operation) && !isCacheOperationId(operation))
    ) {
      throw new CacheError(`Неизвестная операция кэша: ${JSON.stringify(operation)}`);
    }
    operations.add(operation as OperationId);
  }

  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  assertPositive(maxEntries, 'cache.maxEntries', true);

  const deduplicate = options.deduplicate ?? true;
  if (typeof deduplicate !== 'boolean') {
    throw new CacheError(`cache.deduplicate должен быть boolean, получено: ${deduplicate}`);
  }

  return { ttl: options.ttl, operations, maxEntries, deduplicate };
}

function cloneValue(value: unknown): LoadedValue {
  try {
    return { cacheable: true, value: structuredClone(value) };
  } catch {
    return { cacheable: false, value };
  }
}

function cacheMode(request: OperationRequestOptions): CacheMode {
  const mode = request.extensions?.cache ?? CacheModes.Default;
  if (!CACHE_MODES.has(mode)) {
    throw new CacheError(
      `cache должен быть '${CacheModes.Default}', '${CacheModes.Reload}' или '${CacheModes.NoStore}', получено: ${String(mode)}`,
    );
  }
  return mode;
}

/** Создаёт TTL/LRU-кэш нормализованных результатов itd-api. */
export function cache(options: CacheOptions): CachePlugin {
  const config = resolveOptions(options);
  const values = new LRUCache<string, CacheEntry>({
    max: config.maxEntries,
    ttl: config.ttl,
    updateAgeOnGet: false,
    allowStale: false,
  });
  const loads = new Map<string, ActiveLoad>();
  let installationSequence = 0;

  const clear = (): void => {
    values.clear();
    loads.clear();
  };

  /** Удаление активной загрузки запрещает запись её ответа после инвалидации. */
  const discard = (
    operations: CacheMutation['invalidates'],
    accountScope?: string,
    forAll?: readonly OperationId[],
  ): void => {
    if (operations !== CacheInvalidation.All && !operations.length && !forAll?.length) return;
    const selected = operations === CacheInvalidation.All ? undefined : new Set(operations);
    const matches = (entry: CacheTarget): boolean => {
      if (forAll?.includes(entry.operation)) return true;
      if (accountScope !== undefined && entry.accountScope !== accountScope) return false;
      return !selected || selected.has(entry.operation);
    };

    for (const [key, entry] of values.entries()) {
      if (matches(entry)) values.delete(key);
    }
    for (const [key, entry] of loads) {
      if (matches(entry)) loads.delete(key);
    }
  };

  const invalidate = (...operations: OperationId[]): void => {
    for (const operation of operations as readonly string[]) {
      if (typeof operation !== 'string') {
        throw new CacheError(`Неизвестная операция кэша: ${JSON.stringify(operation)}`);
      }
    }
    discard(operations);
  };

  const invalidateNotificationStream = (
    stream: NotificationStreamIdentity,
    ...operations: OperationId[]
  ): void => {
    const identity = stream.getAuthIdentity();
    const streamBaseUrl = stream.baseUrl;
    const legacyScope = stream.getAuthScope();
    const accountScope = identity?.userId
      ? JSON.stringify([streamBaseUrl, identity.userId])
      : legacyScope !== undefined
        ? JSON.stringify([streamBaseUrl, legacyScope])
        : undefined;

    discard(operations, accountScope);
  };

  const notificationMiddleware: EventMiddleware<NotificationEventContext> = async (
    context,
    next,
  ) => {
    if (context.update.type === NotificationUpdateType.Notification) {
      invalidateNotificationStream(context.stream, 'notifications.list', 'notifications.count');
    } else if (context.update.type === NotificationUpdateType.UnreadCount) {
      invalidateNotificationStream(context.stream, 'notifications.count');
    }

    await next();
  };

  const createTransformer = (
    installation: number,
    baseUrl: string,
    getAuthIdentity: (() => Promise<AuthIdentity>) | undefined,
    getAuthScope: (() => string) | undefined,
    getOperation: (operationId: OperationId) => OperationMetadata | undefined,
  ): OperationTransformer => {
    const fallbackAuthScope = JSON.stringify([baseUrl, `installation:${installation}`]);

    const resolveIdentity = async (): Promise<CacheIdentity> => {
      const identity = await getAuthIdentity?.();
      const accountScope = identity?.userId
        ? JSON.stringify([baseUrl, identity.userId])
        : getAuthScope
          ? JSON.stringify([baseUrl, getAuthScope()])
          : fallbackAuthScope;
      const sessionScope =
        identity?.userId && identity.sessionId
          ? JSON.stringify([baseUrl, identity.userId, identity.sessionId])
          : JSON.stringify([
              accountScope,
              getAuthScope ? getAuthScope() : `installation:${installation}`,
            ]);
      return { accountScope, sessionScope };
    };

    return async (request, next) => {
      const policy = getOperation(request.operationId)?.annotations?.cache;
      const builtInOperation = cacheOperation(request.operationId);
      const operation =
        builtInOperation ??
        (policy?.kind === CachePolicyKind.Query
          ? { id: request.operationId, category: request.operationId.split('.', 1)[0] ?? 'feature' }
          : undefined);
      const method = request.method.toUpperCase();
      const isRead =
        policy !== undefined
          ? policy.kind === CachePolicyKind.Query
          : operation !== undefined || method === 'GET' || method === 'HEAD';

      if (!isRead) {
        const mutation: CacheMutation | undefined =
          cacheMutation(request.operationId) ??
          (policy?.kind === CachePolicyKind.Mutation
            ? {
                operationId: request.operationId,
                invalidates: policy.invalidates,
                scope: policy.scope,
              }
            : undefined);
        const scoped =
          mutation?.invalidates === CacheInvalidation.All ||
          mutation?.scope === CachePolicyScope.Account;
        const started = scoped ? await resolveIdentity() : undefined;
        const result = await next(request);
        if (!mutation) {
          clear();
        } else {
          discard(mutation.invalidates, started?.accountScope, mutation.invalidatesForAll);
          if (started) {
            const current = await resolveIdentity();
            if (current.accountScope !== started.accountScope) {
              discard(mutation.invalidates, current.accountScope);
            }
          }
        }
        return result;
      }

      if (!operation || !config.operations.has(operation.id)) return next(request);

      const mode = cacheMode(request);
      if (mode === CacheModes.NoStore) return next(request);

      const unscopedKey = buildCacheKey(operation.id, request);
      if (unscopedKey === undefined) return next(request);

      const identity = await resolveIdentity();
      const sessionScoped =
        operation.id === 'auth.sessions' ||
        (policy?.kind === CachePolicyKind.Query && policy.scope === CachePolicyScope.Session);
      const scope = sessionScoped ? identity.sessionScope : identity.accountScope;
      const key = JSON.stringify([scope, unscopedKey]);
      const mayDeduplicate =
        mode === CacheModes.Default &&
        config.deduplicate &&
        request.signal === undefined &&
        request.timeout === undefined &&
        request.deadline === undefined;

      if (mode === CacheModes.Reload) {
        values.delete(key);
        loads.delete(key);
      } else {
        const hit = values.get(key);
        if (hit) {
          const cloned = cloneValue(hit.value);
          if (cloned.cacheable) return cloned.value;
          values.delete(key);
        }
      }

      let state = loads.get(key);
      if (mayDeduplicate && state?.pending) return cloneValue(await state.pending).value;
      if (!state) {
        state = { accountScope: identity.accountScope, operation: operation.id, active: 0 };
        loads.set(key, state);
      }
      state.active += 1;

      const load = async (): Promise<unknown> => {
        const result = await next(request);
        if (loads.get(key) !== state) return result;
        const current = await resolveIdentity();
        const currentScope = sessionScoped ? current.sessionScope : current.accountScope;
        if (currentScope === scope && loads.get(key) === state) {
          const stored = cloneValue(result);
          if (stored.cacheable) {
            values.set(key, {
              accountScope: identity.accountScope,
              operation: operation.id,
              value: stored.value,
            });
          }
        }
        return result;
      };

      try {
        const result = load();
        if (mayDeduplicate) state.pending = result;
        return await result;
      } finally {
        if (mayDeduplicate) state.pending = undefined;
        state.active -= 1;
        if (state.active === 0 && loads.get(key) === state) loads.delete(key);
      }
    };
  };

  return {
    name: 'cache',
    get size() {
      values.purgeStale();
      return values.size;
    },
    clear,
    invalidate,
    attachNotificationEvents(stream) {
      if (
        !stream ||
        typeof stream.use !== 'function' ||
        typeof stream.getAuthIdentity !== 'function' ||
        typeof stream.getAuthScope !== 'function' ||
        typeof stream.baseUrl !== 'string'
      ) {
        throw new CacheError('attachNotificationEvents() принимает канал itd.notifications.events');
      }

      invalidateNotificationStream(stream, 'notifications.list', 'notifications.count');
      return stream.use(notificationMiddleware);
    },
    install({ operations, baseUrl, getAuthIdentity, getAuthScope }) {
      installationSequence += 1;
      operations.use(
        createTransformer(
          installationSequence,
          baseUrl,
          getAuthIdentity,
          getAuthScope,
          operations.get,
        ),
      );
    },
  };
}
