import { describe, expect, it } from "vitest";
import { canShowDownloadCompletionNotification, urlBase64ToUint8Array } from "./web-push-client";

describe("Web Push browser helpers", () => {
  it("converts a VAPID URL-safe public key to the 65-byte application-server key", () => {
    const key = "BFxxosGkzX8wKWgkt51MeHzQlBufkLibXO6uhHdcOPil5sVBg7gn77gKCpZFsPi9aVsiOAFVpiV5o87T4Pfjask";
    expect(urlBase64ToUint8Array(key)).toHaveLength(65);
  });

  it("uses persistent completion notices only after the visitor has granted web-push permission", () => {
    expect(canShowDownloadCompletionNotification(true, "granted")).toBe(true);
    expect(canShowDownloadCompletionNotification(true, "default")).toBe(false);
    expect(canShowDownloadCompletionNotification(false, "granted")).toBe(false);
  });
});
