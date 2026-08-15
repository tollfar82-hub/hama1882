const GOOGLE_DRIVE_HOSTS = new Set(["drive.google.com", "docs.google.com"]);

export function getGoogleDriveFileId(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !GOOGLE_DRIVE_HOSTS.has(url.hostname.toLowerCase())) return null;
    const pathMatch = url.pathname.match(/\/file\/d\/([A-Za-z0-9_-]+)/);
    const fileId = pathMatch?.[1] ?? url.searchParams.get("id");
    return fileId && /^[A-Za-z0-9_-]{3,255}$/.test(fileId) ? fileId : null;
  } catch {
    return null;
  }
}

export function isGoogleDriveLink(value: string): boolean {
  return getGoogleDriveFileId(value) !== null;
}

export function getGoogleDriveBrowserDownloadUrl(value: string): string | null {
  const fileId = getGoogleDriveFileId(value);
  if (!fileId) return null;
  const url = new URL("https://drive.usercontent.google.com/download");
  url.searchParams.set("id", fileId);
  url.searchParams.set("export", "download");
  url.searchParams.set("confirm", "t");
  return url.toString();
}

export type GoogleDriveFileMetadata = {
  name: string | null;
  fileSize: number;
  mimeType: string;
};

/**
 * Google Drive can answer a download request with a permission or quota error
 * page. Never pass that HTML page through our attachment route as if it were
 * the requested file.
 */
export function getGoogleDriveDownloadError(status: number, contentType: string | null): string | null {
  const normalizedType = (contentType || "").toLowerCase();
  if (status === 429) return "Google Drive download quota is temporarily reached. Try again later or use another shared copy.";
  if (status === 401 || status === 403) return "Google Drive did not allow this download. Set the file to ‘Anyone with the link’ and try again.";
  if (status >= 400) return "Google Drive could not provide this file right now.";
  if (normalizedType.startsWith("text/html")) return "Google Drive returned an error page instead of the file. Check sharing settings or its download quota.";
  return null;
}

function getDownloadFilename(contentDisposition: string | null): string | null {
  if (!contentDisposition) return null;
  const encoded = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try { return decodeURIComponent(encoded); } catch { return encoded; }
  }
  return contentDisposition.match(/filename="?([^";]+)"?/i)?.[1]?.trim() || null;
}

export async function inspectGoogleDriveFile(value: string): Promise<GoogleDriveFileMetadata> {
  const downloadUrl = getGoogleDriveBrowserDownloadUrl(value);
  if (!downloadUrl) throw new Error("Google Drive link is invalid");

  const response = await fetch(downloadUrl, { redirect: "follow", headers: { Range: "bytes=0-0" } });
  const contentType = response.headers.get("content-type") || "application/octet-stream";
  const contentRange = response.headers.get("content-range");
  const rangeSize = contentRange?.match(/\/(\d+)$/)?.[1];
  const contentLength = response.headers.get("content-length");
  const fileSize = Number(rangeSize || contentLength || 0);

  if (!response.ok || !response.body || !Number.isSafeInteger(fileSize) || fileSize <= 0 || contentType.toLowerCase().startsWith("text/html")) {
    throw new Error("Google Drive file is unavailable or not shared publicly");
  }

  try { await response.body.cancel(); } catch { /* The header probe is complete. */ }
  return { name: getDownloadFilename(response.headers.get("content-disposition")), fileSize, mimeType: contentType.split(";", 1)[0] || "application/octet-stream" };
}
