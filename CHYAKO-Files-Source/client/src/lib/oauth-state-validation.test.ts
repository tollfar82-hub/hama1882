import { describe, expect, it } from "vitest";
import { encodeOAuthState, hasValidOAuthStateNonce } from "@shared/const";

describe("OAuth callback nonce validation", () => {
  it("accepts only the callback state created with the browser's matching one-time nonce", () => {
    const state = encodeOAuthState({ redirectUri: "https://chyakofiles-w6azt2br.manus.space/api/oauth/callback", nonce: "mobile-nonce" });
    expect(hasValidOAuthStateNonce(state, "mobile-nonce")).toBe(true);
  });

  it("rejects missing, malformed, and mismatched callback state values", () => {
    const state = encodeOAuthState({ redirectUri: "https://chyakofiles-w6azt2br.manus.space/api/oauth/callback", nonce: "mobile-nonce" });
    expect(hasValidOAuthStateNonce(state, "different-nonce")).toBe(false);
    expect(hasValidOAuthStateNonce(state, undefined)).toBe(false);
    expect(hasValidOAuthStateNonce("not-valid-base64", "mobile-nonce")).toBe(false);
  });
});
