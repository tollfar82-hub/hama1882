import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HostedFile } from "../drizzle/schema";
import type { TrpcContext } from "./_core/context";
import { ENV } from "./_core/env";

const mocks = vi.hoisted(() => ({
  listHostedFiles: vi.fn(),
  getHostedFileById: vi.fn(),
  createHostedFile: vi.fn(),
  updateHostedFile: vi.fn(),
  getSiteSettings: vi.fn(),
  updateSiteSettings: vi.fn(),
  deleteHostedFile: vi.fn(),
  incrementDownloadCount: vi.fn(),
  storageGet: vi.fn(),
  storageCreateUpload: vi.fn(),
  notifyFilePublished: vi.fn(),
}));

vi.mock("./db", () => ({
  listHostedFiles: mocks.listHostedFiles,
  getHostedFileById: mocks.getHostedFileById,
  createHostedFile: mocks.createHostedFile,
  updateHostedFile: mocks.updateHostedFile,
  getSiteSettings: mocks.getSiteSettings,
  updateSiteSettings: mocks.updateSiteSettings,
  deleteHostedFile: mocks.deleteHostedFile,
  incrementDownloadCount: mocks.incrementDownloadCount,
}));

vi.mock("./storage", () => ({
  storageGet: mocks.storageGet,
  storageCreateUpload: mocks.storageCreateUpload,
}));

vi.mock("./webPush", () => ({
  notifyFilePublished: mocks.notifyFilePublished,
}));

import { appRouter } from "./routers";

const record: HostedFile = {
  id: 22,
  name: "archive.zip",
  fileSize: 2_048,
  mimeType: "application/zip",
  fileKey: "files/archive.zip",
  coverKey: "covers/archive.jpg",
  coverImageUrl: "/manus-storage/covers/archive.jpg",
  previewVideoKey: null,
  previewVideoUrl: null,
  note: "A public release note.",
  keyInfo: null,
  uploadedAt: new Date("2026-08-13T00:00:00.000Z"),
  updatedAt: new Date("2026-08-13T00:00:00.000Z"),
  downloadCount: 4,
};

function context(openId = "owner-test"): TrpcContext {
  return {
    user: {
      id: 1,
      openId,
      name: "Owner",
      email: "owner@example.com",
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

describe("file metadata router", () => {
  beforeEach(() => {
    ENV.ownerOpenId = "owner-test";
    vi.clearAllMocks();
    mocks.notifyFilePublished.mockResolvedValue({ subscriptions: 0, delivered: 0, failed: 0 });
    mocks.storageGet.mockImplementation(async (key: string) => ({ key, url: `/manus-storage/${key}` }));
  });

  it("lets the true owner create metadata after the S3 objects are uploaded", async () => {
    mocks.createHostedFile.mockResolvedValue(record);
    const caller = appRouter.createCaller(context());

    const created = await caller.admin.finalizeUpload({
      name: record.name,
      fileSize: record.fileSize,
      mimeType: record.mimeType,
      fileKey: record.fileKey,
      coverKey: record.coverKey,
      note: record.note ?? undefined,
    });

    expect(created).toEqual(record);
    expect(mocks.createHostedFile).toHaveBeenCalledWith({
      name: record.name,
      fileSize: record.fileSize,
      mimeType: record.mimeType,
      fileKey: record.fileKey,
      coverKey: record.coverKey,
      coverImageUrl: record.coverImageUrl,
      note: record.note,
    });
  });

  it("stores an optional file expiration date so the public gallery can hide the file when it expires", async () => {
    mocks.createHostedFile.mockResolvedValue(record);
    const caller = appRouter.createCaller(context());
    const expiresAt = new Date("2026-12-31T23:59:00.000Z");

    await caller.admin.finalizeUpload({
      name: record.name,
      fileSize: record.fileSize,
      mimeType: record.mimeType,
      fileKey: record.fileKey,
      expiresAt,
    });

    expect(mocks.createHostedFile).toHaveBeenCalledWith(expect.objectContaining({ expiresAt }));
  });

  it("generates local upload keys for the private owner link without requesting presigned storage uploads", async () => {
    const caller = appRouter.createCaller({ ...context(), privateOwnerLink: true });

    const prepared = await caller.admin.prepareUpload({
      name: "private-release.ipa",
      fileSize: 2_048,
      mimeType: "application/octet-stream",
    });

    expect(prepared.file.key).toMatch(/^files\//);
    expect(prepared.file.uploadUrl).toBeUndefined();
    expect(mocks.storageCreateUpload).not.toHaveBeenCalled();
  });

  it("stores an optional explanatory preview video with a newly published file", async () => {
    const previewRecord = { ...record, previewVideoKey: "previews/archive.mp4", previewVideoUrl: "/manus-storage/previews/archive.mp4" };
    mocks.createHostedFile.mockResolvedValue(previewRecord);
    const caller = appRouter.createCaller(context());

    await caller.admin.finalizeUpload({
      name: record.name,
      fileSize: record.fileSize,
      mimeType: record.mimeType,
      fileKey: record.fileKey,
      coverKey: record.coverKey,
      previewVideoKey: "previews/archive.mp4",
    });

    expect(mocks.createHostedFile).toHaveBeenCalledWith(expect.objectContaining({
      previewVideoKey: "previews/archive.mp4",
      previewVideoUrl: "/manus-storage/previews/archive.mp4",
    }));
  });

  it("lets the true owner publish a standalone general file without cover or preview media", async () => {
    const standaloneRecord = { ...record, coverKey: null, coverImageUrl: null, previewVideoKey: null, previewVideoUrl: null };
    mocks.createHostedFile.mockResolvedValue(standaloneRecord);
    const caller = appRouter.createCaller(context());

    await caller.admin.finalizeUpload({
      name: record.name,
      fileSize: record.fileSize,
      mimeType: record.mimeType,
      fileKey: record.fileKey,
    });

    expect(mocks.createHostedFile).toHaveBeenCalledWith({
      name: record.name,
      fileSize: record.fileSize,
      mimeType: record.mimeType,
      fileKey: record.fileKey,
    });
  });

  it("lets the true owner update and delete a metadata record", async () => {
    mocks.getHostedFileById.mockResolvedValue(record);
    mocks.updateHostedFile.mockResolvedValue({ ...record, name: "updated.zip", coverKey: "covers/updated.jpg" });
    mocks.deleteHostedFile.mockResolvedValue(record);
    const caller = appRouter.createCaller(context());

    await caller.admin.updateFile({ id: record.id, name: "updated.zip", coverKey: "covers/updated.jpg", note: "Updated public note." });
    await caller.admin.deleteFile({ id: record.id });

    expect(mocks.updateHostedFile).toHaveBeenCalledWith(record.id, {
      name: "updated.zip",
      coverKey: "covers/updated.jpg",
      coverImageUrl: "/manus-storage/covers/updated.jpg",
      note: "Updated public note.",
    });
    expect(mocks.deleteHostedFile).toHaveBeenCalledWith(record.id);
  });

  it("starts a public download through storage and records the download count", async () => {
    mocks.getHostedFileById.mockResolvedValue(record);
    const caller = appRouter.createCaller(context("visitor-test"));

    const download = await caller.files.requestDownload({ id: record.id });

    expect(mocks.incrementDownloadCount).toHaveBeenCalledWith(record.id);
    expect(download).toEqual({
      url: "/manus-storage/files/archive.zip",
      fileName: record.name,
      fileSize: record.fileSize,
      mimeType: record.mimeType,
    });
  });

  it("includes stable local preview-media routes in public file listings without a B2 authorization call", async () => {
    mocks.listHostedFiles.mockResolvedValue([{ ...record, previewVideoKey: "previews/archive.mp4", previewVideoUrl: "/manus-storage/previews/archive.mp4" }]);
    const caller = appRouter.createCaller(context("visitor-test"));

    const files = await caller.files.list();

    expect(files[0]?.coverImageUrl).toBe("/media/22?asset=cover");
    expect(files[0]?.previewVideoUrl).toBe("/media/22?asset=preview");
    expect(mocks.storageGet).not.toHaveBeenCalled();
  });

  it("persists a direct IPA link and returns it in the public file listing", async () => {
    const ipaUrl = "https://downloads.example.com/chyako.ipa";
    mocks.createHostedFile.mockResolvedValue({ ...record, directDownloadUrl: ipaUrl });
    mocks.listHostedFiles.mockResolvedValue([{ ...record, directDownloadUrl: ipaUrl }]);
    const owner = appRouter.createCaller(context());
    const visitor = appRouter.createCaller(context("visitor-test"));

    await owner.admin.finalizeUpload({
      name: record.name,
      fileSize: record.fileSize,
      mimeType: record.mimeType,
      fileKey: record.fileKey,
      directDownloadUrl: ipaUrl,
    });
    const files = await visitor.files.list();

    expect(mocks.createHostedFile).toHaveBeenCalledWith(expect.objectContaining({ directDownloadUrl: ipaUrl }));
    expect(files[0]?.directDownloadUrl).toBe(ipaUrl);
    expect(files[0]?.isGoogleDriveSource).toBe(false);
  });

  it("marks Google Drive records explicitly even when their public download URL is a same-origin route", async () => {
    const driveRecord = { ...record, fileKey: "external/google-drive/abc", directDownloadUrl: "https://drive.google.com/file/d/abc123/view" };
    mocks.listHostedFiles.mockResolvedValue([driveRecord]);
    const visitor = appRouter.createCaller(context("visitor-test"));

    const files = await visitor.files.list();

    expect(files[0]).toMatchObject({
      isExternalSource: true,
      isGoogleDriveSource: true,
      directDownloadUrl: "/download/22",
      googleDriveDownloadUrl: "https://drive.usercontent.google.com/download?id=abc123&export=download&confirm=t",
    });
  });

  it("lets the owner publish and update optional copyable key information", async () => {
    mocks.createHostedFile.mockResolvedValue({ ...record, keyInfo: "ACCESS-2026" });
    mocks.getHostedFileById.mockResolvedValue(record);
    mocks.updateHostedFile.mockResolvedValue({ ...record, keyInfo: "UPDATED-ACCESS" });
    mocks.listHostedFiles.mockResolvedValue([{ ...record, keyInfo: "UPDATED-ACCESS" }]);
    const owner = appRouter.createCaller(context());
    const visitor = appRouter.createCaller(context("visitor-test"));

    await owner.admin.finalizeUpload({ name: record.name, fileSize: record.fileSize, mimeType: record.mimeType, fileKey: record.fileKey, keyInfo: "ACCESS-2026" });
    await owner.admin.updateFile({ id: record.id, keyInfo: "UPDATED-ACCESS" });
    const files = await visitor.files.list();

    expect(mocks.createHostedFile).toHaveBeenCalledWith(expect.objectContaining({ keyInfo: "ACCESS-2026" }));
    expect(mocks.updateHostedFile).toHaveBeenCalledWith(record.id, { keyInfo: "UPDATED-ACCESS" });
    expect(files[0]?.keyInfo).toBe("UPDATED-ACCESS");
  });

  it("preserves per-file download actions and owner-written key and expiration labels in the public listing", async () => {
    mocks.listHostedFiles.mockResolvedValue([{
      ...record,
      downloadActionMode: "both",
      keyInfo: "ACCESS-2026",
      keyInfoLabel: "Password",
      expirationLabel: "Limited release",
    }]);
    const caller = appRouter.createCaller(context("visitor-test"));

    const files = await caller.files.list();

    expect(files[0]).toEqual(expect.objectContaining({
      downloadActionMode: "both",
      keyInfoLabel: "Password",
      expirationLabel: "Limited release",
    }));
  });

  it("persists the owner-selected Copy link button for one file and returns it publicly", async () => {
    mocks.createHostedFile.mockResolvedValue({ ...record, showCopyLink: 1 });
    mocks.getHostedFileById.mockResolvedValue(record);
    mocks.updateHostedFile.mockResolvedValue({ ...record, showCopyLink: 0 });
    mocks.listHostedFiles.mockResolvedValue([{ ...record, showCopyLink: 1 }]);
    const owner = appRouter.createCaller(context());
    const visitor = appRouter.createCaller(context("visitor-test"));

    await owner.admin.finalizeUpload({ name: record.name, fileSize: record.fileSize, mimeType: record.mimeType, fileKey: record.fileKey, showCopyLink: 1 });
    await owner.admin.updateFile({ id: record.id, showCopyLink: 0 });
    const files = await visitor.files.list();

    expect(mocks.createHostedFile).toHaveBeenCalledWith(expect.objectContaining({ showCopyLink: 1 }));
    expect(mocks.updateHostedFile).toHaveBeenCalledWith(record.id, { showCopyLink: 0 });
    expect(files[0]?.showCopyLink).toBe(1);
  });

  it("lets the owner replace the original binary while preserving the published record", async () => {
    mocks.getHostedFileById.mockResolvedValue(record);
    mocks.storageCreateUpload.mockResolvedValue({ key: "files/replacement.ipa", uploadUrl: "https://storage.example/upload" });
    mocks.updateHostedFile.mockResolvedValue({ ...record, fileKey: "files/replacement.ipa", fileSize: 4_096, mimeType: "application/octet-stream" });
    const caller = appRouter.createCaller(context());

    const target = await caller.admin.prepareReplacementUpload({ id: record.id, originalName: "replacement.ipa", fileSize: 4_096, mimeType: "application/octet-stream" });
    const updated = await caller.admin.updateFile({ id: record.id, fileKey: target.key, fileSize: 4_096, mimeType: "application/octet-stream" });

    expect(target.key).toBe("files/replacement.ipa");
    expect(mocks.updateHostedFile).toHaveBeenCalledWith(record.id, expect.objectContaining({ fileKey: "files/replacement.ipa", fileSize: 4_096, mimeType: "application/octet-stream" }));
    expect(updated.fileKey).toBe("files/replacement.ipa");
  });

  it("exposes public site settings and lets only the owner update them", async () => {
    const initial = { id: 1, siteTitle: "CHYAKO Files", siteSubtitle: "Browse files", accentColor: "#b8f4fb", backgroundMode: "video" as const, cardDensity: "compact" as const, updatedAt: new Date() };
    const updated = { ...initial, siteTitle: "My Files", accentColor: "#11aaee", backgroundMode: "dim" as const, cardDensity: "comfortable" as const };
    mocks.getSiteSettings.mockResolvedValue(initial);
    mocks.updateSiteSettings.mockResolvedValue(updated);
    const owner = appRouter.createCaller(context());
    const visitor = appRouter.createCaller(context("visitor-test"));

    expect(await visitor.files.siteSettings()).toEqual(initial);
    expect(await owner.admin.updateSiteSettings({ siteTitle: updated.siteTitle, siteSubtitle: updated.siteSubtitle, accentColor: updated.accentColor, backgroundMode: updated.backgroundMode, cardDensity: updated.cardDensity })).toEqual(updated);
    await expect(appRouter.createCaller(context("not-the-owner")).admin.updateSiteSettings({ siteTitle: updated.siteTitle, siteSubtitle: updated.siteSubtitle, accentColor: updated.accentColor, backgroundMode: updated.backgroundMode, cardDensity: updated.cardDensity })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("persists the global Copy link default for every public file card", async () => {
    const updated = { id: 1, siteTitle: "CHYAKO Files", siteSubtitle: "Browse files", accentColor: "#b8f4fb", backgroundMode: "video" as const, cardDensity: "compact" as const, showCopyLinksByDefault: 1, updatedAt: new Date() };
    mocks.updateSiteSettings.mockResolvedValue(updated);
    const owner = appRouter.createCaller(context());

    await expect(owner.admin.updateSiteSettings({ siteTitle: updated.siteTitle, siteSubtitle: updated.siteSubtitle, accentColor: updated.accentColor, backgroundMode: updated.backgroundMode, cardDensity: updated.cardDensity, showCopyLinksByDefault: 1 })).resolves.toEqual(updated);
    expect(mocks.updateSiteSettings).toHaveBeenCalledWith(expect.objectContaining({ showCopyLinksByDefault: 1 }));
  });

  it("allows the owner to clear optional public website settings", async () => {
    const cleared = { id: 1, siteTitle: "", siteSubtitle: "", accentColor: "", backgroundMode: "plain" as const, cardDensity: "compact" as const, updatedAt: new Date() };
    mocks.updateSiteSettings.mockResolvedValue(cleared);
    const owner = appRouter.createCaller(context());

    await expect(owner.admin.updateSiteSettings({ siteTitle: "", siteSubtitle: "", accentColor: "", backgroundMode: "plain", cardDensity: "compact" })).resolves.toEqual(cleared);
    expect(mocks.updateSiteSettings).toHaveBeenCalledWith(expect.objectContaining({ siteTitle: "", siteSubtitle: "", accentColor: "", backgroundMode: "plain", cardDensity: "compact", pageMaxWidth: 1280, glowMode: "rainbow" }));
  });

  it("lets the owner persist a bounded search and category panel scale", async () => {
    const updated = { id: 1, siteTitle: "CHYAKO Files", siteSubtitle: "Browse files", accentColor: "#b8f4fb", backgroundMode: "video" as const, cardDensity: "compact" as const, toolbarScale: 125, updatedAt: new Date() };
    mocks.updateSiteSettings.mockResolvedValue(updated);
    const owner = appRouter.createCaller(context());
    const input = { siteTitle: updated.siteTitle, siteSubtitle: updated.siteSubtitle, accentColor: updated.accentColor, backgroundMode: updated.backgroundMode, cardDensity: updated.cardDensity };

    await expect(owner.admin.updateSiteSettings({ ...input, toolbarScale: 125 })).resolves.toEqual(updated);
    expect(mocks.updateSiteSettings).toHaveBeenCalledWith(expect.objectContaining({ toolbarScale: 125 }));
    await expect(owner.admin.updateSiteSettings({ ...input, toolbarScale: 201 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("persists safe owner-controlled video and CSS background values", async () => {
    const updated = { id: 1, siteTitle: "CHYAKO Files", siteSubtitle: "Browse files", accentColor: "#b8f4fb", backgroundMode: "video" as const, cardDensity: "compact" as const, publicBackgroundVideoUrl: "https://cdn.example.com/public.mp4", publicBackgroundCss: "linear-gradient(135deg, #071018, #0e3140)", ownerBackgroundVideoUrl: "https://cdn.example.com/private.mp4", ownerBackgroundCss: "radial-gradient(circle at top, #13354a, #071018)", updatedAt: new Date() };
    mocks.updateSiteSettings.mockResolvedValue(updated);
    const owner = appRouter.createCaller(context());
    const input = { siteTitle: updated.siteTitle, siteSubtitle: updated.siteSubtitle, accentColor: updated.accentColor, backgroundMode: updated.backgroundMode, cardDensity: updated.cardDensity, publicBackgroundVideoUrl: updated.publicBackgroundVideoUrl, publicBackgroundCss: updated.publicBackgroundCss, ownerBackgroundVideoUrl: updated.ownerBackgroundVideoUrl, ownerBackgroundCss: updated.ownerBackgroundCss };

    await expect(owner.admin.updateSiteSettings(input)).resolves.toEqual(updated);
    expect(mocks.updateSiteSettings).toHaveBeenCalledWith(expect.objectContaining({ publicBackgroundVideoUrl: updated.publicBackgroundVideoUrl, ownerBackgroundCss: updated.ownerBackgroundCss }));
    await expect(owner.admin.updateSiteSettings({ ...input, publicBackgroundCss: "body { color: red; }" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("persists bounded background opacity and blur for readable text", async () => {
    const updated = { id: 1, siteTitle: "CHYAKO Files", siteSubtitle: "Browse files", accentColor: "#b8f4fb", backgroundMode: "video" as const, cardDensity: "compact" as const, publicBackgroundOpacity: 58, publicBackgroundBlur: 12, updatedAt: new Date() };
    mocks.updateSiteSettings.mockResolvedValue(updated);
    const owner = appRouter.createCaller(context());
    const input = { siteTitle: updated.siteTitle, siteSubtitle: updated.siteSubtitle, accentColor: updated.accentColor, backgroundMode: updated.backgroundMode, cardDensity: updated.cardDensity, publicBackgroundOpacity: updated.publicBackgroundOpacity, publicBackgroundBlur: updated.publicBackgroundBlur };

    await expect(owner.admin.updateSiteSettings(input)).resolves.toEqual(updated);
    expect(mocks.updateSiteSettings).toHaveBeenCalledWith(expect.objectContaining({ publicBackgroundOpacity: 58, publicBackgroundBlur: 12 }));
    await expect(owner.admin.updateSiteSettings({ ...input, publicBackgroundBlur: 25 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("refuses every file-management operation for a non-owner, even when they have a user session", async () => {
    const caller = appRouter.createCaller(context("not-the-owner"));
    await expect(caller.admin.listFiles()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.listHostedFiles).not.toHaveBeenCalled();
  });
});
