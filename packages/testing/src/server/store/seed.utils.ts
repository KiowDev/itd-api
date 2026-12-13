import { MockServerSeedError } from '../../testing.errors.js';
import { MockDomainError } from '../shared/domain.errors.js';

/** Указывает источник ошибки, когда seed проходит ту же проверку, что и запрос API. */
export function seedValue<T>(owner: string, build: () => T): T {
  try {
    return build();
  } catch (error) {
    if (error instanceof MockDomainError)
      throw new MockServerSeedError(`${owner}: ${error.message}`);
    throw error;
  }
}

/** Приводит дату из seed к UTC, без даты берёт текущее время сервера. */
export function seedTime(value: string | undefined, owner: string, now: () => string): string {
  if (value === undefined) return now();
  const time = Date.parse(value);
  if (!Number.isFinite(time)) {
    throw new MockServerSeedError(`${owner}: некорректная дата createdAt ${value}`);
  }
  return new Date(time).toISOString();
}
