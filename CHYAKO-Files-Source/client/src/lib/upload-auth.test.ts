import { describe, expect, it } from "vitest";
import { getUploadAuthorizationHeader } from "./upload-auth";

describe("owner upload authorization header", () => {
  it("forwards the preview session token used by the authenticated management APIs", () => {
    expect(getUploadAuthorizationHeader("owner-session-token")).toEqual({ Authorization: "Bearer owner-session-token" });
  });

  it("does not send an authorization header when no session token exists", () => {
    expect(getUploadAuthorizationHeader(null)).toEqual({});
  });
});
