import { describe, expect, it } from "vitest";
import { shouldPreferDirectStorageUpload, shouldUseDirectStorageUpload } from "./upload-transport";

describe("upload transport preference", () => {
  it("prefers direct storage uploads on the published Manus domain", () => {
    expect(shouldPreferDirectStorageUpload("https://chyakofiles-w6azt2br.manus.space")).toBe(true);
  });

  it("keeps the authenticated proxy fallback for preview and invalid origins", () => {
    expect(shouldPreferDirectStorageUpload("https://3000-example.us1.manus.computer")).toBe(false);
    expect(shouldPreferDirectStorageUpload("not-a-url")).toBe(false);
  });

  it("uses direct storage for private owner links after their server-side capability check", () => {
    expect(shouldUseDirectStorageUpload("https://chyakofiles-w6azt2br.manus.space", true)).toBe(true);
    expect(shouldUseDirectStorageUpload("https://chyakofiles-w6azt2br.manus.space", false)).toBe(true);
    expect(shouldUseDirectStorageUpload("https://3000-example.us1.manus.computer", true)).toBe(false);
  });
});
