import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { User } from "../../drizzle/schema";
import { getUserByOpenId } from "../db";
import { ENV } from "./env";
import { matchesPrivateOwnerLink } from "../privateOwnerLink";
import { sdk } from "./sdk";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
  privateOwnerLink?: boolean;
};

export async function createContext(
  opts: CreateExpressContextOptions
): Promise<TrpcContext> {
  let user: User | null = null;

  try {
    user = await sdk.authenticateRequest(opts.req);
  } catch (error) {
    // Authentication is optional for public procedures.
    user = null;
  }

  const privateOwnerToken = opts.req.header("x-owner-link") ?? opts.req.query.owner;
  const privateOwnerLink = matchesPrivateOwnerLink(privateOwnerToken, ENV.ownerPrivateLinkToken);
  if (!user && privateOwnerLink) {
    user = await getUserByOpenId(ENV.ownerOpenId) ?? null;
  }

  return {
    req: opts.req,
    res: opts.res,
    user,
    privateOwnerLink,
  };
}
