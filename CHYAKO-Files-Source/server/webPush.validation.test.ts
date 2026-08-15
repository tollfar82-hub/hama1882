import { describe, expect, it } from "vitest";
import { isApprovedPushEndpoint } from "./webPush.validation";

describe("Web Push endpoint validation", () => {
  it("accepts recognized browser push providers", () => {
    expect(isApprovedPushEndpoint("https://fcm.googleapis.com/fcm/send/example")).toBe(true);
    expect(isApprovedPushEndpoint("https://web.push.apple.com/QH123/example")).toBe(true);
  });

  it("rejects non-HTTPS and arbitrary endpoints", () => {
    expect(isApprovedPushEndpoint("http://fcm.googleapis.com/fcm/send/example")).toBe(false);
    expect(isApprovedPushEndpoint("https://example.com/collect")).toBe(false);
  });
});
