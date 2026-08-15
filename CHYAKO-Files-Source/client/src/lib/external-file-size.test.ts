import { describe, expect, it } from "vitest";
import { parseExternalFileSize } from "./external-file-size";

describe("parseExternalFileSize", () => {
  it("accepts a mobile-entered megabyte value such as 3585", () => {
    expect(parseExternalFileSize("3585", "MB")).toBe(3585 * 1024 * 1024);
  });

  it("accepts decimal and localized digit values in the chosen unit", () => {
    expect(parseExternalFileSize("3.5", "GB")).toBe(Math.round(3.5 * 1024 * 1024 * 1024));
    expect(parseExternalFileSize("٣٥٨٥", "MB")).toBe(3585 * 1024 * 1024);
  });

  it("rejects empty, negative, and malformed values", () => {
    expect(parseExternalFileSize("", "MB")).toBeNull();
    expect(parseExternalFileSize("-3", "GB")).toBeNull();
    expect(parseExternalFileSize("3 GB", "GB")).toBeNull();
  });
});
