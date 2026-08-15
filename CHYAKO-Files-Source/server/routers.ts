import { COOKIE_NAME } from "@shared/const";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { getSessionCookieOptions } from "./_core/cookies";
import { ENV } from "./_core/env";
import { systemRouter } from "./_core/systemRouter";
import {
  createHostedFile,
  deleteHostedFile,
  getHostedFileById,
  getSiteSettings,
  incrementDownloadCount,
  listHostedFiles,
  updateHostedFile,
  updateSiteSettings,
} from "./db";
import { matchesOwnerIdentity, ownerProcedure, publicProcedure, router } from "./_core/trpc";
import { storageCreateUpload, storageGet } from "./storage";
import { isValidDirectDownloadUrl } from "./directDownloadUrl";
import { getGoogleDriveBrowserDownloadUrl } from "./googleDriveLink";
import { notifyFilePublished } from "./webPush";

const maxUploadBytes = 5 * 1024 * 1024 * 1024;

const fileIdSchema = z.object({ id: z.number().int().positive() });
const uploadDetailsSchema = z.object({
  name: z.string().trim().min(1).max(512),
  fileSize: z.number().int().positive().max(maxUploadBytes),
  mimeType: z.string().trim().min(1).max(255),
});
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
  accentColor: z.union([z.literal(""), z.string().regex(/^#[0-9a-fA-F]{6}$/)]),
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
const directDownloadUrlSchema = z.string().trim().max(2048).refine(isValidDirectDownloadUrl, "Direct download URL must be an HTTPS link or an iOS itms-services manifest link");

function keyFragment(value: string) {
  const normalized = value
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return normalized || "file";
}

function privateUploadTarget(prefix: "files" | "covers" | "previews", name = "file") {
  return { key: `${prefix}/${crypto.randomUUID()}-${keyFragment(name)}` };
}

function notFound() {
  return new TRPCError({ code: "NOT_FOUND", message: "فایل نەدۆزرایەوە." });
}

export const appRouter = router({
    // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    isOwner: publicProcedure.query(({ ctx }) => matchesOwnerIdentity(ctx.user?.openId, ENV.ownerOpenId)),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return {
        success: true,
      } as const;
    }),
  }),
  files: router({
    list: publicProcedure.query(async () => {
      const records = await listHostedFiles();
      const now = new Date();
      return records.filter(file => !file.expiresAt || file.expiresAt > now).map(file => ({
        id: file.id,
        name: file.name,
        fileSize: file.fileSize,
        mimeType: file.mimeType,
        isExternalSource: file.fileKey.startsWith("external/"),
        isGoogleDriveSource: file.fileKey.startsWith("external/google-drive/"),
        googleDriveDownloadUrl: file.fileKey.startsWith("external/google-drive/") && file.directDownloadUrl ? getGoogleDriveBrowserDownloadUrl(file.directDownloadUrl) : null,
        // The gallery only needs to know whether these assets exist. Use our
        // media route so one temporarily unavailable B2 authorization cannot
        // make the complete public listing fail.
        coverImageUrl: file.coverKey ? `/media/${file.id}?asset=cover` : file.coverImageUrl,
        previewVideoUrl: file.previewVideoKey ? `/media/${file.id}?asset=preview` : file.previewVideoUrl,
        directDownloadUrl: file.fileKey.startsWith("external/") && file.directDownloadUrl ? `/download/${file.id}` : file.directDownloadUrl,
        downloadActionMode: file.downloadActionMode,
        showCopyLink: file.showCopyLink,
        note: file.note,
        keyInfo: file.keyInfo,
        keyInfoLabel: file.keyInfoLabel,
        expirationLabel: file.expirationLabel,
        expiresAt: file.expiresAt,
        uploadedAt: file.uploadedAt,
        downloadCount: file.downloadCount,
      }));
    }),
    requestDownload: publicProcedure.input(fileIdSchema).mutation(async ({ input }) => {
      const file = await getHostedFileById(input.id);
      if (!file) throw notFound();
      if (file.expiresAt && file.expiresAt <= new Date()) throw notFound();
      if (file.fileKey.startsWith("external/google-drive/") && file.directDownloadUrl) {
        const url = getGoogleDriveBrowserDownloadUrl(file.directDownloadUrl);
        if (!url) throw new TRPCError({ code: "BAD_REQUEST", message: "Google Drive URL is invalid" });
        return { url, fileName: file.name, fileSize: file.fileSize, mimeType: file.mimeType };
      }
      if (file.fileKey.startsWith("external/") && file.directDownloadUrl) return { url: `/download/${file.id}`, fileName: file.name, fileSize: file.fileSize, mimeType: file.mimeType };
      await incrementDownloadCount(file.id);
      const { url } = await storageGet(file.fileKey, file.name);
      return { url, fileName: file.name, fileSize: file.fileSize, mimeType: file.mimeType };
    }),
    siteSettings: publicProcedure.query(() => getSiteSettings()),
  }),
  admin: router({
    listFiles: ownerProcedure.query(() => listHostedFiles()),
    prepareUpload: ownerProcedure
      .input(uploadDetailsSchema.extend({ coverMimeType: z.string().trim().min(1).max(255).optional(), previewVideoMimeType: z.string().trim().min(1).max(255).optional() }))
      .mutation(async ({ input, ctx }) => {
        const batch = crypto.randomUUID();
        if (ctx.privateOwnerLink) {
          return {
            file: privateUploadTarget("files", `${batch}-${input.name}`),
            cover: input.coverMimeType ? privateUploadTarget("covers", `${batch}-cover`) : undefined,
            previewVideo: input.previewVideoMimeType ? privateUploadTarget("previews", `${batch}-preview-video`) : undefined,
          };
        }
        const file = await storageCreateUpload(`files/${batch}-${keyFragment(input.name)}`);
        const cover = input.coverMimeType
          ? await storageCreateUpload(`covers/${batch}-cover`)
          : undefined;
        const previewVideo = input.previewVideoMimeType
          ? await storageCreateUpload(`previews/${batch}-preview-video`)
          : undefined;
        return { file, cover, previewVideo };
      }),
    prepareCoverUpload: ownerProcedure
      .input(fileIdSchema.extend({ coverMimeType: z.string().trim().min(1).max(255) }))
      .mutation(async ({ input, ctx }) => {
        const record = await getHostedFileById(input.id);
        if (!record) throw notFound();
        if (ctx.privateOwnerLink) return privateUploadTarget("covers", "cover");
        return storageCreateUpload(`covers/${crypto.randomUUID()}-cover`);
      }),
    preparePreviewVideoUpload: ownerProcedure
      .input(fileIdSchema.extend({ previewVideoMimeType: z.string().trim().regex(/^video\//, "تەنها ڤیدیۆی پێشان‌دان قبوڵدەکرێت.") }))
      .mutation(async ({ input, ctx }) => {
        const record = await getHostedFileById(input.id);
        if (!record) throw notFound();
        if (ctx.privateOwnerLink) return privateUploadTarget("previews", "preview-video");
        return storageCreateUpload(`previews/${crypto.randomUUID()}-preview-video`);
      }),
    prepareReplacementUpload: ownerProcedure
      .input(fileIdSchema.extend({ originalName: z.string().trim().min(1).max(512), fileSize: z.number().int().positive().max(maxUploadBytes), mimeType: z.string().trim().min(1).max(255) }))
      .mutation(async ({ input, ctx }) => {
        if (!await getHostedFileById(input.id)) throw notFound();
        if (ctx.privateOwnerLink) return privateUploadTarget("files", input.originalName);
        return storageCreateUpload(`files/${crypto.randomUUID()}-${keyFragment(input.originalName)}`);
      }),
    finalizeUpload: ownerProcedure
      .input(
        uploadDetailsSchema.extend({
          fileKey: z.string().trim().min(1).max(1024),
          coverKey: z.string().trim().min(1).max(1024).optional(),
          previewVideoKey: z.string().trim().min(1).max(1024).optional(),
          directDownloadUrl: directDownloadUrlSchema.optional(),
          downloadActionMode: downloadActionModeSchema.optional(),
          showCopyLink: z.number().int().min(0).max(1).optional(),
          note: fileNoteSchema.optional(),
          keyInfo: keyInfoSchema.optional(),
          keyInfoLabel: shortLabelSchema.optional(),
          expirationLabel: expirationLabelSchema.optional(),
          expiresAt: expiresAtSchema,
        }),
      )
      .mutation(async ({ input }) => {
        const coverKey = input.coverKey ?? (input.mimeType.startsWith("image/") ? input.fileKey : undefined);
        const { coverKey: _providedCoverKey, previewVideoKey, ...metadata } = input;
        const coverImageUrl = coverKey ? (await storageGet(coverKey)).url : undefined;
        const previewVideoUrl = previewVideoKey ? (await storageGet(previewVideoKey)).url : undefined;
        const created = await createHostedFile({ ...metadata, ...(coverKey && coverImageUrl ? { coverKey, coverImageUrl } : {}), ...(previewVideoKey && previewVideoUrl ? { previewVideoKey, previewVideoUrl } : {}) });
        if (!created) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "فایل پاشەکەوت نەکرا." });
        void notifyFilePublished(created).catch(error => console.warn("[Web Push] Publication notification skipped", error));
        return created;
      }),
    updateFile: ownerProcedure
      .input(
        fileIdSchema.extend({
          name: z.string().trim().min(1).max(512).optional(),
          fileKey: z.string().trim().min(1).max(1024).optional(),
          fileSize: z.number().int().positive().max(maxUploadBytes).optional(),
          mimeType: z.string().trim().min(1).max(255).optional(),
          coverKey: z.string().trim().min(1).max(1024).optional(),
          previewVideoKey: z.string().trim().min(1).max(1024).optional(),
          directDownloadUrl: directDownloadUrlSchema.nullable().optional(),
          downloadActionMode: downloadActionModeSchema.optional(),
          showCopyLink: z.number().int().min(0).max(1).optional(),
          note: fileNoteSchema.optional(),
          keyInfo: keyInfoSchema.nullable().optional(),
          keyInfoLabel: shortLabelSchema.nullable().optional(),
          expirationLabel: expirationLabelSchema.nullable().optional(),
          expiresAt: expiresAtSchema,
        }),
      )
      .mutation(async ({ input }) => {
        const record = await getHostedFileById(input.id);
        if (!record) throw notFound();
        const replacementCount = [input.fileKey, input.fileSize, input.mimeType].filter(Boolean).length;
        if (replacementCount > 0 && replacementCount < 3) throw new TRPCError({ code: "BAD_REQUEST", message: "Replacement details are incomplete" });
        const values: { name?: string; fileKey?: string; fileSize?: number; mimeType?: string; coverKey?: string; coverImageUrl?: string; previewVideoKey?: string; previewVideoUrl?: string; directDownloadUrl?: string | null; downloadActionMode?: "ipa" | "direct" | "both" | "none"; showCopyLink?: number; note?: string; keyInfo?: string | null; keyInfoLabel?: string | null; expirationLabel?: string | null; expiresAt?: Date | null } = {};
        if (input.name) values.name = input.name;
        if (input.fileKey && input.fileSize && input.mimeType) {
          values.fileKey = input.fileKey;
          values.fileSize = input.fileSize;
          values.mimeType = input.mimeType;
        }
        if (input.note !== undefined) values.note = input.note;
        if (input.directDownloadUrl !== undefined) values.directDownloadUrl = input.directDownloadUrl;
        if (input.downloadActionMode !== undefined) values.downloadActionMode = input.downloadActionMode;
        if (input.showCopyLink !== undefined) values.showCopyLink = input.showCopyLink;
        if (input.keyInfo !== undefined) values.keyInfo = input.keyInfo;
        if (input.keyInfoLabel !== undefined) values.keyInfoLabel = input.keyInfoLabel;
        if (input.expirationLabel !== undefined) values.expirationLabel = input.expirationLabel;
        if (input.expiresAt !== undefined) values.expiresAt = input.expiresAt;
        if (input.coverKey) {
          values.coverKey = input.coverKey;
          values.coverImageUrl = (await storageGet(input.coverKey)).url;
        }
        if (input.previewVideoKey) {
          values.previewVideoKey = input.previewVideoKey;
          values.previewVideoUrl = (await storageGet(input.previewVideoKey)).url;
        }
        const updated = await updateHostedFile(input.id, values);
        if (!updated) throw notFound();
        return updated;
      }),
    getSiteSettings: ownerProcedure.query(() => getSiteSettings()),
    updateSiteSettings: ownerProcedure.input(siteSettingsSchema).mutation(({ input }) => updateSiteSettings(input)),
    deleteFile: ownerProcedure.input(fileIdSchema).mutation(async ({ input }) => {
      const deleted = await deleteHostedFile(input.id);
      if (!deleted) throw notFound();
      return { success: true } as const;
    }),
  }),
});

export type AppRouter = typeof appRouter;
