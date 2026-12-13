import { MockDomainError } from '../shared/domain.errors.js';
import type { UserRecord } from './users.types.js';

/** Выбирает только выданный значок. Дата выдачи доступна в личном списке. */
export function selectPin(user: UserRecord, slug: string | null): void {
  if (slug === null) {
    user.profile.pin = null;
    return;
  }
  if (!slug.trim()) throw MockDomainError.validation('Укажите slug значка');
  const pin = user.pins.get(slug);
  if (!pin) throw MockDomainError.notFound('Значок не найден');
  const { grantedAt, ...visible } = pin;
  user.profile.pin = visible;
}
