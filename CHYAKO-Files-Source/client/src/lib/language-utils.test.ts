import { describe, expect, it } from "vitest";
import { getStableDocumentDirection, resolveLanguage } from "./language-utils";

describe("language preference", () => {
  it("selects English from the persisted preference or an explicit request and defaults to Sorani", () => {
    expect(resolveLanguage(null, null)).toBe("ckb");
    expect(resolveLanguage("en", null)).toBe("en");
    expect(resolveLanguage(null, "en")).toBe("en");
  });
});

describe("language layout direction", () => {
  it("keeps the physical page layout stable while text language changes", () => {
    expect(getStableDocumentDirection()).toBe("ltr");
  });
});
