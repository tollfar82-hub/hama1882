import { describe, expect, it } from "vitest";
import { getStorageDownloadErrorMessage, isBackblazeDownloadCapError } from "./storage-download-error";

describe("Backblaze download-cap errors", () => {
  const capError = "AccessDenied Cannot download file, download bandwidth or transaction (Class B) cap exceeded.";

  it("recognizes the storage provider cap response", () => {
    expect(isBackblazeDownloadCapError(capError)).toBe(true);
  });

  it("recognizes the raw B2 JSON cap response shown by a browser-owned download", () => {
    const rawJson = '{"code":"download_cap_exceeded","message":"Cannot download file, download bandwidth or transaction (Class B) cap exceeded.","status":403}';
    expect(isBackblazeDownloadCapError(rawJson)).toBe(true);
  });

  it("gives the visitor an actionable Kurdish explanation", () => {
    expect(getStorageDownloadErrorMessage(403, capError, "ckb")).toContain("Backblaze");
  });
});
