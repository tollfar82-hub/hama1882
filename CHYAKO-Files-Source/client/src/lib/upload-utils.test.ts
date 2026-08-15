import { describe, expect, it } from "vitest";
import { getFirstDroppedFile, getPreviewVideoMimeType, isPreviewVideo, requiresCover } from "./upload-utils";

describe("upload drop helpers", () => {
  it("selects the first dropped file and handles an empty drop safely", () => {
    const file = { name: "archive.zip", type: "application/zip" } as File;
    expect(getFirstDroppedFile({ 0: file, length: 1 })).toBe(file);
    expect(getFirstDroppedFile({ length: 0 })).toBeNull();
  });

  it("requires a cover for general files and not for uploaded images", () => {
    expect(requiresCover({ type: "application/pdf" })).toBe(true);
    expect(requiresCover({ type: "image/webp" })).toBe(false);
    expect(requiresCover(null)).toBe(true);
  });

  it("accepts only video files as explanatory preview videos", () => {
    expect(isPreviewVideo({ type: "video/mp4" })).toBe(true);
    expect(isPreviewVideo({ type: "image/webp" })).toBe(false);
    expect(isPreviewVideo(null)).toBe(false);
  });

  it("recognizes MOV preview videos when Safari omits the MIME type", () => {
    expect(getPreviewVideoMimeType({ name: "ScreenRecording.mov", type: "" })).toBe("video/quicktime");
    expect(isPreviewVideo({ name: "ScreenRecording.mov", type: "" })).toBe(true);
  });
});
