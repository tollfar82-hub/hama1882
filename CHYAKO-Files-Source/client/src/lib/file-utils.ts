export function formatBytes(bytes: number, language: "ckb" | "en" = "ckb"): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return language === "en" ? "0 B" : "٠ بایت";

  const units = language === "en" ? ["B", "KB", "MB", "GB", "TB"] : ["بایت", "ک.ب", "م.ب", "گ.ب", "ت.ب"];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exponent);
  const digits = value >= 100 || exponent === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${new Intl.NumberFormat(language === "en" ? "en-US" : "ku", { maximumFractionDigits: digits }).format(value)} ${units[exponent]}`;
}

export function formatDuration(seconds: number | null, language: "ckb" | "en" = "ckb"): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "—";
  const rounded = Math.ceil(seconds);
  const minutes = Math.floor(rounded / 60);
  const remainingSeconds = rounded % 60;

  if (language === "en") {
    if (minutes >= 60) {
      const hours = Math.floor(minutes / 60);
      return `${hours}h ${minutes % 60}m`;
    }
    if (minutes > 0) return `${minutes}m ${remainingSeconds}s`;
    return `${remainingSeconds}s`;
  }

  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    return `${hours} کاتژمێر و ${minutes % 60} خولەک`;
  }
  if (minutes > 0) return `${minutes} خولەک و ${remainingSeconds} چرکە`;
  return `${remainingSeconds} چرکە`;
}

export function formatDate(date: Date | string, language: "ckb" | "en" = "ckb"): string {
  return new Intl.DateTimeFormat(language === "en" ? "en-US" : "ku", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(date));
}

export function formatFullDateTime(date: Date | string, language: "ckb" | "en" = "ckb"): string {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return "—";
  if (language === "en") return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "medium" }).format(value);
  const months = ["کانوونی دووەم", "شوبات", "ئازار", "نیسان", "ئایار", "حوزەیران", "تەمموز", "ئاب", "ئەیلوول", "تشرینی یەکەم", "تشرینی دووەم", "کانوونی یەکەم"];
  const toSoraniDigits = (number: number, minimumLength = 1) => String(number).padStart(minimumLength, "0").replace(/[0-9]/g, digit => "٠١٢٣٤٥٦٧٨٩"[Number(digit)]);
  return `${toSoraniDigits(value.getDate(), 2)}ی ${months[value.getMonth()]} ${toSoraniDigits(value.getFullYear())}، ${toSoraniDigits(value.getHours(), 2)}:${toSoraniDigits(value.getMinutes(), 2)}:${toSoraniDigits(value.getSeconds(), 2)}`;
}

export function getDownloadPath(fileId: number): string {
  if (!Number.isSafeInteger(fileId) || fileId <= 0) throw new Error("Invalid file identifier");
  return `/download/${fileId}`;
}

export function isGoogleDriveDownloadUrl(value?: string | null): boolean {
  if (!value) return false;
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === "drive.google.com" || host === "docs.google.com";
  } catch {
    return false;
  }
}

export function getDirectDownloadTarget(fileId: number, directDownloadUrl?: string | null): string {
  if (!directDownloadUrl) return getDownloadPath(fileId);
  if (isGoogleDriveDownloadUrl(directDownloadUrl)) return getDownloadPath(fileId);
  return directDownloadUrl;
}

export type MediaKind = "file" | "image" | "video";

export function uniqueFilesById<T extends { id: number }>(files: T[]): T[] {
  const seenIds = new Set<number>();
  return files.filter(file => {
    if (seenIds.has(file.id)) return false;
    seenIds.add(file.id);
    return true;
  });
}

export function getMediaKind(mimeType: string): MediaKind {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  return "file";
}

export type MediaPreviewAsset = "file" | "cover" | "preview";

export function getMediaPreviewPath(fileId: number, asset: MediaPreviewAsset = "file"): string {
  if (!Number.isSafeInteger(fileId) || fileId <= 0) throw new Error("Invalid file identifier");
  return asset === "file" ? `/media/${fileId}` : `/media/${fileId}?asset=${asset}`;
}

export function filterMediaFiles<T extends { name: string; mimeType: string }>(
  files: T[],
  searchText: string,
  kind: MediaKind | "all" = "all",
): T[] {
  const query = searchText.trim().toLocaleLowerCase();
  return files.filter(file => {
    const matchesKind = kind === "all" || getMediaKind(file.mimeType) === kind;
    return matchesKind && (!query || file.name.toLocaleLowerCase().includes(query));
  });
}
