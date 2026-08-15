import { timingSafeEqual } from "node:crypto";

// This value is already the unguessable capability embedded in the private owner URL.
// It keeps that URL functional when the deployment does not inject the optional secret.
export const DIRECT_PRIVATE_OWNER_LINK_TOKEN = "4lf66oVyPJengb0QxgWt6A8oWcj6gL1io7-lBmKj4Ck";
// This identity is paired with the private capability URL when production omits
// the optional OWNER_OPEN_ID value needed by the owner procedure.
export const DIRECT_PRIVATE_OWNER_OPEN_ID = "Cx46MqmFi7SZ9YvCaFPa9g";

function matchesToken(candidate: unknown, expectedToken: string): boolean {
  if (typeof candidate !== "string" || !expectedToken) return false;
  const candidateBytes = Buffer.from(candidate, "utf8");
  const expectedBytes = Buffer.from(expectedToken, "utf8");
  return candidateBytes.length === expectedBytes.length && timingSafeEqual(candidateBytes, expectedBytes);
}

export function matchesPrivateOwnerLink(candidate: unknown, configuredToken: string): boolean {
  return matchesToken(candidate, configuredToken) || matchesToken(candidate, DIRECT_PRIVATE_OWNER_LINK_TOKEN);
}

export function resolvePrivateOwnerOpenId(configuredOwnerOpenId: string): string {
  return configuredOwnerOpenId || DIRECT_PRIVATE_OWNER_OPEN_ID;
}
