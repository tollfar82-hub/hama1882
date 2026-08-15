import type { Express, Request, Response } from "express";
import { z } from "zod";
import { ENV } from "./_core/env";
import { createHostedFile, createOwnerUploadEvent, deleteHostedFile, getHostedFileById, getSiteSettings, listHostedFiles, listOwnerUploadEvents, updateHostedFile, updateSiteSettings } from "./db";
import { isAcceptedUploadLength, isAllowedOwnerUploadKey } from "./ownerUploadProxy";
import { matchesPrivateOwnerLink } from "./privateOwnerLink";
import { storageCreateUpload, storageGet, storageUploadStream } from "./storage";
import { isValidDirectDownloadUrl } from "./directDownloadUrl";
import { inspectGoogleDriveFile, isGoogleDriveLink } from "./googleDriveLink";
import { notifyFilePublished } from "./webPush";
import { deleteBackblazeB2Object, getB2StoragePoolStatuses, getBackblazeB2StoragePoolUsage, isBackblazeB2Key, listBackblazeB2PoolObjects, normalizeB2ManagedStoragePool, verifyPrimaryBackblazeB2Health } from "./backblazeB2";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024;
const uploadDetailsSchema = z.object({
  name: z.string().trim().min(1).max(512),
  fileSize: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  mimeType: z.string().trim().min(1).max(255),
});
const keySchema = z.string().trim().min(1).max(1024).refine(isAllowedOwnerUploadKey, "Invalid upload key");
const directDownloadUrlSchema = z.string().trim().max(2048).refine(isValidDirectDownloadUrl, "Direct download URL must be an HTTPS link or an iOS itms-services manifest link");
const googleDriveUrlSchema = z.string().trim().max(2048).refine(isGoogleDriveLink, "Google Drive link must be a secure drive.google.com or docs.google.com URL");
const fileNoteSchema = z.string().trim().max(2000);
const keyInfoSchema = z.string().trim().max(512);
const shortLabelSchema = z.string().trim().max(120);
const expirationLabelSchema = z.string().trim().max(240);
const downloadActionModeSchema = z.enum(["ipa", "direct", "both", "none"]);
const expiresAtSchema = z.coerce.date().nullable().optional();
const backgroundVideoUrlSchema = z.union([z.literal(""), z.string().trim().url().max(2048).refine(value => value.startsWith("https://"), "Background video must use HTTPS")]);
const backgroundCssSchema = z.string().trim().max(2048).refine(value => !/[{};]/.test(value), "Use a single CSS background value without braces or semicolons");
const siteSettingsSchema = z.object({
  siteTitle: z.string().trim().max(120),
  siteSubtitle: z.string().trim().max(280),
  accentColor: z.union([z.literal(""), z.string().regex(/^#[0-9a-fA-F]{6}$/, "Invalid accent color")]),
  backgroundMode: z.enum(["video", "dim", "plain"]),
  cardDensity: z.enum(["compact", "comfortable"]),
  pageMaxWidth: z.number().int().min(360).max(2600).default(1280),
  cardVisualHeight: z.number().int().min(60).max(900).default(220),
  cardGap: z.number().int().min(0).max(80).default(12),
  cardRadius: z.number().int().min(0).max(80).default(14),
  cardBorderOpacity: z.number().int().min(0).max(100).default(45),
  backgroundStrength: z.number().int().min(0).max(100).default(72),
  glowMode: z.enum(["rainbow", "single", "off"]).default("rainbow"),
  glowColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#6ee7ff"),
  glowStrength: z.number().int().min(0).max(150).default(65),
  glowSpread: z.number().int().min(0).max(480).default(120),
  toolbarScale: z.number().int().min(60).max(200).default(100),
  publicBackgroundVideoUrl: backgroundVideoUrlSchema.default(""),
  publicBackgroundCss: backgroundCssSchema.default(""),
  publicBackgroundOpacity: z.number().int().min(0).max(100).default(72),
  publicBackgroundBlur: z.number().int().min(0).max(24).default(0),
  ownerBackgroundVideoUrl: backgroundVideoUrlSchema.default(""),
  ownerBackgroundCss: backgroundCssSchema.default(""),
  showCopyLinksByDefault: z.number().int().min(0).max(1).default(0),
  activeB2Pool: z.enum(["primary", "secondary", "tertiary"]).default("primary"),
  b2Pool1WarningBytes: z.number().int().min(0).max(100 * 1024 ** 4).default(0),
  b2Pool2WarningBytes: z.number().int().min(0).max(100 * 1024 ** 4).default(0),
  b2Pool3WarningBytes: z.number().int().min(0).max(100 * 1024 ** 4).default(0),
});
const fileIdSchema = z.object({ id: z.number().int().positive() });
const b2ObjectDeleteSchema = z.object({ key: z.string().trim().min(1).max(1024).refine(isBackblazeB2Key, "Invalid B2 object key"), confirm: z.literal(true) });
const b2ObjectBulkDeleteSchema = z.object({ keys: z.array(z.string().trim().min(1).max(1024).refine(isBackblazeB2Key, "Invalid B2 object key")).min(1).max(200), confirm: z.literal(true) });

const prepareSchema = uploadDetailsSchema.extend({
  coverMimeType: z.string().trim().min(1).max(255).optional(),
  previewVideoMimeType: z.string().trim().regex(/^video\//, "Invalid preview video type").optional(),
});
const finalizeSchema = uploadDetailsSchema.extend({
  fileKey: keySchema,
  coverKey: keySchema.optional(),
  previewVideoKey: keySchema.optional(),
  directDownloadUrl: directDownloadUrlSchema.optional(),
  downloadActionMode: downloadActionModeSchema.optional(),
  showCopyLink: z.number().int().min(0).max(1).optional(),
  note: fileNoteSchema.optional(),
  keyInfo: keyInfoSchema.optional(),
  keyInfoLabel: shortLabelSchema.optional(),
  expirationLabel: expirationLabelSchema.optional(),
  expiresAt: expiresAtSchema,
});
const externalPublishSchema = uploadDetailsSchema.extend({
  googleDriveUrl: googleDriveUrlSchema,
  downloadActionMode: downloadActionModeSchema.optional(),
  showCopyLink: z.number().int().min(0).max(1).optional(),
  note: fileNoteSchema.optional(),
  keyInfo: keyInfoSchema.optional(),
  keyInfoLabel: shortLabelSchema.optional(),
  expirationLabel: expirationLabelSchema.optional(),
  expiresAt: expiresAtSchema,
});
const uploadHistoryFailureSchema = z.object({
  fileName: z.string().trim().min(1).max(512).optional(),
  fileSize: z.number().int().positive().max(MAX_UPLOAD_BYTES).optional(),
  detail: z.string().trim().min(1).max(1200),
});

async function recordOwnerUploadEvent(eventType: string, status: "success" | "failure" | "info", detail: string, file?: { name?: string; size?: number }) {
  try {
    await createOwnerUploadEvent({
      eventType,
      status,
      detail: detail.slice(0, 1200),
      ...(file?.name ? { fileName: file.name.slice(0, 512) } : {}),
      ...(file?.size ? { fileSize: file.size } : {}),
    });
  } catch (error) {
    console.warn("[Upload history] Unable to record owner event", error);
  }
}

export function validatePrivateOwnerFinalize(input: unknown) {
  return finalizeSchema.safeParse(input);
}

export function collectB2AssetKeys(file: { fileKey: string; coverKey?: string | null; previewVideoKey?: string | null }) {
  return Array.from(new Set([file.fileKey, file.coverKey, file.previewVideoKey].filter((key): key is string => Boolean(key && isBackblazeB2Key(key)))));
}

const updateSchema = fileIdSchema.extend({
  name: z.string().trim().min(1).max(512).optional(),
  fileKey: keySchema.optional(),
  fileSize: z.number().int().positive().max(MAX_UPLOAD_BYTES).optional(),
  mimeType: z.string().trim().min(1).max(255).optional(),
  coverKey: keySchema.optional(),
  previewVideoKey: keySchema.optional(),
  directDownloadUrl: directDownloadUrlSchema.nullable().optional(),
  downloadActionMode: downloadActionModeSchema.optional(),
  showCopyLink: z.number().int().min(0).max(1).optional(),
  note: fileNoteSchema.optional(),
  keyInfo: keyInfoSchema.nullable().optional(),
  keyInfoLabel: shortLabelSchema.nullable().optional(),
  expirationLabel: expirationLabelSchema.nullable().optional(),
  expiresAt: expiresAtSchema,
}).superRefine((value, context) => {
  const replacementCount = [value.fileKey, value.fileSize, value.mimeType].filter(Boolean).length;
  if (replacementCount > 0 && replacementCount < 3) context.addIssue({ code: z.ZodIssueCode.custom, message: "Replacement details are incomplete" });
});

function keyFragment(value: string) {
  const normalized = value
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return normalized || "file";
}

async function privateUploadTarget(prefix: "files" | "covers" | "previews", name = "file") {
  // The private capability is checked before this call. Returning the
  // short-lived S3 target lets large files bypass the app-server proxy and
  // avoids long-lived mobile connections that can stall mid-transfer.
  return storageCreateUpload(`${prefix}/${crypto.randomUUID()}-${keyFragment(name)}`);
}

function hasPrivateCapability(req: Request) {
  return matchesPrivateOwnerLink(req.params.token, ENV.ownerPrivateLinkToken);
}

function requirePrivateCapability(req: Request, res: Response): boolean {
  if (hasPrivateCapability(req)) return true;
  res.status(403).json({ error: "ڕێگەی بەشی تایبەت ڕاست نییە." });
  return false;
}

function sendInvalidInput(res: Response, message = "زانیارییەکان دروست نییە.") {
  res.status(400).json({ error: message });
}

export function registerPrivateOwnerCapabilityRoutes(app: Express) {
  app.get("/api/private-owner/:token/files", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    res.json(await listHostedFiles());
  });

  app.get("/api/private-owner/:token/storage-pools", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const settings = await getSiteSettings();
    res.json(getB2StoragePoolStatuses().map(pool => ({ ...pool, active: pool.id === normalizeB2ManagedStoragePool(settings.activeB2Pool) })));
  });

  app.get("/api/private-owner/:token/storage-usage", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const settings = await getSiteSettings();
    const activePool = normalizeB2ManagedStoragePool(settings.activeB2Pool);
    res.json((await getBackblazeB2StoragePoolUsage({ force: req.query.refresh === "1" })).map(pool => ({ ...pool, active: pool.id === activePool })));
  });

  app.get("/api/private-owner/:token/storage-objects", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    try {
      const pool = normalizeB2ManagedStoragePool(typeof req.query.pool === "string" ? req.query.pool : "primary");
      const objects = await listBackblazeB2PoolObjects(pool, 100);
      const records = await listHostedFiles();
      const links = new Map<string, { id: number; name: string }>();
      for (const file of records) for (const key of collectB2AssetKeys(file)) links.set(key, { id: file.id, name: file.name });
      res.json(objects.map(object => ({ ...object, linkedFile: links.get(object.key) ?? null })));
    } catch (error) {
      console.error("[B2 objects] Could not list files", error);
      res.status(502).json({ error: "لیستی فایلەکانی B2 بارنەکرا؛ تکایە دواتر دووبارە هەوڵ بدە." });
    }
  });

  app.delete("/api/private-owner/:token/storage-objects", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = b2ObjectDeleteSchema.safeParse(req.body);
    if (!parsed.success) return sendInvalidInput(res, "پشتڕاستکردنەوەی سڕینەوە پێویستە.");
    const records = await listHostedFiles();
    const linkedFile = records.find(file => collectB2AssetKeys(file).includes(parsed.data.key));
    try {
      if (linkedFile) {
        for (const key of collectB2AssetKeys(linkedFile)) await deleteBackblazeB2Object(key);
        if (!await deleteHostedFile(linkedFile.id)) throw new Error("Unable to remove the linked file card");
        await recordOwnerUploadEvent("deletion", "success", "A linked file card and all of its B2 assets were permanently deleted.", { name: linkedFile.name, size: linkedFile.fileSize });
        return res.status(204).end();
      }
      await deleteBackblazeB2Object(parsed.data.key);
      await recordOwnerUploadEvent("b2_deletion", "success", "An unlinked B2 object was permanently deleted.", { name: parsed.data.key });
      res.status(204).end();
    } catch (error) {
      console.error("[B2 object deletion] Failed", error);
      res.status(502).json({ error: "سڕینەوەی ڕاستەقینەی فایل لە B2 سەرکەوتوو نەبوو؛ هیچ کارتێکی پەیوەست نەسڕایەوە." });
    }
  });

  app.delete("/api/private-owner/:token/storage-objects/bulk", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = b2ObjectBulkDeleteSchema.safeParse(req.body);
    if (!parsed.success) return sendInvalidInput(res, "هەڵبژاردە و پشتڕاستکردنەوەی سڕینەوە پێویستە.");
    const keys = Array.from(new Set(parsed.data.keys));
    const records = await listHostedFiles();
    const processedCardIds = new Set<number>();
    let deletedObjects = 0;
    let deletedCards = 0;
    try {
      for (const key of keys) {
        const linkedFile = records.find(file => collectB2AssetKeys(file).includes(key));
        if (linkedFile) {
          if (processedCardIds.has(linkedFile.id)) continue;
          const assetKeys = collectB2AssetKeys(linkedFile);
          for (const assetKey of assetKeys) await deleteBackblazeB2Object(assetKey);
          if (!await deleteHostedFile(linkedFile.id)) throw new Error("Unable to remove a linked file card");
          processedCardIds.add(linkedFile.id);
          deletedCards += 1;
          deletedObjects += assetKeys.length;
          await recordOwnerUploadEvent("deletion", "success", "A selected file card and all of its B2 assets were permanently deleted.", { name: linkedFile.name, size: linkedFile.fileSize });
          continue;
        }
        await deleteBackblazeB2Object(key);
        deletedObjects += 1;
      }
      await recordOwnerUploadEvent("b2_bulk_deletion", "success", `${deletedObjects} selected B2 object(s) were permanently deleted.`, { name: `${deletedCards} published card(s) also removed` });
      res.json({ deletedObjects, deletedCards });
    } catch (error) {
      console.error("[B2 bulk deletion] Failed", error);
      const detail = deletedObjects > 0 ? `بەشێک سڕایەوە (${deletedObjects} فایل)، بەڵام بەردەوامبوون سەرکەوتوو نەبوو.` : "سڕینەوەی کۆمەڵی فایلەکان سەرکەوتوو نەبوو.";
      await recordOwnerUploadEvent("b2_bulk_deletion", "failure", detail);
      res.status(502).json({ error: detail, deletedObjects, deletedCards });
    }
  });

  app.post("/api/private-owner/:token/storage-health", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    try {
      const health = await verifyPrimaryBackblazeB2Health();
      await recordOwnerUploadEvent("b2_check", "success", "B2 pool 1 authorization and read/write access were verified.");
      res.json(health);
    } catch (error) {
      console.error("[B2 health] Storage verification failed", error);
      await recordOwnerUploadEvent("b2_check", "failure", "B2 storage verification was not successful. Check the connection again shortly.");
      res.status(502).json({ error: "پشکنینی B2 سەرکەوتوو نەبوو؛ تکایە دواتر دووبارە هەوڵ بدە." });
    }
  });

  app.get("/api/private-owner/:token/upload-history", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    res.json(await listOwnerUploadEvents());
  });

  app.post("/api/private-owner/:token/upload-history", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = uploadHistoryFailureSchema.safeParse(req.body);
    if (!parsed.success) return sendInvalidInput(res);
    await recordOwnerUploadEvent("upload", "failure", parsed.data.detail, { name: parsed.data.fileName, size: parsed.data.fileSize });
    res.status(204).end();
  });

  app.post("/api/private-owner/:token/google-drive-metadata", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = z.object({ googleDriveUrl: googleDriveUrlSchema }).safeParse(req.body);
    if (!parsed.success) return sendInvalidInput(res, "لینکی Google Drive دروست نییە.");
    try {
      res.json(await inspectGoogleDriveFile(parsed.data.googleDriveUrl));
    } catch (error) {
      console.warn("[GoogleDriveMetadata] Unable to inspect shared file", error);
      res.status(422).json({ error: "فایلی Google Drive بەردەست نییە. تکایە لە Drive، Anyone with the link هەڵبژێرە و لینکەکە دووبارە دابنێ." });
    }
  });

  app.get("/api/private-owner/:token/site-settings", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    res.json(await getSiteSettings());
  });

  app.put("/api/private-owner/:token/site-settings", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = siteSettingsSchema.safeParse(req.body);
    if (!parsed.success) return sendInvalidInput(res, "ڕێکخستنەکانی وێبسایت دروست نین.");
    res.json(await updateSiteSettings(parsed.data));
  });

  app.post("/api/private-owner/:token/prepare", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = prepareSchema.safeParse(req.body);
    if (!parsed.success) return sendInvalidInput(res);
    try {
      const batch = crypto.randomUUID();
      const [file, cover, previewVideo] = await Promise.all([
        privateUploadTarget("files", `${batch}-${parsed.data.name}`),
        parsed.data.coverMimeType ? privateUploadTarget("covers", `${batch}-cover`) : undefined,
        parsed.data.previewVideoMimeType ? privateUploadTarget("previews", `${batch}-preview-video`) : undefined,
      ]);
      res.json({ file, cover, previewVideo });
    } catch (error) {
      console.error("[Private owner prepare] Direct storage target failed", error);
      res.status(502).json({ error: "ئامادەکردنی بارکردنی ڕاستەوخۆ سەرکەوتوو نەبوو." });
    }
  });

  app.post("/api/private-owner/:token/prepare-cover", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = fileIdSchema.extend({ coverMimeType: z.string().trim().min(1).max(255) }).safeParse(req.body);
    if (!parsed.success) return sendInvalidInput(res);
    if (!await getHostedFileById(parsed.data.id)) return res.status(404).json({ error: "فایل نەدۆزرایەوە." });
    try {
      res.json(await privateUploadTarget("covers", "cover"));
    } catch (error) {
      console.error("[Private owner prepare cover] Direct storage target failed", error);
      res.status(502).json({ error: "ئامادەکردنی بارکردنی ڕاستەوخۆ سەرکەوتوو نەبوو." });
    }
  });

  app.post("/api/private-owner/:token/prepare-preview-video", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = fileIdSchema.extend({ previewVideoMimeType: z.string().trim().regex(/^video\//, "Invalid preview video type") }).safeParse(req.body);
    if (!parsed.success) return sendInvalidInput(res);
    if (!await getHostedFileById(parsed.data.id)) return res.status(404).json({ error: "فایل نەدۆزرایەوە." });
    try {
      res.json(await privateUploadTarget("previews", "preview-video"));
    } catch (error) {
      console.error("[Private owner prepare preview] Direct storage target failed", error);
      res.status(502).json({ error: "ئامادەکردنی بارکردنی ڕاستەوخۆ سەرکەوتوو نەبوو." });
    }
  });

  app.post("/api/private-owner/:token/prepare-replacement", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = fileIdSchema.merge(uploadDetailsSchema.omit({ name: true })).extend({ originalName: z.string().trim().min(1).max(512) }).safeParse(req.body);
    if (!parsed.success) return sendInvalidInput(res);
    if (!await getHostedFileById(parsed.data.id)) return res.status(404).json({ error: "فایل نەدۆزرایەوە." });
    try {
      res.json(await privateUploadTarget("files", parsed.data.originalName));
    } catch (error) {
      console.error("[Private owner prepare replacement] Direct storage target failed", error);
      res.status(502).json({ error: "ئامادەکردنی گۆڕینی فایل سەرکەوتوو نەبوو." });
    }
  });

  app.put("/api/private-owner/:token/upload", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const key = typeof req.query.key === "string" ? req.query.key : "";
    const contentLength = Number(req.header("content-length"));
    const contentType = req.header("content-type")?.split(";", 1)[0] || "application/octet-stream";
    if (!isAllowedOwnerUploadKey(key)) return sendInvalidInput(res, "کلیلی بارکردنی فایل دروست نییە.");
    if (!isAcceptedUploadLength(contentLength)) return res.status(413).json({ error: "قەبارەی فایل دەبێت لە ٥ گ.ب کەمتر بێت." });
    try {
      await storageUploadStream(key, req, contentType, contentLength);
      res.status(204).end();
    } catch (error) {
      console.error("[Private owner upload] Streaming upload failed", error);
      await recordOwnerUploadEvent("upload", "failure", "The server upload fallback did not finish. Please try publishing again.", { name: key });
      res.status(502).json({ error: "بارکردنی فایل سەرکەوتوو نەبوو؛ تکایە دووبارە هەوڵ بدە." });
    }
  });

  app.post("/api/private-owner/:token/finalize", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = validatePrivateOwnerFinalize(req.body);
    if (!parsed.success) return sendInvalidInput(res);
    try {
      const input = parsed.data;
      const coverKey = input.coverKey ?? (input.mimeType.startsWith("image/") ? input.fileKey : undefined);
      const coverImageUrl = coverKey ? (await storageGet(coverKey)).url : undefined;
      const previewVideoUrl = input.previewVideoKey ? (await storageGet(input.previewVideoKey)).url : undefined;
      const created = await createHostedFile({
        name: input.name,
        fileSize: input.fileSize,
        mimeType: input.mimeType,
        fileKey: input.fileKey,
        ...(input.directDownloadUrl ? { directDownloadUrl: input.directDownloadUrl } : {}),
        ...(input.downloadActionMode ? { downloadActionMode: input.downloadActionMode } : {}),
        ...(input.showCopyLink !== undefined ? { showCopyLink: input.showCopyLink } : {}),
        ...(input.note ? { note: input.note } : {}),
        ...(input.keyInfo ? { keyInfo: input.keyInfo } : {}),
        ...(input.keyInfoLabel ? { keyInfoLabel: input.keyInfoLabel } : {}),
        ...(input.expirationLabel ? { expirationLabel: input.expirationLabel } : {}),
        ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
        ...(coverKey && coverImageUrl ? { coverKey, coverImageUrl } : {}),
        ...(input.previewVideoKey && previewVideoUrl ? { previewVideoKey: input.previewVideoKey, previewVideoUrl } : {}),
      });
      if (!created) return res.status(500).json({ error: "فایل پاشەکەوت نەکرا." });
      await recordOwnerUploadEvent("publication", "success", "The file was published successfully.", { name: created.name, size: created.fileSize });
      void notifyFilePublished(created).catch(error => console.warn("[Web Push] Publication notification skipped", error));
      res.status(201).json(created);
    } catch (error) {
      console.error("[Private owner finalize] Publication failed", error);
      await recordOwnerUploadEvent("publication", "failure", "The file upload finished but publication metadata was not saved.", { name: typeof req.body?.name === "string" ? req.body.name : undefined, size: typeof req.body?.fileSize === "number" ? req.body.fileSize : undefined });
      res.status(500).json({ error: "فایل پاشەکەوت نەکرا." });
    }
  });

  app.post("/api/private-owner/:token/publish-google-drive", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = externalPublishSchema.safeParse(req.body);
    if (!parsed.success) return sendInvalidInput(res, "لینکی Google Drive دروست نییە.");
    try {
      const input = parsed.data;
      const created = await createHostedFile({
        name: input.name,
        fileSize: input.fileSize,
        mimeType: input.mimeType,
        fileKey: `external/google-drive/${crypto.randomUUID()}`,
        directDownloadUrl: input.googleDriveUrl,
        downloadActionMode: input.downloadActionMode ?? "ipa",
        showCopyLink: input.showCopyLink ?? 0,
        ...(input.note ? { note: input.note } : {}),
        ...(input.keyInfo ? { keyInfo: input.keyInfo } : {}),
        ...(input.keyInfoLabel ? { keyInfoLabel: input.keyInfoLabel } : {}),
        ...(input.expirationLabel ? { expirationLabel: input.expirationLabel } : {}),
        ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
      });
      if (!created) return res.status(500).json({ error: "فایل پاشەکوت نەکرا." });
      await recordOwnerUploadEvent("publication", "success", "The Google Drive file was published successfully.", { name: created.name, size: created.fileSize });
      void notifyFilePublished(created).catch(error => console.warn("[Web Push] Publication notification skipped", error));
      res.status(201).json(created);
    } catch (error) {
      console.error("[Private owner Google Drive publication] Failed", error);
      await recordOwnerUploadEvent("publication", "failure", "Google Drive publication was not saved.", { name: typeof req.body?.name === "string" ? req.body.name : undefined, size: typeof req.body?.fileSize === "number" ? req.body.fileSize : undefined });
      res.status(500).json({ error: "فایل پاشەکەوت نەکرا." });
    }
  });

  app.patch("/api/private-owner/:token/files/:id", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const parsed = updateSchema.safeParse({ ...req.body, id: Number(req.params.id) });
    if (!parsed.success) return sendInvalidInput(res);
    if (!await getHostedFileById(parsed.data.id)) return res.status(404).json({ error: "فایل نەدۆزرایەوە." });
    const values: { name?: string; fileKey?: string; fileSize?: number; mimeType?: string; coverKey?: string; coverImageUrl?: string; previewVideoKey?: string; previewVideoUrl?: string; directDownloadUrl?: string | null; downloadActionMode?: "ipa" | "direct" | "both" | "none"; showCopyLink?: number; note?: string; keyInfo?: string | null; keyInfoLabel?: string | null; expirationLabel?: string | null; expiresAt?: Date | null } = {};
    if (parsed.data.name) values.name = parsed.data.name;
    if (parsed.data.fileKey && parsed.data.fileSize && parsed.data.mimeType) {
      values.fileKey = parsed.data.fileKey;
      values.fileSize = parsed.data.fileSize;
      values.mimeType = parsed.data.mimeType;
    }
    if (parsed.data.note !== undefined) values.note = parsed.data.note;
    if (parsed.data.directDownloadUrl !== undefined) values.directDownloadUrl = parsed.data.directDownloadUrl;
    if (parsed.data.downloadActionMode !== undefined) values.downloadActionMode = parsed.data.downloadActionMode;
    if (parsed.data.showCopyLink !== undefined) values.showCopyLink = parsed.data.showCopyLink;
    if (parsed.data.keyInfo !== undefined) values.keyInfo = parsed.data.keyInfo;
    if (parsed.data.keyInfoLabel !== undefined) values.keyInfoLabel = parsed.data.keyInfoLabel;
    if (parsed.data.expirationLabel !== undefined) values.expirationLabel = parsed.data.expirationLabel;
    if (parsed.data.expiresAt !== undefined) values.expiresAt = parsed.data.expiresAt;
    if (parsed.data.coverKey) {
      values.coverKey = parsed.data.coverKey;
      values.coverImageUrl = (await storageGet(parsed.data.coverKey)).url;
    }
    if (parsed.data.previewVideoKey) {
      values.previewVideoKey = parsed.data.previewVideoKey;
      values.previewVideoUrl = (await storageGet(parsed.data.previewVideoKey)).url;
    }
    const updated = await updateHostedFile(parsed.data.id, values);
    res.json(updated);
  });

  app.delete("/api/private-owner/:token/files/:id", async (req, res) => {
    if (!requirePrivateCapability(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return sendInvalidInput(res);
    const file = await getHostedFileById(id);
    if (!file) return res.status(404).json({ error: "فایل نەدۆزرایەوە." });
    const b2Keys = collectB2AssetKeys(file);
    try {
      for (const key of b2Keys) await deleteBackblazeB2Object(key);
    } catch (error) {
      console.error("[Private owner B2 cleanup] Failed", error);
      await recordOwnerUploadEvent("deletion", "failure", "File card was kept because B2 cleanup failed.", { name: file.name, size: file.fileSize });
      return res.status(502).json({ error: "سڕینەوەی فایل لە B2 سەرکەوتوو نەبوو؛ کارتەکە پارێزرا." });
    }
    if (!await deleteHostedFile(id)) return res.status(500).json({ error: "کارتەکە نەسڕایەوە." });
    await recordOwnerUploadEvent("deletion", "success", "The file card and its stored B2 assets were deleted.", { name: file.name, size: file.fileSize });
    res.status(204).end();
  });
}
