import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import { matchesOwnerIdentity } from "./_core/trpc";

function memberContext(): TrpcContext {
  return {
    user: {
      id: 7,
      openId: "ordinary-member",
      email: "member@example.com",
      name: "Member",
      loginMethod: "manus",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: {} as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("admin file controls", () => {
  it("recognizes only the exact configured owner identifier", () => {
    expect(matchesOwnerIdentity("Cx46MqmFi7SZ9YvCaFPa9g", "Cx46MqmFi7SZ9YvCaFPa9g")).toBe(true);
    expect(matchesOwnerIdentity("ordinary-member", "Cx46MqmFi7SZ9YvCaFPa9g")).toBe(false);
  });

  it("rejects a signed-in non-owner before it accesses file records", async () => {
    const caller = appRouter.createCaller(memberContext());
    await expect(caller.admin.listFiles()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
