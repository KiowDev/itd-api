import type { WebSocketLike } from 'itd-api';

/** Сокет в памяти с теми же событиями и кодами состояния, что у WebSocket. @internal */
export class ChatSocket extends EventTarget {
  readyState = 0;

  /** Открывает соединение после установки слушателей транспортом SDK. */
  open(): void {
    if (this.readyState !== 0) return;
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }

  /** Передаёт текстовый кадр от сервера в стандартный обработчик SDK. */
  receive(data: string): void {
    if (this.readyState === 1) this.dispatchEvent(Object.assign(new Event('message'), { data }));
  }

  /** Ответ на проверку соединения продлевает таймер транспорта на часах клиента. */
  send(data: string): void {
    if (data === 'ping') this.receive('pong');
  }

  /** Закрывает соединение однократно, в том числе во время подключения. */
  close(code = 1000, reason = ''): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.dispatchEvent(
      Object.assign(new Event('close'), { code, reason, wasClean: code === 1000 }),
    );
  }
}

/** Получает тестовый токен из подпротокола мессенджера без обращения к сети. */
export function chatWebSocket(connect: (socket: ChatSocket, token: string) => void): WebSocketLike {
  return class extends ChatSocket {
    constructor(url: string | URL, protocols: string | string[] = []) {
      super();
      const names = typeof protocols === 'string' ? [protocols] : protocols;
      const bearer = names.find((name) => name.startsWith('bearer.'));
      queueMicrotask(() => {
        if (this.readyState !== 0) return;
        if (
          !new URL(url).pathname.endsWith('/api/v1/messenger/ws') ||
          !names.includes('itd.messenger.v1') ||
          !bearer
        ) {
          this.close(4001);
          return;
        }
        connect(this, bearer.slice('bearer.'.length));
      });
    }
  };
}
