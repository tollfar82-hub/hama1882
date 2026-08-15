import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ENV } from "./_core/env";

type B2StorageApi = {
  apiUrl?: string;
  downloadUrl?: string;
  bucketId?: string | null;
  bucketName?: string | null;
  capabilities?: string[];
  s3ApiUrl?: string;
};

type B2Authorization = { accountId?: string; authorizationToken?: string; apiInfo?: { storageApi?: B2StorageApi } };
type B2AuthorizedAccount = { accountId: string; authorizationToken: string; storageApi: B2StorageApi };
type B2ClientConfig = { bucketName: string; client: S3Client };
type B2Credentials = { bucketName: string; keyId: string; applicationKey: string };
type B2StoragePool = "legacy" | "primary" | "secondary" | "tertiary";
export type B2ManagedStoragePool = Exclude<B2StoragePool, "legacy">;
export type B2StoragePoolStatus = { id: "primary" | "secondary" | "tertiary"; configured: boolean; active: boolean };
export type B2HealthCheck = { healthy: true; pool: "primary"; bucketName: string; checkedAt: string; readAccess: true; writeAccess: true; deleteAccess: boolean };
export type B2PoolListAccessCheck = { healthy: true; pool: "primary" | "secondary" | "tertiary"; bucketName: string; checkedAt: string; listAccess: true };
export type B2StoragePoolUsage = { id: "primary" | "secondary" | "tertiary"; configured: boolean; active: boolean; bucketName: string | null; objectCount: number | null; usedBytes: number | null; checkedAt: string | null; status: "ready" | "not-connected" | "unavailable" };
export type B2StoredObject = { key: string; name: string; size: number; uploadedAt: string | null; pool: B2ManagedStoragePool };
type B2CorsRule = { corsRuleName?: string; allowedOrigins?: string[]; allowedOperations?: string[]; allowedHeaders?: string[]; exposeHeaders?: string[]; maxAgeSeconds?: number };
type B2UploadTarget = { key: string; uploadUrl: string; uploadMethod: "POST"; uploadHeaders: Record<string, string> };
export type B2UploadPoolSelection = B2UploadTarget & { pool: B2ManagedStoragePool; fallbackFrom?: B2ManagedStoragePool };

let clientConfigPromise: Promise<B2ClientConfig> | null = null;
const B2_ACCOUNT_CACHE_MS = 30 * 60 * 1000;
const B2_DOWNLOAD_AUTH_CACHE_MS = 55 * 60 * 1000;
const B2_USAGE_CACHE_MS = 5 * 60 * 1000;
const b2AccountCache = new Map<B2StoragePool, { account: B2AuthorizedAccount; expiresAt: number }>();
const b2AccountRequests = new Map<B2StoragePool, Promise<B2AuthorizedAccount>>();
const b2DownloadAuthorizationCache = new Map<string, { authorizationToken: string; expiresAt: number }>();
const b2DownloadAuthorizationRequests = new Map<string, Promise<string>>();
const b2UsageCache = new Map<"primary" | "secondary" | "tertiary", { usage: B2StoragePoolUsage; expiresAt: number }>();
const b2UsageRequests = new Map<"primary" | "secondary" | "tertiary", Promise<B2StoragePoolUsage>>();

function normalizeKey(key: string) {
  return key.replace(/^\/+/, "");
}

function appendHashSuffix(key: string) {
  const hash = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
  const lastDot = key.lastIndexOf(".");
  return lastDot === -1 ? `${key}_${hash}` : `${key.slice(0, lastDot)}_${hash}${key.slice(lastDot)}`;
}

function getPrimaryB2Credentials(): B2Credentials {
  if (ENV.b2Pool1BucketName && ENV.b2Pool1KeyId && ENV.b2Pool1ApplicationKey) {
    return { bucketName: ENV.b2Pool1BucketName, keyId: ENV.b2Pool1KeyId, applicationKey: ENV.b2Pool1ApplicationKey };
  }
  return { bucketName: ENV.b2BucketName, keyId: ENV.b2KeyId, applicationKey: ENV.b2ApplicationKey };
}

function getLegacyB2Credentials(): B2Credentials {
  return { bucketName: ENV.b2BucketName, keyId: ENV.b2KeyId, applicationKey: ENV.b2ApplicationKey };
}

function getSecondaryB2Credentials(): B2Credentials {
  return { bucketName: ENV.b2Pool2BucketName, keyId: ENV.b2Pool2KeyId, applicationKey: ENV.b2Pool2ApplicationKey };
}

function getTertiaryB2Credentials(): B2Credentials {
  return { bucketName: ENV.b2Pool3BucketName, keyId: ENV.b2Pool3KeyId, applicationKey: ENV.b2Pool3ApplicationKey };
}

function getB2CredentialsForPool(pool: B2StoragePool) {
  if (pool === "primary") return getPrimaryB2Credentials();
  if (pool === "secondary") return getSecondaryB2Credentials();
  if (pool === "tertiary") return getTertiaryB2Credentials();
  return getLegacyB2Credentials();
}

function getB2StoragePoolForKey(key: string): B2StoragePool {
  if (key.startsWith("b2p1/")) return "primary";
  if (key.startsWith("b2p2/")) return "secondary";
  if (key.startsWith("b2p3/")) return "tertiary";
  return "legacy";
}

function getB2KeyPrefix(pool: B2StoragePool) {
  if (pool === "primary") return "b2p1/";
  if (pool === "secondary") return "b2p2/";
  if (pool === "tertiary") return "b2p3/";
  return "b2/";
}

function isConfigured(credentials: B2Credentials) {
  return Boolean(credentials.bucketName && credentials.keyId && credentials.applicationKey);
}

export function getB2StoragePoolStatuses(): B2StoragePoolStatus[] {
  const secondary: B2Credentials = { bucketName: ENV.b2Pool2BucketName, keyId: ENV.b2Pool2KeyId, applicationKey: ENV.b2Pool2ApplicationKey };
  const tertiary: B2Credentials = { bucketName: ENV.b2Pool3BucketName, keyId: ENV.b2Pool3KeyId, applicationKey: ENV.b2Pool3ApplicationKey };
  return [
    { id: "primary", configured: isConfigured(getPrimaryB2Credentials()), active: true },
    { id: "secondary", configured: isConfigured(secondary), active: false },
    { id: "tertiary", configured: isConfigured(tertiary), active: false },
  ];
}

export function normalizeB2ManagedStoragePool(value: string | null | undefined): B2ManagedStoragePool {
  return value === "secondary" || value === "tertiary" ? value : "primary";
}

async function inspectBackblazeB2PoolUsage(pool: "primary" | "secondary" | "tertiary"): Promise<B2StoragePoolUsage> {
  const credentials = getB2CredentialsForPool(pool);
  if (!isConfigured(credentials)) {
    return { id: pool, configured: false, active: pool === "primary", bucketName: null, objectCount: null, usedBytes: null, checkedAt: null, status: "not-connected" };
  }
  const cached = b2UsageCache.get(pool);
  if (cached && cached.expiresAt > Date.now()) return cached.usage;
  const inFlight = b2UsageRequests.get(pool);
  if (inFlight) return inFlight;

  const request: Promise<B2StoragePoolUsage> = (async (): Promise<B2StoragePoolUsage> => {
    try {
      const account = await getCachedB2Account(pool);
      if (!account.storageApi.capabilities?.includes("listFiles")) throw new Error("listFiles capability is missing");
      const bucketId = await resolveBucketId(account, credentials.bucketName);
      let objectCount = 0;
      let usedBytes = 0;
      let startFileName: string | undefined;
      do {
        const page = await b2Post<{ files?: Array<{ action?: string; contentLength?: number }>; nextFileName?: string | null }>(account, "b2_list_file_names", {
          bucketId,
          maxFileCount: 1000,
          ...(startFileName ? { startFileName } : {}),
        });
        for (const file of page.files ?? []) {
          if (file.action !== "upload") continue;
          objectCount += 1;
          usedBytes += Math.max(0, Number(file.contentLength) || 0);
        }
        startFileName = page.nextFileName ?? undefined;
      } while (startFileName);
      const usage: B2StoragePoolUsage = { id: pool, configured: true, active: pool === "primary", bucketName: credentials.bucketName, objectCount, usedBytes, checkedAt: new Date().toISOString(), status: "ready" };
      b2UsageCache.set(pool, { usage, expiresAt: Date.now() + B2_USAGE_CACHE_MS });
      return usage;
    } catch (error) {
      console.warn(`[B2 usage] Unable to inspect ${pool} pool`, error);
      return { id: pool, configured: true, active: pool === "primary", bucketName: credentials.bucketName || null, objectCount: null, usedBytes: null, checkedAt: new Date().toISOString(), status: "unavailable" as const };
    }
  })().finally(() => b2UsageRequests.delete(pool));
  b2UsageRequests.set(pool, request);
  return request;
}

/** Returns current object count and stored bytes for every configured B2 pool. */
export async function getBackblazeB2StoragePoolUsage(options: { force?: boolean } = {}) {
  if (options.force) {
    b2UsageCache.clear();
  }
  return Promise.all((['primary', 'secondary', 'tertiary'] as const).map(pool => inspectBackblazeB2PoolUsage(pool)));
}

/** Lists the latest managed objects in a pool for the private owner workspace only. */
export async function listBackblazeB2PoolObjects(pool: B2ManagedStoragePool, limit = 80): Promise<B2StoredObject[]> {
  const credentials = getB2CredentialsForPool(pool);
  if (!isConfigured(credentials)) return [];
  const account = await getCachedB2Account(pool);
  if (!account.storageApi.capabilities?.includes("listFiles")) throw new Error(`Backblaze B2 ${pool} key does not have listFiles access`);
  const bucketId = await resolveBucketId(account, credentials.bucketName);
  const listed = await b2Post<{ files?: Array<{ fileName?: string; contentLength?: number; uploadTimestamp?: number; action?: string }> }>(account, "b2_list_file_names", {
    bucketId,
    maxFileCount: Math.min(1000, Math.max(1, Math.floor(limit))),
  });
  const prefix = getB2KeyPrefix(pool);
  return (listed.files ?? [])
    .filter(file => file.action === "upload" && Boolean(file.fileName))
    .map(file => ({ key: `${prefix}${file.fileName!}`, name: file.fileName!, size: Math.max(0, Number(file.contentLength) || 0), uploadedAt: typeof file.uploadTimestamp === "number" ? new Date(file.uploadTimestamp).toISOString() : null, pool }));
}

function getB2PoolCandidates(preferredPool: B2ManagedStoragePool) {
  const all: B2ManagedStoragePool[] = ["primary", "secondary", "tertiary"];
  return [preferredPool, ...all.filter(pool => pool !== preferredPool)];
}

function isRecoverableB2UploadFailure(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return message.includes("transaction_cap_exceeded") || message.includes("failed (401)") || message.includes("failed (403)") || message.includes("failed (429)") || message.includes("failed (500)") || message.includes("failed (502)") || message.includes("failed (503)") || message.includes("service_unavailable") || message.includes("timed out");
}

function getPrimaryB2MasterCredentials(): Omit<B2Credentials, "bucketName"> {
  if (ENV.b2Pool1MasterKeyId && ENV.b2Pool1MasterApplicationKey) {
    return { keyId: ENV.b2Pool1MasterKeyId, applicationKey: ENV.b2Pool1MasterApplicationKey };
  }
  return { keyId: ENV.b2MasterKeyId, applicationKey: ENV.b2MasterApplicationKey };
}

function getRegion(s3ApiUrl: string) {
  const host = new URL(s3ApiUrl).hostname;
  return host.match(/^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i)?.[1] ?? "us-west-004";
}

async function authorizeB2(keyId: string, applicationKey: string): Promise<B2AuthorizedAccount> {
  const authorization = Buffer.from(`${keyId}:${applicationKey}`).toString("base64");
  const response = await fetch("https://api.backblazeb2.com/b2api/v3/b2_authorize_account", {
    headers: { Authorization: `Basic ${authorization}` },
  });
  if (!response.ok) throw new Error(`Backblaze B2 authorization failed (${response.status})`);
  const payload = await response.json() as B2Authorization;
  const storageApi = payload.apiInfo?.storageApi;
  if (!payload.accountId || !payload.authorizationToken || !storageApi?.apiUrl || !storageApi.s3ApiUrl) {
    throw new Error("Backblaze B2 returned incomplete storage configuration");
  }
  return { accountId: payload.accountId, authorizationToken: payload.authorizationToken, storageApi };
}

async function getCachedB2Account(pool: B2StoragePool): Promise<B2AuthorizedAccount> {
  const cached = b2AccountCache.get(pool);
  if (cached && cached.expiresAt > Date.now()) return cached.account;
  const inFlight = b2AccountRequests.get(pool);
  if (inFlight) return inFlight;

  const credentials = getB2CredentialsForPool(pool);
  const request = authorizeB2(credentials.keyId, credentials.applicationKey)
    .then(account => {
      b2AccountCache.set(pool, { account, expiresAt: Date.now() + B2_ACCOUNT_CACHE_MS });
      return account;
    })
    .finally(() => b2AccountRequests.delete(pool));
  b2AccountRequests.set(pool, request);
  return request;
}

async function b2Post<T>(account: B2AuthorizedAccount, endpoint: string, body: unknown): Promise<T> {
  const url = new URL(`b2api/v3/${endpoint}`, `${account.storageApi.apiUrl}/`);
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: account.authorizationToken, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Backblaze B2 ${endpoint} failed (${response.status}): ${await response.text()}`);
  return response.json() as Promise<T>;
}

function createS3Client(account: B2AuthorizedAccount, keyId: string, applicationKey: string) {
  const s3ApiUrl = account.storageApi.s3ApiUrl;
  if (!s3ApiUrl) throw new Error("Backblaze B2 returned no S3 API URL");
  return new S3Client({
    region: getRegion(s3ApiUrl),
    endpoint: s3ApiUrl,
    forcePathStyle: true,
    credentials: { accessKeyId: keyId, secretAccessKey: applicationKey },
  });
}

export function isBackblazeB2Configured() {
  return isConfigured(getPrimaryB2Credentials());
}

/** Checks the active B2 connection and permissions without writing file bytes. */
export async function verifyPrimaryBackblazeB2Health(): Promise<B2HealthCheck> {
  if (!isBackblazeB2Configured()) throw new Error("Backblaze B2 is not configured");
  const credentials = getPrimaryB2Credentials();
  const account = await authorizeB2(credentials.keyId, credentials.applicationKey);
  if (account.storageApi.bucketName && account.storageApi.bucketName !== credentials.bucketName) {
    throw new Error("Backblaze B2 key is not restricted to the configured bucket");
  }
  if (!account.storageApi.capabilities?.includes("readFiles") || !account.storageApi.capabilities.includes("writeFiles")) {
    throw new Error("Backblaze B2 key does not have file read/write access");
  }
  const bucketId = await resolveBucketId(account, credentials.bucketName);
  const upload = await b2Post<{ uploadUrl?: string; authorizationToken?: string }>(account, "b2_get_upload_url", { bucketId });
  if (!upload.uploadUrl || !upload.authorizationToken) throw new Error("Backblaze B2 did not provide an upload target");
  return {
    healthy: true,
    pool: "primary",
    bucketName: credentials.bucketName,
    checkedAt: new Date().toISOString(),
    readAccess: true,
    writeAccess: true,
    deleteAccess: Boolean(account.storageApi.capabilities?.includes("listFiles") && account.storageApi.capabilities.includes("deleteFiles")),
  };
}

/** Safely verifies that one configured pool can enumerate its own bucket. */
export async function verifyBackblazeB2PoolListAccess(pool: "primary" | "secondary" | "tertiary"): Promise<B2PoolListAccessCheck> {
  const credentials = getB2CredentialsForPool(pool);
  if (!isConfigured(credentials)) throw new Error(`Backblaze B2 ${pool} pool is not configured`);
  const account = await authorizeB2(credentials.keyId, credentials.applicationKey);
  if (account.storageApi.bucketName && account.storageApi.bucketName !== credentials.bucketName) {
    throw new Error(`Backblaze B2 ${pool} key is not restricted to the configured bucket`);
  }
  if (!account.storageApi.capabilities?.includes("listFiles")) {
    throw new Error(`Backblaze B2 ${pool} key must have listFiles access`);
  }
  const bucketId = await resolveBucketId(account, credentials.bucketName);
  await b2Post<{ files?: Array<{ fileId?: string }> }>(account, "b2_list_file_names", { bucketId, maxFileCount: 1 });
  return { healthy: true, pool, bucketName: credentials.bucketName, checkedAt: new Date().toISOString(), listAccess: true };
}

export function isBackblazeB2Key(key: string) {
  return key.startsWith("b2/") || key.startsWith("b2p1/") || key.startsWith("b2p2/") || key.startsWith("b2p3/");
}

async function getB2ClientConfig(): Promise<B2ClientConfig> {
  if (!isBackblazeB2Configured()) throw new Error("Backblaze B2 is not configured");
  if (!clientConfigPromise) {
    clientConfigPromise = (async () => {
      const credentials = getPrimaryB2Credentials();
      const account = await authorizeB2(credentials.keyId, credentials.applicationKey);
      if (account.storageApi.bucketName && account.storageApi.bucketName !== credentials.bucketName) {
        throw new Error("Backblaze B2 key is not restricted to the configured bucket");
      }
      if (!account.storageApi.capabilities?.includes("writeFiles") || !account.storageApi.capabilities.includes("readFiles")) {
        throw new Error("Backblaze B2 key does not have file read/write access");
      }
      return { bucketName: credentials.bucketName, client: createS3Client(account, credentials.keyId, credentials.applicationKey) };
    })().catch(error => {
      clientConfigPromise = null;
      throw error;
    });
  }
  return clientConfigPromise;
}

async function resolveBucketId(account: B2AuthorizedAccount, bucketName: string) {
  if (account.storageApi.bucketName === bucketName && account.storageApi.bucketId) return account.storageApi.bucketId;
  if (!account.storageApi.capabilities?.includes("listBuckets")) {
    throw new Error("Backblaze B2 key must be restricted to its bucket or have listBuckets access");
  }
  const listed = await b2Post<{ buckets?: Array<{ bucketId: string; bucketName: string }> }>(account, "b2_list_buckets", { accountId: account.accountId });
  const bucket = listed.buckets?.find(item => item.bucketName === bucketName);
  if (!bucket) throw new Error("Configured Backblaze B2 bucket was not found for this key");
  return bucket.bucketId;
}

export async function configureBackblazeB2Cors(origins: string[]) {
  const primaryCredentials = getPrimaryB2Credentials();
  const masterCredentials = getPrimaryB2MasterCredentials();
  if (!masterCredentials.keyId || !masterCredentials.applicationKey) throw new Error("Temporary Backblaze B2 master key is not configured");
  const account = await authorizeB2(masterCredentials.keyId, masterCredentials.applicationKey);
  if (!account.storageApi.capabilities?.includes("writeBuckets")) throw new Error("Backblaze B2 master key cannot configure bucket CORS");
  const listed = await b2Post<{ buckets?: Array<{ bucketId: string; corsRules?: B2CorsRule[] }> }>(account, "b2_list_buckets", {
    accountId: account.accountId,
    bucketName: primaryCredentials.bucketName,
  });
  const bucket = listed.buckets?.[0];
  if (!bucket) throw new Error("Configured Backblaze B2 bucket was not found");

  const ruleName = "chyako-files-browser-direct";
  const allowedOrigins = Array.from(new Set(origins));
  const corsRules: B2CorsRule[] = [
    ...(bucket.corsRules ?? []).filter(rule => rule.corsRuleName !== ruleName),
    {
      corsRuleName: ruleName,
      allowedOrigins,
      allowedOperations: ["b2_upload_file", "b2_upload_part", "b2_download_file_by_name", "b2_download_file_by_id"],
      allowedHeaders: ["authorization", "content-type", "x-bz-file-name", "x-bz-content-sha1"],
      exposeHeaders: ["etag", "content-length", "content-range", "x-bz-content-sha1"],
      maxAgeSeconds: 3600,
    },
  ];
  const updated = await b2Post<{ corsRules?: B2CorsRule[] }>(account, "b2_update_bucket", {
    accountId: account.accountId,
    bucketId: bucket.bucketId,
    corsRules,
  });
  const rule = updated.corsRules?.find(item => item.corsRuleName === ruleName);
  if (!rule || !allowedOrigins.every(origin => rule.allowedOrigins?.includes(origin))) throw new Error("Backblaze B2 CORS rule was not saved");
  return { ruleName, allowedOrigins };
}

/** Configures the direct-upload CORS rule for a configured non-legacy B2 pool. */
export async function configureBackblazeB2PoolCors(pool: "primary" | "secondary" | "tertiary", origins: string[]) {
  const credentials = getB2CredentialsForPool(pool);
  if (!isConfigured(credentials)) throw new Error(`Backblaze B2 ${pool} pool is not configured`);
  const account = await authorizeB2(credentials.keyId, credentials.applicationKey);
  if (!account.storageApi.capabilities?.includes("writeBuckets")) {
    throw new Error(`Backblaze B2 ${pool} key must have writeBuckets access to configure browser uploads`);
  }
  const bucketId = await resolveBucketId(account, credentials.bucketName);
  const listed = await b2Post<{ buckets?: Array<{ bucketId: string; bucketName: string; corsRules?: B2CorsRule[] }> }>(account, "b2_list_buckets", {
    accountId: account.accountId,
    bucketId,
  });
  const bucket = listed.buckets?.find(item => item.bucketId === bucketId || item.bucketName === credentials.bucketName);
  if (!bucket) throw new Error(`Backblaze B2 ${pool} bucket was not found`);

  const ruleName = "chyako-files-browser-direct";
  const allowedOrigins = Array.from(new Set(origins));
  const corsRules: B2CorsRule[] = [
    ...(bucket.corsRules ?? []).filter(rule => rule.corsRuleName !== ruleName),
    {
      corsRuleName: ruleName,
      allowedOrigins,
      allowedOperations: ["b2_upload_file", "b2_upload_part", "b2_download_file_by_name", "b2_download_file_by_id"],
      allowedHeaders: ["authorization", "content-type", "x-bz-file-name", "x-bz-content-sha1"],
      exposeHeaders: ["etag", "content-length", "content-range", "x-bz-content-sha1"],
      maxAgeSeconds: 3600,
    },
  ];
  const updated = await b2Post<{ corsRules?: B2CorsRule[] }>(account, "b2_update_bucket", {
    accountId: account.accountId,
    bucketId,
    corsRules,
  });
  const rule = updated.corsRules?.find(item => item.corsRuleName === ruleName);
  if (!rule || !allowedOrigins.every(origin => rule.allowedOrigins?.includes(origin))) {
    throw new Error(`Backblaze B2 ${pool} CORS rule was not saved`);
  }
  return { pool, ruleName, allowedOrigins };
}

async function createBackblazeB2UploadTarget(relKey: string, pool: B2StoragePool, appendUniqueSuffix: boolean): Promise<B2UploadTarget> {
  const credentials = getB2CredentialsForPool(pool);
  const account = await getCachedB2Account(pool);
  if (account.storageApi.bucketName && account.storageApi.bucketName !== credentials.bucketName) {
    throw new Error("Backblaze B2 key is not restricted to the configured bucket");
  }
  const bucketId = await resolveBucketId(account, credentials.bucketName);
  const upload = await b2Post<{ uploadUrl?: string; authorizationToken?: string }>(account, "b2_get_upload_url", {
    bucketId,
  });
  if (!upload.uploadUrl || !upload.authorizationToken) throw new Error("Backblaze B2 returned no upload target");
  const keyPrefix = getB2KeyPrefix(pool);
  const normalizedKey = normalizeKey(relKey);
  const key = `${keyPrefix}${appendUniqueSuffix ? appendHashSuffix(normalizedKey) : normalizedKey}`;
  return {
    key,
    uploadUrl: upload.uploadUrl,
    uploadMethod: "POST",
    uploadHeaders: {
      Authorization: upload.authorizationToken,
      "X-Bz-File-Name": encodeURIComponent(key.slice(keyPrefix.length)),
      "X-Bz-Content-Sha1": "do_not_verify",
    },
  };
}

export async function createBackblazeB2Upload(relKey: string, pool: B2StoragePool = "primary"): Promise<B2UploadTarget> {
  return createBackblazeB2UploadTarget(relKey, pool, true);
}

/** Selects a ready configured pool and falls back when a warning threshold or B2 availability error requires it. */
export async function createBackblazeB2UploadWithFallback(relKey: string, options: { preferredPool?: B2ManagedStoragePool; warningBytesByPool?: Partial<Record<B2ManagedStoragePool, number>> } = {}): Promise<B2UploadPoolSelection> {
  const preferredPool = normalizeB2ManagedStoragePool(options.preferredPool);
  const candidates = getB2PoolCandidates(preferredPool);
  let lastError: unknown;

  for (const pool of candidates) {
    const credentials = getB2CredentialsForPool(pool);
    if (!isConfigured(credentials)) continue;
    const warningBytes = Math.max(0, options.warningBytesByPool?.[pool] ?? 0);
    const usage = await inspectBackblazeB2PoolUsage(pool);
    if (warningBytes > 0 && usage.status === "ready" && (usage.usedBytes ?? 0) >= warningBytes) continue;
    try {
      const target = await createBackblazeB2Upload(relKey, pool);
      return { ...target, pool, ...(pool !== preferredPool ? { fallbackFrom: preferredPool } : {}) };
    } catch (error) {
      lastError = error;
      if (!isRecoverableB2UploadFailure(error)) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("No configured Backblaze B2 storage pool is available for this upload");
}

/** Returns a one-time upload target for the exact B2 object key prepared earlier. */
export async function createBackblazeB2UploadForExistingKey(key: string): Promise<B2UploadTarget> {
  const normalizedKey = normalizeKey(key);
  if (!isBackblazeB2Key(normalizedKey)) throw new Error("Invalid Backblaze B2 object key");
  const pool = getB2StoragePoolForKey(normalizedKey);
  const prefix = getB2KeyPrefix(pool);
  return createBackblazeB2UploadTarget(normalizedKey.slice(prefix.length), pool, false);
}

export async function getBackblazeB2DownloadUrl(relKey: string, downloadName?: string): Promise<string> {
  if (!isBackblazeB2Key(relKey)) throw new Error("Invalid Backblaze B2 object key");
  const pool = getB2StoragePoolForKey(relKey);
  const credentials = getB2CredentialsForPool(pool);
  const account = await getCachedB2Account(pool);
  const bucketId = await resolveBucketId(account, credentials.bucketName);
  const fileName = relKey.slice(getB2KeyPrefix(pool).length);
  const cacheKey = `${pool}:${bucketId}:${fileName}`;
  const cachedAuthorization = b2DownloadAuthorizationCache.get(cacheKey);
  let authorizationToken = cachedAuthorization && cachedAuthorization.expiresAt > Date.now() ? cachedAuthorization.authorizationToken : undefined;
  if (!authorizationToken) {
    const inFlight = b2DownloadAuthorizationRequests.get(cacheKey);
    const request = inFlight ?? b2Post<{ authorizationToken?: string }>(account, "b2_get_download_authorization", {
      bucketId,
      fileNamePrefix: fileName,
      validDurationInSeconds: 60 * 60,
    }).then(authorization => {
      if (!authorization.authorizationToken) throw new Error("Backblaze B2 returned no download authorization");
      b2DownloadAuthorizationCache.set(cacheKey, { authorizationToken: authorization.authorizationToken, expiresAt: Date.now() + B2_DOWNLOAD_AUTH_CACHE_MS });
      return authorization.authorizationToken;
    }).finally(() => b2DownloadAuthorizationRequests.delete(cacheKey));
    if (!inFlight) b2DownloadAuthorizationRequests.set(cacheKey, request);
    authorizationToken = await request;
  }
  if (!account.storageApi.downloadUrl) throw new Error("Backblaze B2 returned no download configuration");
  const encodedPath = fileName.split("/").map(segment => encodeURIComponent(segment)).join("/");
  const url = new URL(`file/${encodeURIComponent(credentials.bucketName)}/${encodedPath}`, `${account.storageApi.downloadUrl}/`);
  url.searchParams.set("Authorization", authorizationToken);
  if (downloadName) url.searchParams.set("response-content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`);
  return url.toString();
}

export async function deleteBackblazeB2FileVersion(fileName: string, fileId: string, pool: B2StoragePool = "primary"): Promise<void> {
  const credentials = getB2CredentialsForPool(pool);
  const account = await authorizeB2(credentials.keyId, credentials.applicationKey);
  if (!account.storageApi.capabilities?.includes("deleteFiles")) throw new Error("Backblaze B2 key does not have file deletion access");
  await b2Post(account, "b2_delete_file_version", { fileName, fileId });
}

/** Permanently removes every stored B2 version for a managed object key. */
export async function deleteBackblazeB2Object(key: string): Promise<void> {
  const normalizedKey = normalizeKey(key);
  if (!isBackblazeB2Key(normalizedKey)) throw new Error("Invalid Backblaze B2 object key");
  const pool = getB2StoragePoolForKey(normalizedKey);
  const credentials = getB2CredentialsForPool(pool);
  const account = await getCachedB2Account(pool);
  if (!account.storageApi.capabilities?.includes("listFiles") || !account.storageApi.capabilities.includes("deleteFiles")) {
    throw new Error("Backblaze B2 key must have listFiles and deleteFiles access to remove stored files");
  }
  const bucketId = await resolveBucketId(account, credentials.bucketName);
  const prefix = getB2KeyPrefix(pool);
  const fileName = normalizedKey.slice(prefix.length);
  let startFileName: string | undefined;
  let startFileId: string | undefined;
  const fileIds = new Set<string>();
  do {
    const listed = await b2Post<{ files?: Array<{ fileId?: string; fileName?: string }>; nextFileName?: string | null; nextFileId?: string | null }>(account, "b2_list_file_versions", {
      bucketId,
      prefix: fileName,
      maxFileCount: 1000,
      ...(startFileName ? { startFileName } : {}),
      ...(startFileId ? { startFileId } : {}),
    });
    for (const version of listed.files ?? []) {
      if (version.fileName === fileName && version.fileId) fileIds.add(version.fileId);
    }
    startFileName = listed.nextFileName ?? undefined;
    startFileId = listed.nextFileId ?? undefined;
  } while (startFileName === fileName && Boolean(startFileId));
  for (const fileId of Array.from(fileIds)) {
    await b2Post(account, "b2_delete_file_version", { fileName, fileId });
  }
  const cacheSuffix = `:${fileName}`;
  for (const cacheKey of Array.from(b2DownloadAuthorizationCache.keys())) {
    if (cacheKey.startsWith(`${pool}:`) && cacheKey.endsWith(cacheSuffix)) b2DownloadAuthorizationCache.delete(cacheKey);
  }
  if (pool !== "legacy") b2UsageCache.delete(pool);
}
