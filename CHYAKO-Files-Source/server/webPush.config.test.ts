import { describe, expect, it } from "vitest";

function decodeUrlBase64(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, "base64");
}

describe("Web Push VAPID configuration", () => {
  it("provides a valid public and private VAPID key pair", () => {
    const publicKey = process.env.VAPID_PUBLIC_KEY ?? "";
    const privateKey = process.env.VAPID_PRIVATE_KEY ?? "";

    expect(publicKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(privateKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeUrlBase64(publicKey)).toHaveLength(65);
    expect(decodeUrlBase64(privateKey)).toHaveLength(32);
  });
});
