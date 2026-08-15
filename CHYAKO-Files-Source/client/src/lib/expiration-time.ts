export type ExpirationUnit = "never" | "seconds" | "minutes" | "hours" | "days" | "weeks" | "months";

export function getExpirationDate(amount: string, unit: ExpirationUnit, now = new Date()): Date | undefined {
  if (unit === "never") return undefined;
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0 || value > 9_999) return undefined;
  const expiresAt = new Date(now);
  if (unit === "seconds") expiresAt.setSeconds(expiresAt.getSeconds() + value);
  if (unit === "minutes") expiresAt.setMinutes(expiresAt.getMinutes() + value);
  if (unit === "hours") expiresAt.setHours(expiresAt.getHours() + value);
  if (unit === "days") expiresAt.setDate(expiresAt.getDate() + value);
  if (unit === "weeks") expiresAt.setDate(expiresAt.getDate() + value * 7);
  if (unit === "months") expiresAt.setMonth(expiresAt.getMonth() + value);
  return expiresAt;
}
