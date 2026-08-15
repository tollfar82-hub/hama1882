import { describe, expect, it } from "vitest";
import { isAcceptedUploadLength, isAllowedOwnerUploadKey, MAX_STREAMED_UPLOAD_BYTES } from "./ownerUploadProxy";

describe("owner streaming upload guard", () => {
  it("allows only file, cover, and explanatory preview-video keys created by the upload preparation flow", () => {
    expect(isAllowedOwnerUploadKey("files/abc-file_123.dylib")).toBe(true);
    expect(isAllowedOwnerUploadKey("covers/abc-cover_123.png")).toBe(true);
    expect(isAllowedOwnerUploadKey("previews/abc-preview-video.mp4")).toBe(true);
    expect(isAllowedOwnerUploadKey("b2/files/abc-file_123.dylib")).toBe(true);
    expect(isAllowedOwnerUploadKey("b2/covers/abc-cover_123.png")).toBe(true);
    expect(isAllowedOwnerUploadKey("b2p1/files/abc-file_123.dylib")).toBe(true);
    expect(isAllowedOwnerUploadKey("b2p1/covers/abc-cover_123.png")).toBe(true);
    expect(isAllowedOwnerUploadKey("b2p1/previews/abc-preview-video.mp4")).toBe(true);
    expect(isAllowedOwnerUploadKey("b2p2/files/next-pool-file.ipa")).toBe(true);
    expect(isAllowedOwnerUploadKey("b2p3/files/final-pool-file.ipa")).toBe(true);
    expect(isAllowedOwnerUploadKey("../users/private.txt")).toBe(false);
    expect(isAllowedOwnerUploadKey("b2/../users/private.txt")).toBe(false);
    expect(isAllowedOwnerUploadKey("b2p1/../users/private.txt")).toBe(false);
  });

  it("enforces the five-gigabyte streamed upload limit", () => {
    expect(isAcceptedUploadLength(1)).toBe(true);
    expect(isAcceptedUploadLength(MAX_STREAMED_UPLOAD_BYTES)).toBe(true);
    expect(isAcceptedUploadLength(MAX_STREAMED_UPLOAD_BYTES + 1)).toBe(false);
  });
});
