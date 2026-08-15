import { describe, expect, it } from "vitest";

describe("primary Backblaze B2 master key", () => {
  it("authorizes the primary storage account with bucket-configuration access", async () => {
    const keyId = process.env.B2_POOL_1_MASTER_KEY_ID;
    const applicationKey = process.env.B2_POOL_1_MASTER_APPLICATION_KEY;
    expect(keyId).toBeTruthy();
    expect(applicationKey).toBeTruthy();
    const authorization = Buffer.from(`${keyId}:${applicationKey}`).toString("base64");
    const response = await fetch("https://api.backblazeb2.com/b2api/v3/b2_authorize_account", {
      headers: { Authorization: `Basic ${authorization}` },
    });
    const responseText = await response.text();
    expect(response.ok, `B2 primary master authorization failed (${response.status}): ${responseText}`).toBe(true);
    const payload = JSON.parse(responseText) as { apiInfo?: { storageApi?: { capabilities?: string[] } } };
    expect(payload.apiInfo?.storageApi?.capabilities).toEqual(expect.arrayContaining(["writeBuckets"]));
  }, 30_000);
});
