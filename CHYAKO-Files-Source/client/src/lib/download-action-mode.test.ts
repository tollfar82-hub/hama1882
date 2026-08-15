import { describe, expect, it } from "vitest";
import { getDownloadActionVisibility } from "./download-action-mode";

describe("getDownloadActionVisibility", () => {
  it("shows only the requested primary or direct action", () => {
    expect(getDownloadActionVisibility("ipa", false, false)).toEqual({ showPrimaryDownload: true, showDirectDownload: false });
    expect(getDownloadActionVisibility("direct", false, false)).toEqual({ showPrimaryDownload: false, showDirectDownload: true });
  });

  it("shows both actions only when a direct action is usable", () => {
    expect(getDownloadActionVisibility("both", false, false)).toEqual({ showPrimaryDownload: true, showDirectDownload: true });
    expect(getDownloadActionVisibility("both", true, false)).toEqual({ showPrimaryDownload: true, showDirectDownload: false });
  });

  it("hides every download action for media-view-only items", () => {
    expect(getDownloadActionVisibility("none", false, true)).toEqual({ showPrimaryDownload: false, showDirectDownload: false });
  });
});
