import { describe, expect, it } from "vitest";
import { isValidDirectDownloadUrl } from "./directDownloadUrl";

describe("direct download URL validation", () => {
  it("accepts HTTPS file links and iOS itms-services manifest links served over HTTPS", () => {
    expect(isValidDirectDownloadUrl("https://downloads.example.com/app.ipa")).toBe(true);
    expect(isValidDirectDownloadUrl("itms-services://?action=download-manifest&url=https%3A%2F%2Fdownloads.example.com%2Fmanifest.plist")).toBe(true);
  });

  it("rejects malformed, unsafe, and incomplete direct download links", () => {
    expect(isValidDirectDownloadUrl("http://downloads.example.com/app.ipa")).toBe(false);
    expect(isValidDirectDownloadUrl("itms-services://?action=download-manifest&url=http%3A%2F%2Fdownloads.example.com%2Fmanifest.plist")).toBe(false);
    expect(isValidDirectDownloadUrl("itms-services://?action=other&url=https%3A%2F%2Fdownloads.example.com%2Fmanifest.plist")).toBe(false);
    expect(isValidDirectDownloadUrl("not a link")).toBe(false);
  });
});
