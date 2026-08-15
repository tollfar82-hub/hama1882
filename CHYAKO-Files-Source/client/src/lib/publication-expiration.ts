import { getExpirationDate, type ExpirationUnit } from "./expiration-time";

export function hasValidPublicationExpiration(amount: string, unit: ExpirationUnit): boolean {
  return unit === "never" || Boolean(getExpirationDate(amount, unit));
}

/**
 * Calculates the expiry from the moment publishing completes, not from the
 * first tap on the form. This keeps short expiry windows usable with uploads.
 */
export function getExpirationAtPublicationCompletion(amount: string, unit: ExpirationUnit, completedAt = new Date()): string | undefined {
  return getExpirationDate(amount, unit, completedAt)?.toISOString();
}
