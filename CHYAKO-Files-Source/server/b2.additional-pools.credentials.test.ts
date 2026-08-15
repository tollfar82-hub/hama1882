import { describe, expect, it } from "vitest";
import { configureBackblazeB2PoolCors, createBackblazeB2Upload, createBackblazeB2UploadWithFallback, getBackblazeB2StoragePoolUsage, listBackblazeB2PoolObjects, verifyBackblazeB2PoolListAccess } from "./backblazeB2";

const additionalPools = [
  { pool: "secondary" as const, bucketName: process.env.B2_POOL_2_BUCKET_NAME },
  { pool: "tertiary" as const, bucketName: process.env.B2_POOL_3_BUCKET_NAME },
];

describe("additional Backblaze B2 pools", () => {
  it("reports non-sensitive live byte and object usage for every configured pool", async () => {
    const usage = await getBackblazeB2StoragePoolUsage({ force: true });
    expect(usage).toHaveLength(3);
    expect(usage).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "primary", configured: true, status: "ready", objectCount: expect.any(Number), usedBytes: expect.any(Number) }),
      expect.objectContaining({ id: "secondary", configured: true, status: "ready", objectCount: expect.any(Number), usedBytes: expect.any(Number) }),
      expect.objectContaining({ id: "tertiary", configured: true, status: "ready", objectCount: expect.any(Number), usedBytes: expect.any(Number) }),
    ]));
    const serialized = JSON.stringify(usage);
    expect(serialized).not.toContain(process.env.B2_POOL_2_APPLICATION_KEY ?? "__missing__");
    expect(serialized).not.toContain(process.env.B2_POOL_3_APPLICATION_KEY ?? "__missing__");
  }, 30_000);

  it("honors the preferred pool warning threshold using current live usage", async () => {
    const usage = await getBackblazeB2StoragePoolUsage();
    const primaryUsedBytes = usage.find(entry => entry.id === "primary")?.usedBytes ?? 0;
    const target = await createBackblazeB2UploadWithFallback("files/chyako-auto-fallback-check.bin", {
      preferredPool: "primary",
      warningBytesByPool: { primary: primaryUsedBytes > 0 ? primaryUsedBytes : 1 },
    });
    if (primaryUsedBytes > 0) {
      expect(target.pool).toBe("secondary");
      expect(target.fallbackFrom).toBe("primary");
      expect(target.key).toMatch(/^b2p2\/files\//);
    } else {
      expect(target.pool).toBe("primary");
      expect(target.fallbackFrom).toBeUndefined();
      expect(target.key).toMatch(/^b2p1\/files\//);
    }
  }, 30_000);

  it("lists owner-manageable B2 objects without credentials", async () => {
    const objects = await listBackblazeB2PoolObjects("primary", 20);
    expect(Array.isArray(objects)).toBe(true);
    expect(JSON.stringify(objects)).not.toContain(process.env.B2_POOL_1_APPLICATION_KEY ?? "__missing__");
    for (const object of objects) {
      expect(object.key).toMatch(/^b2p1\//);
      expect(object.size).toBeGreaterThanOrEqual(0);
    }
  }, 30_000);

  for (const entry of additionalPools) {
    it(`authenticates ${entry.pool} and safely lists its configured bucket`, async () => {
      expect(entry.bucketName).toBeTruthy();
      const result = await verifyBackblazeB2PoolListAccess(entry.pool);
      expect(result).toMatchObject({ healthy: true, pool: entry.pool, bucketName: entry.bucketName, listAccess: true });
      expect(new Date(result.checkedAt).getTime()).toBeGreaterThan(0);
    }, 20_000);

    it(`provides a browser-upload target with CORS for ${entry.pool}`, async () => {
      await configureBackblazeB2PoolCors(entry.pool, ["https://chyakofiles-w6azt2br.manus.space"]);
      const target = await createBackblazeB2Upload(`files/chyako-${entry.pool}-cors-check.bin`, entry.pool);
      expect(target.key).toMatch(new RegExp(`^b2p${entry.pool === "secondary" ? "2" : "3"}/files/`));
      const response = await fetch(target.uploadUrl, {
        method: "OPTIONS",
        headers: {
          Origin: "https://chyakofiles-w6azt2br.manus.space",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "authorization,content-type,x-bz-file-name,x-bz-content-sha1",
        },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("access-control-allow-origin")).toBe("https://chyakofiles-w6azt2br.manus.space");
    }, 20_000);
  }
});
