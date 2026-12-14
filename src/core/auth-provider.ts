import type { UserId } from '../models/common.js';
import type { ResolvedRuntimeConfig } from './config.js';
import type { CookieJar } from './cookies.js';
import type { HttpClient } from './execution/http.js';
import { readTokenMetadata } from './jwt.js';
import { createUuidV4 } from './runtime.js';

/** Области аккаунта и конкретной сессии для локального состояния плагинов. */
export interface AuthIdentity {
  /** Идентификатор пользователя; отсутствует у непрозрачного или повреждённого токена. */
  userId?: UserId | undefined;
  /** Идентификатор серверной сессии; отсутствует у непрозрачного или повреждённого токена. */
  sessionId?: string | undefined;
}

/**
 * Что конвейер запросов спрашивает у авторизации.
 *
 * Узкий контракт вместо полноценного менеджера сессии: pipeline не должен знать ни про
 * refresh-токены, ни про хранилище, ни про вход по паролю. Благодаря этому клиент с готовым
 * токеном не тянет за собой сессионную машинерию — она подставляется вызывающим кодом.
 *
 * Каждый метод соответствует ровно одной стадии конвейера. Готовые реализации —
 * `bearerToken()`, `tokenProvider()` и `anonymousAuth()`.
 */
export interface AuthProvider {
  /**
   * Текущий токен доступа.
   *
   * Нужен там, где заголовок не поставить: SSE в браузере и WebSocket передают токен
   * параметром адреса. Конвейеру запросов достаточно {@link currentHeaders}.
   */
  token(): Promise<string | null>;
  /**
   * Один раз готовит авторизацию до retry исходного запроса.
   * Вложенные auth-операции используют собственную retry-политику.
   *
   * @param allowRefresh можно ли заранее обновить токен
   */
  preflight?(allowRefresh: boolean): Promise<void>;
  /** Перед каждой попыткой читает внешний источник токена до захвата слота очереди. */
  prepare?(): Promise<void>;
  /**
   * Заголовки уже подготовленной авторизации.
   *
   * Синхронность существенна: слой стоит внутри очереди, непосредственно перед транспортом,
   * и не должен запускать I/O. Зато запрос, отстоявший в очереди, получает самый свежий токен.
   */
  currentHeaders(): Record<string, string>;
  /**
   * Реакция на ответ `401`.
   *
   * @returns `true`, если токен обновлён и повторять попытку имеет смысл
   */
  recover(): Promise<boolean>;
  /** Значение заголовка `X-Device-Id`. Отправляется и с анонимными запросами. */
  deviceId(): Promise<string>;
  /** Снимает подписки при терминальном освобождении владельца. */
  dispose(): void;
}

/**
 * Что фабрика авторизации получает от собранного runtime.
 *
 * `http` — тот же исполнитель, которым пользуются ресурсы: вход и продление проходят
 * через общий конвейер с точечными skip-флагами, а не через второй, независимо
 * эволюционирующий путь.
 *
 * @internal
 */
export interface AuthProviderDeps {
  config: ResolvedRuntimeConfig;
  http: HttpClient;
  cookies: CookieJar;
  /** Вызывается синхронно перед сменой владельца авторизации. */
  onAccountChange?: (() => void) | undefined;
  /** Сообщает, что попытки со старым токеном можно повторить без обновления сессии. */
  onTokenChange?: (() => void) | undefined;
}

/**
 * Идентификатор устройства, общий для провайдеров без сессии.
 *
 * Значение своё у каждого провайдера: сервер различает по нему записи в списке сессий,
 * поэтому делить его между клиентами нельзя. Хранилища нет, так что перезапуск процесса
 * значение не переживает — в этом и разница с полноценной сессией.
 */
function localDeviceId(): () => Promise<string> {
  let deviceId: string | undefined;

  return () => {
    deviceId ??= createUuidV4();
    return Promise.resolve(deviceId);
  };
}

/**
 * Авторизации нет: заголовок не подставляется, ответ `401` не восстанавливается.
 *
 * @example
 * ```ts
 * const api = createRestClient(); // публичные эндпоинты доступны и без токена
 * ```
 */
export function anonymousAuth(): AuthProvider {
  return {
    token: () => Promise.resolve(null),
    currentHeaders: () => ({}),
    recover: () => Promise.resolve(false),
    deviceId: localDeviceId(),
    dispose: () => {},
  };
}

/**
 * Готовый Bearer-токен: ни хранилища, ни продления.
 *
 * Ответ `401` уходит вызывающему коду как есть — обновить токен провайдеру нечем.
 * Для сессии, которая продлевает себя сама, нужен полный клиент.
 *
 * @example
 * ```ts
 * const api = createRestClient({ auth: bearerToken(process.env.ITD_TOKEN) });
 * ```
 */
export function bearerToken(accessToken: string): AuthProvider {
  const headers = { Authorization: `Bearer ${accessToken}` };

  return {
    token: () => Promise.resolve(accessToken),
    currentHeaders: () => headers,
    recover: () => Promise.resolve(false),
    deviceId: localDeviceId(),
    dispose: () => {},
  };
}

/** Подготовка токена и контроль его владельца для очереди запросов. @internal */
interface QueuedAuthPreparation {
  /** Готовит токен и возвращает проверку его владельца перед постановкой в очередь. */
  prepare(): Promise<() => boolean>;
  onAccountChange?(listener: () => void): () => void;
}

const queuedAuthPreparations = new WeakMap<AuthProvider, QueuedAuthPreparation>();

/** Регистрирует подготовку внешнего токена для запросов с очередью. @internal */
export function setQueuedAuthPreparation(
  auth: AuthProvider,
  preparation: QueuedAuthPreparation,
): void {
  queuedAuthPreparations.set(auth, preparation);
}

/** Возвращает подготовку внешнего токена для запросов с очередью. @internal */
export function queuedAuthPreparation(auth: AuthProvider): QueuedAuthPreparation | undefined {
  return queuedAuthPreparations.get(auth);
}

/**
 * Токен из внешнего источника — хранилища секретов, кэша, соседнего сервиса.
 *
 * Источник спрашивается на стадии подготовки, до входа в очередь: там ожидание безопасно,
 * а слот транспорта ещё не занят. Значение держится до следующей подготовки, потому что
 * подстановка заголовков обязана быть синхронной.
 * При смене владельца токена ожидающие авторизованные запросы отменяются.
 *
 * @example
 * ```ts
 * const api = createRestClient({ auth: tokenProvider(() => vault.read('itd')) });
 * ```
 */
export function tokenProvider(
  getToken: () => string | null | Promise<string | null>,
): AuthProvider {
  let cached: string | null | undefined;
  let subject: string | undefined;
  let accountVersion = 0;
  const accountListeners = new Set<() => void>();

  let startedRead = 0;
  let appliedRead = 0;

  const remember = (order: number, token: string | null) => {
    if (order < appliedRead) return;
    appliedRead = order;
    if (accountListeners.size > 0 && token !== cached) {
      const nextSubject = token ? readTokenMetadata(token).subject : undefined;
      if (cached !== undefined && (subject === undefined || subject !== nextSubject)) {
        accountVersion++;
        for (const listener of accountListeners) listener();
      }
      subject = nextSubject;
    }
    cached = token;
  };

  const read = async () => {
    const order = ++startedRead;
    remember(order, await getToken());
    return cached ?? null;
  };
  const provider: AuthProvider = {
    token: read,
    prepare: async () => {
      await read();
    },
    currentHeaders: () => (cached ? { Authorization: `Bearer ${cached}` } : {}),
    recover: () => Promise.resolve(false),
    deviceId: localDeviceId(),
    dispose: () => {
      remember(++startedRead, null);
      cached = undefined;
    },
  };
  setQueuedAuthPreparation(provider, {
    prepare: async () => {
      const order = ++startedRead;
      const token = await getToken();
      remember(order, token);
      if (
        token !== cached &&
        (!subject || !token || readTokenMetadata(token).subject !== subject)
      ) {
        return () => false;
      }
      const preparedVersion = accountVersion;
      return () => preparedVersion === accountVersion;
    },
    onAccountChange: (listener) => {
      if (accountListeners.size === 0) {
        subject = cached ? readTokenMetadata(cached).subject : undefined;
      }
      accountListeners.add(listener);
      return () => accountListeners.delete(listener);
    },
  });
  return provider;
}
