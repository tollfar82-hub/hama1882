// Preconfigured storage helpers for Manus WebDev templates
// Uploads via Forge Server presigned URL to S3 (PUT direct).
// Downloads return /manus-storage/{key} paths served via 307 redirect.

import { Readable } from "node:stream";
import { ENV } from "./_core/env";
import { createBackblazeB2UploadWithFallback, createBackblazeB2UploadForExistingKey, getBackblazeB2DownloadUrl, isBackblazeB2Configured, isBackblazeB2Key, normalizeB2ManagedStoragePool } from "./backblazeB2";
import { getSiteSettings } from "./db";

type StorageDownloadProbe = { ready: true } | { ready: false; status: number; body: string };
const b2DownloadProbeCache = new Map<string, { expiresAt: number; value: StorageDownloadProbe }>();

function getForgeConfig() {
  const forgeUrl = ENV.forgeApiUrl;
  const forgeKey = ENV.forgeApiKey;

  if (!forgeUrl || !forgeKey) {
    throw new Error(
      "Storage config missing: set BUILT_IN_FORGE_API_URL and BUILT_IN_FORGE_API_KEY",
    );
  }

  return { forgeUrl: forgeUrl.replace(/\/+$/, ""), forgeKey };
}

function normalizeKey(relKey: string): string {
  return relKey.replace(/^\/+/, "");
}

function appendHashSuffix(relKey: string): string {
  const hash = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
  const lastDot = relKey.lastIndexOf(".");
  if (lastDot === -1) return `${relKey}_${hash}`;
  return `${relKey.slice(0, lastDot)}_${hash}${relKey.slice(lastDot)}`;
}

async function createPresignedPutUrl(key: string): Promise<string> {
  const { forgeUrl, forgeKey } = getForgeConfig();
  const presignUrl = new URL("v1/storage/presign/put", forgeUrl + "/");
  presignUrl.searchParams.set("path", key);

  const presignResp = await fetch(presignUrl, {
    headers: { Authorization: `Bearer ${forgeKey}` },
  });

  if (!presignResp.ok) {
    const msg = await presignResp.text().catch(() => presignResp.statusText);
    throw new Error(`Storage presign failed (${presignResp.status}): ${msg}`);
  }

  const { url } = (await presignResp.json()) as { url: string };
  if (!url) throw new Error("Forge returned empty presigned upload URL");
  return url;
}

/** Creates a short-lived S3 PUT URL for an already-authorized browser upload. */
export async function storageCreateUpload(relKey: string): Promise<{ key: string; uploadUrl: string; uploadMethod?: "PUT" | "POST"; uploadHeaders?: Record<string, string>; pool?: "primary" | "secondary" | "tertiary"; fallbackFrom?: "primary" | "secondary" | "tertiary" }> {
  if (isBackblazeB2Configured()) {
    const settings = await getSiteSettings();
    return createBackblazeB2UploadWithFallback(relKey, {
      preferredPool: normalizeB2ManagedStoragePool(settings.activeB2Pool),
      warningBytesByPool: {
        primary: settings.b2Pool1WarningBytes,
        secondary: settings.b2Pool2WarningBytes,
        tertiary: settings.b2Pool3WarningBytes,
      },
    });
  }
  const key = appendHashSuffix(normalizeKey(relKey));
  const uploadUrl = await createPresignedPutUrl(key);
  return { key, uploadUrl };
}

/** Streams an already-authorized request body to S3 without holding the file in server memory. */
export async function storageUploadStream(
  key: string,
  source: Readable,
  contentType: string,
  contentLength: number,
): Promise<void> {
  if (isBackblazeB2Key(key)) {
    const normalizedKey = normalizeKey(key);
    const { uploadUrl, uploadMethod, uploadHeaders } = await createBackblazeB2UploadForExistingKey(normalizedKey);
    const response = await fetch(uploadUrl, {
      method: uploadMethod,
      headers: { "Content-Type": contentType, "Content-Length": String(contentLength), ...uploadHeaders },
      body: Readable.toWeb(source) as unknown as BodyInit,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    if (!response.ok) throw new Error(`Backblaze B2 upload failed (${response.status})`);
    return;
  }
  const uploadUrl = await createPresignedPutUrl(normalizeKey(key));
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(contentLength),
    },
    body: Readable.toWeb(source) as unknown as BodyInit,
    duplex: "half",
  } as RequestInit & { duplex: "half" });

  if (!response.ok) {
    throw new Error(`Storage upload to S3 failed (${response.status})`);
  }
}

export async function storagePut(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
): Promise<{ key: string; url: string }> {
  const { key, uploadUrl, uploadMethod = "PUT", uploadHeaders = {} } = await storageCreateUpload(relKey);

  // 2. PUT file directly to S3
  const blob =
    typeof data === "string"
      ? new Blob([data], { type: contentType })
      : new Blob([data as any], { type: contentType });

  const uploadResp = await fetch(uploadUrl, {
    method: uploadMethod,
    headers: { "Content-Type": contentType, ...uploadHeaders },
    body: blob,
  });

  if (!uploadResp.ok) {
    throw new Error(`Storage upload to S3 failed (${uploadResp.status})`);
  }

  return { key, url: (await storageGet(key)).url };
}

export async function storageGet(relKey: string, downloadName?: string): Promise<{ key: string; url: string }> {
  const key = normalizeKey(relKey);
  if (isBackblazeB2Key(key)) return { key, url: await getBackblazeB2DownloadUrl(key, downloadName) };
  return { key, url: `/manus-storage/${key}` };
}

/**
 * Checks a single byte before redirecting a large browser-owned B2 transfer.
 * This keeps a Backblaze bandwidth/transaction-cap error on CHYAKO instead of
 * sending the visitor to a raw JSON error page on the B2 domain.
 */
export async function storageProbeLargeB2Download(relKey: string, downloadName?: string): Promise<StorageDownloadProbe> {
  const key = normalizeKey(relKey);
  if (!isBackblazeB2Key(key)) return { ready: true };
  const cached = b2DownloadProbeCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const { url } = await storageGet(key, downloadName);
  try {
    const response = await fetch(url, { headers: { Range: "bytes=0-0" } });
    const value: StorageDownloadProbe = response.ok
      ? { ready: true }
      : { ready: false, status: response.status, body: (await response.text().catch(() => "")).slice(0, 2_000) };
    b2DownloadProbeCache.set(key, { value, expiresAt: Date.now() + 15_000 });
    return value;
  } catch {
    const value: StorageDownloadProbe = { ready: false, status: 502, body: "B2 download availability check failed" };
    b2DownloadProbeCache.set(key, { value, expiresAt: Date.now() + 5_000 });
    return value;
  }
}

export async function storageGetSignedUrl(relKey: string): Promise<string> {
  if (isBackblazeB2Key(relKey)) return getBackblazeB2DownloadUrl(relKey);
  const { forgeUrl, forgeKey } = getForgeConfig();
  const key = normalizeKey(relKey);

  const getUrl = new URL("v1/storage/presign/get", forgeUrl + "/");
  getUrl.searchParams.set("path", key);

  const resp = await fetch(getUrl, {
    headers: { Authorization: `Bearer ${forgeKey}` },
  });

  if (!resp.ok) {
    const msg = await resp.text().catch(() => resp.statusText);
    throw new Error(`Storage signed URL failed (${resp.status}): ${msg}`);
  }

  const { url } = (await resp.json()) as { url: string };
  return url;
}
