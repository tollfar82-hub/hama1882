import { describe, expect, it } from "vitest";
import { appendPrivateOwnerLinkQuery, getPrivateOwnerLinkHeaders, getPrivateOwnerLinkQuery, getPrivateOwnerLinkToken } from "./private-owner-link";

describe("private owner link helpers", () => {
  it("extracts a valid owner token only from the direct private workspace path", () => {
    const token = "4lf66oVyPJengb0QxgWt6A8oWcj6gL1io7-lBmKj4Ck";
    expect(getPrivateOwnerLinkToken(`/owner/${token}`)).toBe(token);
    expect(getPrivateOwnerLinkHeaders(`/owner/${token}`)).toEqual({ "X-Owner-Link": token });
    expect(getPrivateOwnerLinkQuery(`/owner/${token}`)).toBe(`owner=${token}`);
    expect(appendPrivateOwnerLinkQuery("/api/trpc?batch=1", `/owner/${token}`)).toBe(`/api/trpc?batch=1&owner=${token}`);
    expect(getPrivateOwnerLinkToken("/owner")).toBeNull();
    expect(getPrivateOwnerLinkToken("/owner/short")).toBeNull();
    expect(getPrivateOwnerLinkHeaders("/")).toEqual({});
    expect(getPrivateOwnerLinkQuery("/")).toBe("");
    expect(appendPrivateOwnerLinkQuery("/api/trpc", "/")).toBe("/api/trpc");
  });
});
