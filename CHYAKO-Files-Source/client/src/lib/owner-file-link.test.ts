import { describe, expect, it } from "vitest";
import { getOwnerFileShareLink } from "./owner-file-link";

describe("owner file share link", () => {
  it("uses a managed website download route for B2 files", () => {
    expect(getOwnerFileShareLink("https://chyakofiles.example", 42, null)).toBe("https://chyakofiles.example/download/42");
  });

  it("preserves an owner-provided direct link such as Google Drive", () => {
    expect(getOwnerFileShareLink("https://chyakofiles.example", 42, "https://drive.google.com/file/d/example/view")).toBe("https://drive.google.com/file/d/example/view");
  });
});
