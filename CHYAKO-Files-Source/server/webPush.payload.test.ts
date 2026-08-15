import { describe, expect, it } from "vitest";
import type { HostedFile } from "../drizzle/schema";
import { getFileExpiredPushPayload, getFilePublishedPushPayload } from "./webPush";

const file = {
  id: 42,
  name: "PUBG Mobile.ipa",
  fileSize: 3.64 * 1024 * 1024 * 1024,
  note: "Updated release with installation guidance.",
  expiresAt: new Date("2026-08-15T09:11:07.000Z"),
} as HostedFile;

describe("Web Push file payloads", () => {
  it("includes the file name, summary, expiration, and direct-download guidance for a new publication", () => {
    const payload = getFilePublishedPushPayload(file);
    expect(payload.title).toContain(file.name);
    expect(payload.body).toContain(file.note!);
    expect(payload.body).toContain("کاتی بەسەرچوون");
    expect(payload.body).toContain("ڕاستەوخۆ دایبەزێنە");
    expect(payload.url).toBe("/download/42");
  });

  it("names the expired file and records its expiration time", () => {
    const payload = getFileExpiredPushPayload(file);
    expect(payload.title).toContain(file.name);
    expect(payload.body).toContain("کاتی بەسەرچوون");
    expect(payload.body).toContain("شاردراوەتەوە");
    expect(payload.url).toBe("/");
  });
});
