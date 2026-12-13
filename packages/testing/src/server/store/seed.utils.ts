import { MockServerSeedError } from '../../testing.errors.js';

/** Приводит дату из seed к UTC, без даты берёт текущее время сервера. */
export function seedTime(value: string | undefined, owner: string, now: () => string): string {
  if (value === undefined) return now();
  const time = Date.parse(value);
  if (!Number.isFinite(time)) {
    throw new MockServerSeedError(`${owner}: некорректная дата createdAt ${value}`);
  }
  return new Date(time).toISOString();
}
