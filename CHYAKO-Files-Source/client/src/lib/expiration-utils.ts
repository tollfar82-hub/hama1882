import { formatFullDateTime } from "./file-utils";

type Language = "ckb" | "en";

function numberLabel(value: number, language: Language) {
  return new Intl.NumberFormat(language === "en" ? "en-US" : "ckb-IQ-u-nu-arab").format(value);
}

export function formatExpirationRemaining(expiresAt: Date | string, nowMs: number, language: Language): string {
  const expiryMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(expiryMs) || expiryMs <= nowMs) return language === "en" ? "Expired" : "کاتی بەسەرچوونی تەواو بوو";

  const totalSeconds = Math.max(1, Math.ceil((expiryMs - nowMs) / 1_000));
  const totalMinutes = Math.floor(totalSeconds / 60);
  const days = Math.floor(totalMinutes / 1_440);
  const hours = Math.floor((totalMinutes % 1_440) / 60);
  const minutes = totalMinutes % 60;
  const seconds = totalSeconds % 60;

  if (language === "en") {
    if (days) return `${days}d ${hours}h remaining`;
    if (hours) return `${hours}h ${minutes}m remaining`;
    if (minutes) return `${minutes}m ${seconds}s remaining`;
    return `${seconds}s remaining`;
  }
  if (days) return `${numberLabel(days, language)} ڕۆژ و ${numberLabel(hours, language)} کاتژمێر ماوە`;
  if (hours) return `${numberLabel(hours, language)} کاتژمێر و ${numberLabel(minutes, language)} خولەک ماوە`;
  if (minutes) return `${numberLabel(minutes, language)} خولەک و ${numberLabel(seconds, language)} چرکە ماوە`;
  return `${numberLabel(seconds, language)} چرکە ماوە`;
}

export function getExpirationCardText(expiresAt: Date | string | null | undefined, nowMs: number, language: Language) {
  if (!expiresAt || Number.isNaN(new Date(expiresAt).getTime())) return null;
  return {
    exact: formatFullDateTime(expiresAt, language),
    remaining: formatExpirationRemaining(expiresAt, nowMs, language),
  };
}
