import { describe, expect, it } from "vitest";
import { getPrivateOwnerApiUrl } from "./private-owner-api";

describe("private owner API paths", () => {
  it("keeps the private token in the capability path instead of a gateway-stripped query", () => {
    expect(getPrivateOwnerApiUrl("/prepare", "/owner/4lf66oVyPJengb0QxgWt6A8oWcj6gL1io7-lBmKj4Ck")).toBe("/api/private-owner/4lf66oVyPJengb0QxgWt6A8oWcj6gL1io7-lBmKj4Ck/prepare");
  });
});
