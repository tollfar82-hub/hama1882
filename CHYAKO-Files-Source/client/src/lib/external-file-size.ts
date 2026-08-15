export type ExternalFileSizeUnit = "MB" | "GB";

const localizedDigits: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};

export function parseExternalFileSize(value: string, unit: ExternalFileSizeUnit): number | null {
  const normalized = value.trim().replace(/[٠-٩۰-۹]/g, digit => localizedDigits[digit] ?? digit).replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const amount = Number(normalized);
  const bytes = Math.round(amount * (unit === "GB" ? 1024 * 1024 * 1024 : 1024 * 1024));
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null;
}
