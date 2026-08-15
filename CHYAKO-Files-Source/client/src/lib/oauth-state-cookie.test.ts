import { describe, expect, it } from "vitest";
import { OAUTH_STATE_COOKIE } from "@shared/const";
import { createOAuthStateCookie } from "./oauth-state-cookie";

describe("OAuth state cookie", () => {
  it("uses a secure first-party Lax cookie so a top-level mobile callback keeps its one-time nonce", () => {
    expect(createOAuthStateCookie("nonce-123")).toBe(`${OAUTH_STATE_COOKIE}=nonce-123; Path=/; Max-Age=600; SameSite=Lax; Secure`);
  });
});
