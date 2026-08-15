import { describe, expect, it } from "vitest";
import { chooseDownloadStrategy, nextInteractionPhase, shouldUseDirectBrowserDownload } from "./interaction-utils";

describe("interaction and direct-download helpers", () => {
  it("builds a smooth bounded interaction phase across repeated clicks", () => {
    expect(nextInteractionPhase(0)).toBe(1);
    expect(nextInteractionPhase(3)).toBe(4);
    expect(nextInteractionPhase(4)).toBe(4);
    expect(nextInteractionPhase(3, 3)).toBe(3);
    expect(nextInteractionPhase(4, 3)).toBe(3);
  });

  it("hands only very large files directly to the browser so medium Safari downloads can show in-app progress", () => {
    expect(shouldUseDirectBrowserDownload(97 * 1024 * 1024, true)).toBe(true);
    expect(shouldUseDirectBrowserDownload(70 * 1024 * 1024, false)).toBe(false);
    expect(shouldUseDirectBrowserDownload(12 * 1024 * 1024, true)).toBe(false);
  });

  it("keeps an active app-managed transfer intact by routing later downloads independently through the browser", () => {
    expect(chooseDownloadStrategy(20 * 1024 * 1024, false, false)).toBe("app");
    expect(chooseDownloadStrategy(20 * 1024 * 1024, false, true)).toBe("browser");
    expect(chooseDownloadStrategy(120 * 1024 * 1024, true, false)).toBe("browser");
  });
});
