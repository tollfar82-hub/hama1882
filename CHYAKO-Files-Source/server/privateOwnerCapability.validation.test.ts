import { describe, expect, it } from "vitest";
import { collectB2AssetKeys, validatePrivateOwnerFinalize } from "./privateOwnerCapability";

describe("private owner finalize validation", () => {
  it("accepts a mobile publication with b2p1 file, cover, preview, and second-level expiration", () => {
    const result = validatePrivateOwnerFinalize({
      name: "Example release.dylib",
      fileSize: 5_000_000,
      mimeType: "application/octet-stream",
      fileKey: "b2p1/files/0f3b33a4-example-release.dylib",
      coverKey: "b2p1/covers/4f2ac3e7-cover.png",
      previewVideoKey: "b2p1/previews/0c3d16ee-preview.mp4",
      note: "Mobile validation release",
      downloadActionMode: "both",
      showCopyLink: 1,
      keyInfo: "CHYAKO-2026",
      keyInfoLabel: "Password",
      expirationLabel: "Limited release",
      expiresAt: new Date(Date.now() + 20_000).toISOString(),
    });

    expect(result.success).toBe(true);
  });

  it("continues to reject an upload key that escapes a storage prefix", () => {
    const result = validatePrivateOwnerFinalize({
      name: "Invalid release.dylib",
      fileSize: 1,
      mimeType: "application/octet-stream",
      fileKey: "b2p1/../private.txt",
    });

    expect(result.success).toBe(false);
  });

  it("collects each stored B2 asset once while never sending external files to B2 cleanup", () => {
    expect(collectB2AssetKeys({
      fileKey: "b2p1/files/release.ipa",
      coverKey: "b2p1/covers/release.png",
      previewVideoKey: "b2p1/files/release.ipa",
    })).toEqual(["b2p1/files/release.ipa", "b2p1/covers/release.png"]);
    expect(collectB2AssetKeys({
      fileKey: "external/google-drive/release",
      coverKey: null,
      previewVideoKey: null,
    })).toEqual([]);
  });
});
