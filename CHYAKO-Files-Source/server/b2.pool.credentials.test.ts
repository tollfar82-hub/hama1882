import { describe, expect, it } from "vitest";

type Pool = { name: string; bucketName?: string; keyId?: string; applicationKey?: string };

const pools: Pool[] = [1].map(number => ({
  name: `B2 pool ${number}`,
  bucketName: process.env[`B2_POOL_${number}_BUCKET_NAME`],
  keyId: process.env[`B2_POOL_${number}_KEY_ID`],
  applicationKey: process.env[`B2_POOL_${number}_APPLICATION_KEY`],
}));

describe("Backblaze B2 failover pools", () => {
  for (const pool of pools) {
    it(`authorizes ${pool.name} for its configured bucket`, async () => {
      expect(pool.bucketName).toBeTruthy();
      expect(pool.keyId).toBeTruthy();
      expect(pool.applicationKey).toBeTruthy();

      const authorization = Buffer.from(`${pool.keyId}:${pool.applicationKey}`).toString("base64");
      const response = await fetch("https://api.backblazeb2.com/b2api/v3/b2_authorize_account", {
        headers: { Authorization: `Basic ${authorization}` },
      });
      const responseText = await response.text();
      expect(response.ok, `${pool.name} authorization failed (${response.status}): ${responseText}`).toBe(true);
      const payload = JSON.parse(responseText) as { apiInfo?: { storageApi?: { bucketName?: string | null; bucketId?: string | null; capabilities?: string[] } } };
      const storageApi = payload.apiInfo?.storageApi;
      if (storageApi?.bucketName) expect(storageApi.bucketName).toBe(pool.bucketName);
      expect(storageApi?.capabilities).toEqual(expect.arrayContaining(["listFiles", "readFiles", "writeFiles", "deleteFiles"]));
    }, 30_000);
  }
});
