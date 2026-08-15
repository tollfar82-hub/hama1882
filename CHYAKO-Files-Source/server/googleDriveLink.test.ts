import { describe, expect, it } from "vitest";
import { getGoogleDriveBrowserDownloadUrl, getGoogleDriveDownloadError, getGoogleDriveFileId, isGoogleDriveLink } from "./googleDriveLink";

describe("Google Drive link validation", () => {
  it("accepts common secure Google Drive share links", () => {
    expect(isGoogleDriveLink("https://drive.google.com/file/d/abc123/view?usp=sharing")).toBe(true);
    expect(isGoogleDriveLink("https://docs.google.com/uc?id=abc123&export=download")).toBe(true);
  });

  it("rejects malformed, insecure, or unrelated links", () => {
    expect(isGoogleDriveLink("http://drive.google.com/file/d/abc123/view")).toBe(false);
    expect(isGoogleDriveLink("https://example.com/file/d/abc123")).toBe(false);
    expect(isGoogleDriveLink("not a link")).toBe(false);
  });

  it("converts a shared file URL into a browser-native direct download URL", () => {
    expect(getGoogleDriveFileId("https://drive.google.com/file/d/13dgpPDFQGIdSFDh44mAI39A/view?usp=sharing")).toBe("13dgpPDFQGIdSFDh44mAI39A");
    expect(getGoogleDriveBrowserDownloadUrl("https://drive.google.com/file/d/13dgpPDFQGIdSFDh44mAI39A/view?usp=sharing")).toBe("https://drive.usercontent.google.com/download?id=13dgpPDFQGIdSFDh44mAI39A&export=download&confirm=t");
  });

  it("turns permission, quota, and HTML error pages into clear download errors", () => {
    expect(getGoogleDriveDownloadError(403, "text/html")).toContain("Anyone with the link");
    expect(getGoogleDriveDownloadError(429, "text/html")).toContain("quota");
    expect(getGoogleDriveDownloadError(200, "text/html; charset=utf-8")).toContain("error page");
    expect(getGoogleDriveDownloadError(206, "application/octet-stream")).toBeNull();
  });
});
