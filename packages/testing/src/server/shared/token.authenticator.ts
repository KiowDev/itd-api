import type { MockRequest } from '../../http/request.types.js';
import type { UserService } from '../users/users.service.js';
import type { UserRecord } from '../users/users.types.js';

function decodeTokenPayload(token: string): Record<string, unknown> | undefined {
  try {
    const segment = token.split('.')[1];
    if (!segment) return undefined;
    const normalized = segment
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(segment.length / 4) * 4, '=');
    const bytes = Uint8Array.from(atob(normalized), (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** Определяет пользователя HTTP и WebSocket по `sub` тестового JWT. @internal */
export class TokenAuthenticator {
  readonly #users: UserService;

  constructor(users: UserService) {
    this.#users = users;
  }

  authenticate(request: MockRequest): UserRecord | undefined {
    const value = request.headers.get('authorization');
    if (!value?.startsWith('Bearer ')) return undefined;
    return this.byToken(value.slice(7));
  }

  /** Ищет пользователя в текущем состоянии сервера, в том числе после сброса. */
  byToken(token: string): UserRecord | undefined {
    const sub = decodeTokenPayload(token)?.sub;
    return typeof sub === 'string' ? this.#users.get(sub) : undefined;
  }
}
