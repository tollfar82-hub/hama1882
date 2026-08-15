import { describe, expect, it } from "vitest";
import { configureBackblazeB2Cors, createBackblazeB2Upload, createBackblazeB2UploadForExistingKey, deleteBackblazeB2FileVersion, deleteBackblazeB2Object, getBackblazeB2DownloadUrl, verifyPrimaryBackblazeB2Health } from "./backblazeB2";

const keyId = process.env.B2_KEY_ID;
const applicationKey = process.env.B2_APPLICATION_KEY;
const bucketName = process.env.B2_BUCKET_NAME;
const masterKeyId = process.env.B2_MASTER_KEY_ID;
const masterApplicationKey = process.env.B2_MASTER_APPLICATION_KEY;
const websiteOrigin = "https://chyakofiles-w6azt2br.manus.space";
const developmentOrigin = "https://3000-io6awpg9brw5o69qme3iz-59d942cc.us1.manus.computer";

describe("Backblaze B2 credentials", () => {
  it("authorizes the restricted key for the configured bucket", async () => {
    expect(keyId).toBeTruthy();
    expect(applicationKey).toBeTruthy();
    expect(bucketName).toBeTruthy();

    const authorization = Buffer.from(`${keyId}:${applicationKey}`).toString("base64");
    const response = await fetch("https://api.backblazeb2.com/b2api/v3/b2_authorize_account", {
      headers: { Authorization: `Basic ${authorization}` },
    });
    expect(response.ok).toBe(true);

    const payload = await response.json() as { apiInfo?: { storageApi?: { bucketId?: string | null; bucketName?: string | null; capabilities?: string[] } } };
    const storageApi = payload.apiInfo?.storageApi;
    expect(bucketName).toBeTruthy();
    expect(storageApi?.bucketId).toBeTruthy();
    expect(storageApi?.bucketName).toBe(bucketName);
    expect(storageApi?.capabilities).toEqual(expect.arrayContaining(["listFiles", "readFiles", "writeFiles", "deleteFiles"]));
  }, 20_000);

  it("creates a short-lived direct browser upload target", async () => {
    const target = await createBackblazeB2Upload("files/b2-upload-target-test.bin");
    expect(target.key).toMatch(/^b2p1\/files\/b2-upload-target-test_[a-f0-9]{8}\.bin$/);
    expect(new URL(target.uploadUrl).hostname).toMatch(/\.backblaze\.com$/);
    expect(target.uploadMethod).toBe("POST");
    expect(target.uploadHeaders.Authorization).toBeTruthy();
  }, 20_000);

  it("preserves a prepared primary-pool key when a server upload proxy needs to resume it", async () => {
    const preparedKey = "b2p1/files/prepared-fallback-file.dylib";
    const target = await createBackblazeB2UploadForExistingKey(preparedKey);

    expect(target.key).toBe(preparedKey);
    expect(decodeURIComponent(target.uploadHeaders["X-Bz-File-Name"] ?? "")).toBe("files/prepared-fallback-file.dylib");
  }, 20_000);

  it("verifies the active primary B2 pool without uploading test file bytes", async () => {
    const health = await verifyPrimaryBackblazeB2Health();

    expect(health).toMatchObject({ healthy: true, pool: "primary", readAccess: true, writeAccess: true });
    expect(health.deleteAccess).toBe(true);
    expect(health.bucketName).toBe(process.env.B2_POOL_1_BUCKET_NAME ?? bucketName);
    expect(new Date(health.checkedAt).getTime()).toBeGreaterThan(0);
  }, 20_000);

  it("authorizes the temporary master key for one-time CORS setup", async () => {
    expect(masterKeyId).toBeTruthy();
    expect(masterApplicationKey).toBeTruthy();
    const authorization = Buffer.from(`${masterKeyId}:${masterApplicationKey}`).toString("base64");
    const response = await fetch("https://api.backblazeb2.com/b2api/v3/b2_authorize_account", {
      headers: { Authorization: `Basic ${authorization}` },
    });
    expect(response.ok).toBe(true);
    const payload = await response.json() as { apiInfo?: { storageApi?: { capabilities?: string[] } } };
    expect(payload.apiInfo?.storageApi?.capabilities).toEqual(expect.arrayContaining(["writeBuckets"]));
  }, 20_000);

  it("configures B2 CORS for direct browser uploads from the website", async () => {
    const result = await configureBackblazeB2Cors([websiteOrigin, developmentOrigin]);
    expect(result.allowedOrigins).toEqual(expect.arrayContaining([websiteOrigin, developmentOrigin]));
  }, 30_000);

  it("accepts the website CORS preflight for a direct B2 upload target", async () => {
    const target = await createBackblazeB2Upload("files/b2-cors-preflight-test.bin");
    const response = await fetch(target.uploadUrl, {
      method: "OPTIONS",
      headers: {
        Origin: websiteOrigin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type,x-bz-file-name,x-bz-content-sha1",
      },
    });
    expect(response.ok).toBe(true);
    expect(response.headers.get("access-control-allow-origin")).toBe(websiteOrigin);
  }, 20_000);

  it("uploads and downloads a small direct-browser verification file", async () => {
    const target = await createBackblazeB2Upload("files/b2-browser-roundtrip-test.txt");
    const body = "CHYAKO Files B2 browser round-trip verification";
    const uploaded = await fetch(target.uploadUrl, {
      method: target.uploadMethod,
      headers: { "Content-Type": "text/plain", ...target.uploadHeaders },
      body,
    });
    expect(uploaded.ok).toBe(true);
    const metadata = await uploaded.json() as { fileId?: string; fileName?: string };
    expect(metadata.fileId).toBeTruthy();
    expect(metadata.fileName).toBeTruthy();

    try {
      const downloadUrl = await getBackblazeB2DownloadUrl(target.key, "b2-browser-roundtrip-test.txt");
      const downloaded = await fetch(downloadUrl);
      const responseText = await downloaded.text();
      expect(downloaded.ok, `B2 download failed (${downloaded.status}): ${responseText}`).toBe(true);
      expect(responseText).toBe(body);
    } finally {
      await deleteBackblazeB2Object(target.key);
    }
  }, 40_000);

  it("reuses a short-lived download authorization for the same B2 object", async () => {
    const target = await createBackblazeB2Upload("files/b2-download-cache-test.txt");
    const uploaded = await fetch(target.uploadUrl, {
      method: target.uploadMethod,
      headers: { "Content-Type": "text/plain", ...target.uploadHeaders },
      body: "cache verification",
    });
    expect(uploaded.ok).toBe(true);
    const metadata = await uploaded.json() as { fileId?: string; fileName?: string };

    try {
      const firstUrl = await getBackblazeB2DownloadUrl(target.key);
      const secondUrl = await getBackblazeB2DownloadUrl(target.key);
      expect(secondUrl).toBe(firstUrl);
    } finally {
      if (metadata.fileId && metadata.fileName) await deleteBackblazeB2FileVersion(metadata.fileName, metadata.fileId);
    }
  }, 40_000);
});
