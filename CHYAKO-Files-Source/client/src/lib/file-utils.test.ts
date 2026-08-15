import { describe, expect, it } from "vitest";
import { filterMediaFiles, formatBytes, formatDuration, formatFullDateTime, getDirectDownloadTarget, getDownloadPath, getMediaKind, getMediaPreviewPath, isGoogleDriveDownloadUrl, uniqueFilesById } from "./file-utils";

describe("file presentation utilities", () => {
  it("formats byte values in Kurdish file units", () => {
    expect(formatBytes(0)).toBe("٠ بایت");
    expect(formatBytes(1024)).toContain("ک.ب");
    expect(formatBytes(1024 * 1024)).toContain("م.ب");
  });

  it("formats file sizes and publication times for English mode", () => {
    expect(formatBytes(1024 * 1024, "en")).toContain("MB");
    expect(formatFullDateTime("2026-08-13T10:30:45.000Z", "en")).toContain("2026");
  });

  it("formats elapsed and remaining durations for the progress display", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(19)).toBe("19 چرکە");
    expect(formatDuration(75)).toBe("1 خولەک و 15 چرکە");
  });

  it("formats transfer durations for English feedback", () => {
    expect(formatDuration(19, "en")).toBe("19s");
    expect(formatDuration(75, "en")).toBe("1m 15s");
  });

  it("formats a full publication date and time for public file cards", () => {
    const result = formatFullDateTime("2026-08-13T10:30:45.000Z");
    expect(result).toContain("ئاب");
    expect(result).not.toContain("tebaxa");
    expect(result).toContain("٢٠٢٦");
    expect(result).toMatch(/٤٥/);
  });

  it("builds only valid public direct-download paths", () => {
    expect(getDownloadPath(42)).toBe("/download/42");
    expect(() => getDownloadPath(0)).toThrow("Invalid file identifier");
    expect(() => getDownloadPath(3.5)).toThrow("Invalid file identifier");
  });

  it("prefers an owner-supplied IPA URL while retaining the storage-backed direct route as fallback", () => {
    expect(getDirectDownloadTarget(42, "https://downloads.example.com/chyako.ipa")).toBe("https://downloads.example.com/chyako.ipa");
    expect(getDirectDownloadTarget(42, "https://drive.google.com/file/d/abc123/view")).toBe("/download/42");
    expect(isGoogleDriveDownloadUrl("https://drive.google.com/file/d/abc123/view")).toBe(true);
    expect(isGoogleDriveDownloadUrl("https://docs.google.com/uc?id=abc123")).toBe(true);
    expect(isGoogleDriveDownloadUrl("https://downloads.example.com/chyako.ipa")).toBe(false);
    expect(getDirectDownloadTarget(42, null)).toBe("/download/42");
    expect(getDirectDownloadTarget(42)).toBe("/download/42");
  });

  it("classifies image, video, and general file MIME types for gallery presentation", () => {
    expect(getMediaKind("image/webp")).toBe("image");
    expect(getMediaKind("video/mp4")).toBe("video");
    expect(getMediaKind("application/pdf")).toBe("file");
    expect(getMediaPreviewPath(12)).toBe("/media/12");
    expect(getMediaPreviewPath(12, "cover")).toBe("/media/12?asset=cover");
    expect(getMediaPreviewPath(12, "preview")).toBe("/media/12?asset=preview");
  });

  it("filters media cards by a typed search and selected media kind", () => {
    const files = [
      { name: "Kurdistan.png", mimeType: "image/png" },
      { name: "intro.mp4", mimeType: "video/mp4" },
      { name: "guide.pdf", mimeType: "application/pdf" },
    ];

    expect(filterMediaFiles(files, "kurd")).toEqual([files[0]]);
    expect(filterMediaFiles(files, "", "video")).toEqual([files[1]]);
    expect(filterMediaFiles(files, "guide", "file")).toEqual([files[2]]);
  });

  it("keeps one stable card for every file identifier so React keys remain unique", () => {
    const files = [
      { id: 1, name: "first.pdf", mimeType: "application/pdf" },
      { id: 1, name: "repeated.pdf", mimeType: "application/pdf" },
      { id: 2, name: "other.png", mimeType: "image/png" },
    ];

    expect(uniqueFilesById(files)).toEqual([files[0], files[2]]);
  });
});
