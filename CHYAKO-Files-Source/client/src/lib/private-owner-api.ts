import { getPrivateOwnerLinkToken } from "./private-owner-link";

export type PrivateUploadTarget = { key: string; uploadUrl?: string; uploadMethod?: "PUT" | "POST"; uploadHeaders?: Record<string, string> };

export type PrivatePreparedUpload = {
  file: PrivateUploadTarget;
  cover?: PrivateUploadTarget;
  previewVideo?: PrivateUploadTarget;
};

export type OwnerStoragePoolStatus = { id: "primary" | "secondary" | "tertiary"; configured: boolean; active: boolean };
export type OwnerStorageHealth = { healthy: true; pool: "primary"; bucketName: string; checkedAt: string; readAccess: true; writeAccess: true };
export type OwnerStoragePoolUsage = { id: "primary" | "secondary" | "tertiary"; configured: boolean; active: boolean; bucketName: string | null; objectCount: number | null; usedBytes: number | null; checkedAt: string | null; status: "ready" | "not-connected" | "unavailable" };
export type OwnerStorageObject = { key: string; name: string; size: number; uploadedAt: string | null; pool: "primary" | "secondary" | "tertiary"; linkedFile: { id: number; name: string } | null };
export type OwnerUploadHistoryEvent = { id: number; eventType: "publication" | "upload" | "b2_check"; status: "success" | "failure" | "info"; fileName: string | null; fileSize: number | null; detail: string | null; createdAt: string | Date };
export type GoogleDriveMetadata = { name: string | null; fileSize: number; mimeType: string };

export type OwnerVisualSettings = {
  siteTitle: string; siteSubtitle: string; accentColor: string;
  backgroundMode: "video" | "dim" | "plain"; cardDensity: "compact" | "comfortable";
  pageMaxWidth: number; cardVisualHeight: number; cardGap: number; cardRadius: number; cardBorderOpacity: number;
  backgroundStrength: number; glowMode: "rainbow" | "single" | "off"; glowColor: string; glowStrength: number; glowSpread: number; toolbarScale: number;
  publicBackgroundVideoUrl: string; publicBackgroundCss: string; publicBackgroundOpacity: number; publicBackgroundBlur: number; ownerBackgroundVideoUrl: string; ownerBackgroundCss: string;
  showCopyLinksByDefault: number;
  activeB2Pool: "primary" | "secondary" | "tertiary"; b2Pool1WarningBytes: number; b2Pool2WarningBytes: number; b2Pool3WarningBytes: number;
};

function requirePrivateOwnerToken(pathname?: string): string {
  const token = pathname === undefined ? getPrivateOwnerLinkToken() : getPrivateOwnerLinkToken(pathname);
  if (!token) throw new Error("ڕێگەی بەشی تایبەت ڕاست نییە.");
  return token;
}

export function getPrivateOwnerApiUrl(path: string, pathname?: string): string {
  return `/api/private-owner/${encodeURIComponent(requirePrivateOwnerToken(pathname))}${path}`;
}

async function requestPrivateOwnerApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(getPrivateOwnerApiUrl(path), {
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  if (response.ok) {
    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  }
  const payload = await response.json().catch(() => null) as { error?: string } | null;
  throw new Error(payload?.error || "Unable to complete the owner operation.");
}

export const privateOwnerApi = {
  listFiles: () => requestPrivateOwnerApi<unknown[]>("/files"),
  getStoragePools: () => requestPrivateOwnerApi<OwnerStoragePoolStatus[]>("/storage-pools"),
  getStorageUsage: (refresh = false) => requestPrivateOwnerApi<OwnerStoragePoolUsage[]>(refresh ? "/storage-usage?refresh=1" : "/storage-usage"),
  getStorageObjects: (pool: "primary" | "secondary" | "tertiary") => requestPrivateOwnerApi<OwnerStorageObject[]>(`/storage-objects?pool=${pool}`),
  deleteStorageObject: (key: string) => requestPrivateOwnerApi<void>("/storage-objects", { method: "DELETE", body: JSON.stringify({ key, confirm: true }) }),
  deleteStorageObjects: (keys: string[]) => requestPrivateOwnerApi<{ deletedObjects: number; deletedCards: number }>("/storage-objects/bulk", { method: "DELETE", body: JSON.stringify({ keys, confirm: true }) }),
  checkStorageHealth: () => requestPrivateOwnerApi<OwnerStorageHealth>("/storage-health", { method: "POST" }),
  getUploadHistory: () => requestPrivateOwnerApi<OwnerUploadHistoryEvent[]>("/upload-history"),
  recordUploadFailure: (input: { fileName?: string; fileSize?: number; detail: string }) =>
    requestPrivateOwnerApi<void>("/upload-history", { method: "POST", body: JSON.stringify(input) }),
  inspectGoogleDrive: (googleDriveUrl: string) =>
    requestPrivateOwnerApi<GoogleDriveMetadata>("/google-drive-metadata", { method: "POST", body: JSON.stringify({ googleDriveUrl }) }),
  prepare: (input: { name: string; fileSize: number; mimeType: string; coverMimeType?: string; previewVideoMimeType?: string }) =>
    requestPrivateOwnerApi<PrivatePreparedUpload>("/prepare", { method: "POST", body: JSON.stringify(input) }),
  prepareCover: (input: { id: number; coverMimeType: string }) =>
    requestPrivateOwnerApi<PrivateUploadTarget>("/prepare-cover", { method: "POST", body: JSON.stringify(input) }),
  preparePreviewVideo: (input: { id: number; previewVideoMimeType: string }) =>
    requestPrivateOwnerApi<PrivateUploadTarget>("/prepare-preview-video", { method: "POST", body: JSON.stringify(input) }),
  prepareReplacement: (input: { id: number; originalName: string; fileSize: number; mimeType: string }) =>
    requestPrivateOwnerApi<PrivateUploadTarget>("/prepare-replacement", { method: "POST", body: JSON.stringify(input) }),
  finalize: (input: { name: string; fileSize: number; mimeType: string; fileKey: string; coverKey?: string; previewVideoKey?: string; directDownloadUrl?: string; downloadActionMode?: "ipa" | "direct" | "both" | "none"; showCopyLink?: number; note?: string; keyInfo?: string; keyInfoLabel?: string; expirationLabel?: string; expiresAt?: string }) =>
    requestPrivateOwnerApi<unknown>("/finalize", { method: "POST", body: JSON.stringify(input) }),
  publishGoogleDrive: (input: { name: string; fileSize: number; mimeType: string; googleDriveUrl: string; downloadActionMode?: "ipa" | "direct" | "both" | "none"; showCopyLink?: number; note?: string; keyInfo?: string; keyInfoLabel?: string; expirationLabel?: string; expiresAt?: string }) =>
    requestPrivateOwnerApi<{ id: number }>("/publish-google-drive", { method: "POST", body: JSON.stringify(input) }),
  getSiteSettings: () => requestPrivateOwnerApi<OwnerVisualSettings>("/site-settings"),
  updateSiteSettings: (input: OwnerVisualSettings) =>
    requestPrivateOwnerApi<OwnerVisualSettings>("/site-settings", { method: "PUT", body: JSON.stringify(input) }),
  update: (id: number, input: { name?: string; fileKey?: string; fileSize?: number; mimeType?: string; note?: string; keyInfo?: string | null; keyInfoLabel?: string | null; expirationLabel?: string | null; directDownloadUrl?: string | null; downloadActionMode?: "ipa" | "direct" | "both" | "none"; showCopyLink?: number; coverKey?: string; previewVideoKey?: string; expiresAt?: string | null }) =>
    requestPrivateOwnerApi<unknown>(`/files/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  remove: (id: number) => requestPrivateOwnerApi<void>(`/files/${id}`, { method: "DELETE" }),
};
