import express from "express";
import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENV } from "./_core/env";

const mocks = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  getUserByOpenId: vi.fn(),
  storageUploadStream: vi.fn(),
}));

vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: mocks.authenticateRequest } }));
vi.mock("./db", () => ({ getUserByOpenId: mocks.getUserByOpenId }));
vi.mock("./storage", () => ({ storageUploadStream: mocks.storageUploadStream }));

import { registerOwnerUploadProxy } from "./ownerUploadProxy";

let server: Server | undefined;

async function startProxy() {
  const app = express();
  registerOwnerUploadProxy(app);
  server = await new Promise<Server>(resolve => {
    const running = app.listen(0, () => resolve(running));
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Upload proxy test server did not start");
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  vi.clearAllMocks();
  if (server) await new Promise<void>(resolve => server?.close(() => resolve()));
  server = undefined;
});

describe("owner upload proxy private-link query authorization", () => {
  it("accepts the configured query token and denies invalid or missing query tokens", async () => {
    const owner = {
      id: 1, openId: ENV.ownerOpenId, name: "Owner", email: null, loginMethod: null, role: "admin" as const,
      createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date(),
    };
    mocks.authenticateRequest.mockRejectedValue(new Error("No cookie session"));
    mocks.getUserByOpenId.mockResolvedValue(owner);
    mocks.storageUploadStream.mockResolvedValue(undefined);
    const baseUrl = await startProxy();

    const allowed = await fetch(`${baseUrl}/api/owner-upload?key=files/private-link.bin&owner=${encodeURIComponent(ENV.ownerPrivateLinkToken)}`, {
      method: "PUT", headers: { "content-type": "application/octet-stream" }, body: "x",
    });
    const rejected = await fetch(`${baseUrl}/api/owner-upload?key=files/private-link.bin&owner=incorrect`, {
      method: "PUT", headers: { "content-type": "application/octet-stream" }, body: "x",
    });
    const missing = await fetch(`${baseUrl}/api/owner-upload?key=files/private-link.bin`, {
      method: "PUT", headers: { "content-type": "application/octet-stream" }, body: "x",
    });

    expect(allowed.status).toBe(204);
    expect(rejected.status).toBe(403);
    expect(missing.status).toBe(403);
    expect(mocks.storageUploadStream).toHaveBeenCalledTimes(1);
  });
});
