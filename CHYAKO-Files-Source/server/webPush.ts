import type { Express, Request, Response } from "express";
import webpush from "web-push";
import { z } from "zod";
import { deleteWebPushSubscription, listUnnotifiedExpiredHostedFiles, listWebPushSubscriptions, markHostedFileExpirationNotified, upsertWebPushSubscription } from "./db";
import { ENV } from "./_core/env";
import { sdk } from "./_core/sdk";
import type { HostedFile } from "../drizzle/schema";
import { isApprovedPushEndpoint } from "./webPush.validation";

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2048).refine(isApprovedPushEndpoint, "Unsupported browser push endpoint"),
  keys: z.object({
    p256dh: z.string().min(16).max(512),
    auth: z.string().min(8).max(512),
  }),
});

type PushPayload = { title: string; body: string; url: string; tag: string };

function hasVapidConfiguration() {
  return Boolean(ENV.vapidPublicKey && ENV.vapidPrivateKey);
}

function configureWebPush() {
  if (!hasVapidConfiguration()) throw new Error("Web Push VAPID keys are not configured");
  webpush.setVapidDetails("https://chyakofiles-w6azt2br.manus.space", ENV.vapidPublicKey, ENV.vapidPrivateKey);
}

function toSubscription(record: { endpoint: string; p256dh: string; auth: string }) {
  return { endpoint: record.endpoint, keys: { p256dh: record.p256dh, auth: record.auth } };
}

function formatFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, index);
  return `${value >= 100 || index === 0 ? Math.round(value) : value.toFixed(value >= 10 ? 1 : 2)} ${units[index]}`;
}

function conciseNote(note: string | null) {
  if (!note) return "";
  return note.length > 120 ? `${note.slice(0, 117)}…` : note;
}

function formatExpiry(expiresAt: Date | null) {
  if (!expiresAt) return "";
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" }).format(expiresAt);
}

export async function sendWebPushNotification(payload: PushPayload) {
  if (!hasVapidConfiguration()) return { subscriptions: 0, delivered: 0, failed: 0 };
  configureWebPush();
  const subscriptions = await listWebPushSubscriptions();
  let delivered = 0;
  let failed = 0;

  await Promise.all(subscriptions.map(async subscription => {
    try {
      await webpush.sendNotification(toSubscription(subscription), JSON.stringify(payload), { TTL: 86_400 });
      delivered += 1;
    } catch (error) {
      const statusCode = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 0;
      if (statusCode === 404 || statusCode === 410) await deleteWebPushSubscription(subscription.endpoint);
      else {
        failed += 1;
        console.warn("[Web Push] Failed to deliver a notification", error);
      }
    }
  }));

  if (subscriptions.length > 0 && delivered === 0 && failed > 0) throw new Error("Web Push delivery failed for all active subscriptions");
  return { subscriptions: subscriptions.length, delivered, failed };
}

export function getFilePublishedPushPayload(file: HostedFile): PushPayload {
  const summary = conciseNote(file.note) || formatFileSize(file.fileSize);
  const expiry = formatExpiry(file.expiresAt);
  const body = [
    `ناو: ${file.name}`,
    summary,
    expiry ? `کاتی بەسەرچوون: ${expiry} UTC` : "کاتی بەسەرچوون نییە",
    "ئێستا ڕاستەوخۆ دایبەزێنە.",
  ].join(" • ");
  return {
    title: `فایلێکی نوێ: ${file.name}`,
    body,
    url: `/download/${file.id}`,
    tag: `chyako-published-${file.id}`,
  };
}

export function getFileExpiredPushPayload(file: HostedFile): PushPayload {
  const expiry = formatExpiry(file.expiresAt);
  return {
    title: `کاتی فایل تەواو بوو: ${file.name}`,
    body: `ناو: ${file.name} • کاتی بەسەرچوون: ${expiry || "—"} UTC • فایلەکە ئێستا لە گەلەری گشتی شاردراوەتەوە و ناتوانرێت دابەزێت.`,
    url: "/",
    tag: `chyako-expired-${file.id}`,
  };
}

export async function notifyFilePublished(file: HostedFile) {
  return sendWebPushNotification(getFilePublishedPushPayload(file));
}

export async function notifyExpiredFiles() {
  const expiredFiles = await listUnnotifiedExpiredHostedFiles(new Date());
  let processed = 0;
  for (const file of expiredFiles) {
    await sendWebPushNotification(getFileExpiredPushPayload(file));
    await markHostedFileExpirationNotified(file.id);
    processed += 1;
  }
  return { processed };
}

export function registerWebPushRoutes(app: Express) {
  app.get("/api/web-push/public-key", (_req: Request, res: Response) => {
    if (!hasVapidConfiguration()) return res.status(503).json({ error: "Web Push is unavailable" });
    res.json({ publicKey: ENV.vapidPublicKey });
  });

  app.post("/api/web-push/subscriptions", async (req: Request, res: Response) => {
    const parsed = subscriptionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid browser subscription" });
    await upsertWebPushSubscription({
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.keys.p256dh,
      auth: parsed.data.keys.auth,
    });
    res.status(201).json({ ok: true });
  });

  app.delete("/api/web-push/subscriptions", async (req: Request, res: Response) => {
    const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint : "";
    if (!endpoint || endpoint.length > 2048) return res.status(400).json({ error: "Invalid browser subscription" });
    await deleteWebPushSubscription(endpoint);
    res.status(204).end();
  });

  app.post("/api/scheduled/notify-expired-files", async (req: Request, res: Response) => {
    try {
      const user = await sdk.authenticateRequest(req);
      if (!user.isCron || !user.taskUid) return res.status(403).json({ error: "cron-only" });
      res.json({ ok: true, ...(await notifyExpiredFiles()) });
    } catch (error) {
      console.error("[Web Push] Expiration notification run failed", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "Unknown notification error",
        context: { url: req.originalUrl },
        timestamp: new Date().toISOString(),
      });
    }
  });
}
