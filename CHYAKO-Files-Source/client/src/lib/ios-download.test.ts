import { describe, expect, it } from "vitest";
import { canPrepareFileForIosShare, isIosHomeScreenWebApp, shouldUseIosExternalSafariHandoff } from "./ios-download";

describe("iOS Home Screen download routing", () => {
  it("detects an iPhone Home Screen web app but not ordinary Safari", () => {
    const iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
    expect(isIosHomeScreenWebApp(iPhone, 5, true, false)).toBe(true);
    expect(isIosHomeScreenWebApp(iPhone, 5, false, false)).toBe(false);
  });

  it("uses native file sharing only for sizes safe to stage in memory", () => {
    expect(canPrepareFileForIosShare(966 * 1024)).toBe(true);
    expect(canPrepareFileForIosShare(67.2 * 1024 * 1024)).toBe(true);
    expect(canPrepareFileForIosShare(97 * 1024 * 1024)).toBe(false);
    expect(canPrepareFileForIosShare(3.64 * 1024 * 1024 * 1024)).toBe(false);
  });

  it("uses a Safari handoff for external download providers such as Google Drive", () => {
    expect(shouldUseIosExternalSafariHandoff(true, "https://drive.google.com/download")).toBe(true);
    expect(shouldUseIosExternalSafariHandoff(true, "/download/22")).toBe(false);
    expect(shouldUseIosExternalSafariHandoff(false, "https://downloads.example.com/file")).toBe(false);
  });
});
