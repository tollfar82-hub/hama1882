import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { getSessionCookieOptions } from "./_core/cookies";

describe("session cookie options", () => {
  it("uses a secure first-party Lax cookie for an HTTPS OAuth callback", () => {
    const options = getSessionCookieOptions({ protocol: "https", headers: {} } as Request);
    expect(options).toMatchObject({ httpOnly: true, path: "/", sameSite: "lax", secure: true });
  });

  it("honors the HTTPS forwarding header used by the production gateway", () => {
    const options = getSessionCookieOptions({ protocol: "http", headers: { "x-forwarded-proto": "https" } } as Request);
    expect(options.secure).toBe(true);
  });
});
