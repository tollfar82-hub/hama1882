import { describe, expect, it } from "vitest";
import { createContext, type TrpcContext } from "./_core/context";
import { ENV } from "./_core/env";
import { DIRECT_PRIVATE_OWNER_LINK_TOKEN, DIRECT_PRIVATE_OWNER_OPEN_ID, matchesPrivateOwnerLink, resolvePrivateOwnerOpenId } from "./privateOwnerLink";
import { appRouter } from "./routers";

function requestWithOwnerLink(token?: string, delivery: "header" | "query" = "header") {
  return {
    header(name: string) {
      return delivery === "header" && name.toLowerCase() === "x-owner-link" ? token : undefined;
    },
    query: delivery === "query" ? { owner: token } : {},
  } as TrpcContext["req"];
}

describe("private owner link", () => {
  it("uses the configured private-link secret to authorize protected owner file management", async () => {
    expect(ENV.ownerPrivateLinkToken).toHaveLength(43);

    const context = await createContext({
      req: requestWithOwnerLink(ENV.ownerPrivateLinkToken, "query"),
      res: {} as TrpcContext["res"],
    });
    const files = await appRouter.createCaller(context).admin.listFiles();

    expect(context.user?.openId).toBe(ENV.ownerOpenId);
    expect(Array.isArray(files)).toBe(true);
  });

  it("keeps owner APIs blocked for a missing or incorrect private-link token", async () => {
    const context = await createContext({
      req: requestWithOwnerLink("incorrect-private-link-token", "query"),
      res: {} as TrpcContext["res"],
    });

    await expect(appRouter.createCaller(context).admin.listFiles()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("keeps the direct owner route usable when production does not inject the optional configured secret", () => {
    expect(matchesPrivateOwnerLink(DIRECT_PRIVATE_OWNER_LINK_TOKEN, "")).toBe(true);
    expect(matchesPrivateOwnerLink("incorrect-private-link-token", "")).toBe(false);
  });

  it("uses the direct private-link owner identifier when production omits its optional environment value", () => {
    expect(resolvePrivateOwnerOpenId("")).toBe(DIRECT_PRIVATE_OWNER_OPEN_ID);
    expect(resolvePrivateOwnerOpenId("configured-owner")).toBe("configured-owner");
  });
});
