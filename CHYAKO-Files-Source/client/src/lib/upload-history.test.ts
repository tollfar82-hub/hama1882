import { describe, expect, it } from "vitest";
import { filterUploadHistory } from "./upload-history";

describe("upload history filter", () => {
  const events = [
    { id: 1, status: "success" },
    { id: 2, status: "failure" },
    { id: 3, status: "info" },
  ];

  it("keeps every history event in the all-activity view", () => {
    expect(filterUploadHistory(events, "all")).toEqual(events);
  });

  it("shows only failed upload or storage events in the error view", () => {
    expect(filterUploadHistory(events, "failures")).toEqual([{ id: 2, status: "failure" }]);
  });
});
