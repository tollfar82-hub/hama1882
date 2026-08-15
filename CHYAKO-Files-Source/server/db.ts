import { desc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { and, isNull, lte } from "drizzle-orm";
import { hostedFiles, InsertHostedFile, InsertOwnerUploadEvent, InsertSiteSettings, InsertUser, InsertWebPushSubscription, ownerUploadEvents, siteSettings, users, webPushSubscriptions } from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;

const defaultSiteSettings = {
  id: 1,
  siteTitle: "CHYAKO Files",
  siteSubtitle: "فایلەکانت بە ئاسانی بدۆزەرەوە و دایبەزێنە",
  accentColor: "#b8f4fb",
  backgroundMode: "video",
  cardDensity: "compact",
  pageMaxWidth: 1280,
  cardVisualHeight: 220,
  cardGap: 12,
  cardRadius: 14,
  cardBorderOpacity: 45,
  backgroundStrength: 72,
  glowMode: "rainbow",
  glowColor: "#6ee7ff",
  glowStrength: 65,
  glowSpread: 120,
  toolbarScale: 100,
  publicBackgroundVideoUrl: "",
  publicBackgroundCss: "",
  publicBackgroundOpacity: 72,
  publicBackgroundBlur: 0,
  ownerBackgroundVideoUrl: "",
  ownerBackgroundCss: "",
  showCopyLinksByDefault: 0,
  activeB2Pool: "primary",
  b2Pool1WarningBytes: 0,
  b2Pool2WarningBytes: 0,
  b2Pool3WarningBytes: 0,
  expirationNotificationScheduleTaskUid: null,
} as const;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

export async function listHostedFiles() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(hostedFiles).orderBy(desc(hostedFiles.uploadedAt));
}

export async function getHostedFileById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(hostedFiles).where(eq(hostedFiles.id, id)).limit(1);
  return rows[0];
}

export async function createHostedFile(values: InsertHostedFile) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");

  await db.insert(hostedFiles).values(values);
  const rows = await db.select().from(hostedFiles).where(eq(hostedFiles.fileKey, values.fileKey)).limit(1);
  return rows[0];
}

export async function updateHostedFile(
  id: number,
  values: Partial<Pick<InsertHostedFile, "name" | "fileSize" | "mimeType" | "fileKey" | "coverKey" | "coverImageUrl" | "previewVideoKey" | "previewVideoUrl" | "directDownloadUrl" | "downloadActionMode" | "showCopyLink" | "note" | "keyInfo" | "keyInfoLabel" | "expirationLabel" | "expiresAt">>,
) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");

  await db.update(hostedFiles).set(values).where(eq(hostedFiles.id, id));
  return getHostedFileById(id);
}

export async function getSiteSettings() {
  const db = await getDb();
  if (!db) return defaultSiteSettings;
  const rows = await db.select().from(siteSettings).where(eq(siteSettings.id, 1)).limit(1);
  return rows[0] ?? defaultSiteSettings;
}

export async function updateSiteSettings(values: Pick<InsertSiteSettings, "siteTitle" | "siteSubtitle" | "accentColor" | "backgroundMode" | "cardDensity" | "pageMaxWidth" | "cardVisualHeight" | "cardGap" | "cardRadius" | "cardBorderOpacity" | "backgroundStrength" | "glowMode" | "glowColor" | "glowStrength" | "glowSpread" | "toolbarScale" | "publicBackgroundVideoUrl" | "publicBackgroundCss" | "publicBackgroundOpacity" | "publicBackgroundBlur" | "ownerBackgroundVideoUrl" | "ownerBackgroundCss" | "showCopyLinksByDefault" | "activeB2Pool" | "b2Pool1WarningBytes" | "b2Pool2WarningBytes" | "b2Pool3WarningBytes">) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  await db.insert(siteSettings).values({ id: 1, ...values }).onDuplicateKeyUpdate({ set: values });
  return getSiteSettings();
}

export async function setExpirationNotificationScheduleTaskUid(taskUid: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  await db.insert(siteSettings).values({ ...defaultSiteSettings, expirationNotificationScheduleTaskUid: taskUid }).onDuplicateKeyUpdate({
    set: { expirationNotificationScheduleTaskUid: taskUid },
  });
}

export async function deleteHostedFile(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");

  const existing = await getHostedFileById(id);
  if (!existing) return undefined;
  await db.delete(hostedFiles).where(eq(hostedFiles.id, id));
  return existing;
}

export async function incrementDownloadCount(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  await db
    .update(hostedFiles)
    .set({ downloadCount: sql`${hostedFiles.downloadCount} + 1` })
    .where(eq(hostedFiles.id, id));
}

export async function createOwnerUploadEvent(values: Omit<InsertOwnerUploadEvent, "id" | "createdAt">) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  await db.insert(ownerUploadEvents).values(values);
}

export async function listOwnerUploadEvents(limit = 60) {
  const db = await getDb();
  if (!db) return [];
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
  return db.select().from(ownerUploadEvents).orderBy(desc(ownerUploadEvents.createdAt)).limit(safeLimit);
}

export async function upsertWebPushSubscription(values: Pick<InsertWebPushSubscription, "endpoint" | "p256dh" | "auth">) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  await db.insert(webPushSubscriptions).values(values).onDuplicateKeyUpdate({
    set: { p256dh: values.p256dh, auth: values.auth, updatedAt: new Date() },
  });
}

export async function listWebPushSubscriptions() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(webPushSubscriptions);
}

export async function deleteWebPushSubscription(endpoint: string) {
  const db = await getDb();
  if (!db) return;
  await db.delete(webPushSubscriptions).where(eq(webPushSubscriptions.endpoint, endpoint));
}

export async function listUnnotifiedExpiredHostedFiles(now: Date) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(hostedFiles).where(and(lte(hostedFiles.expiresAt, now), isNull(hostedFiles.expirationNotifiedAt)));
}

export async function markHostedFileExpirationNotified(id: number, notifiedAt = new Date()) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  await db.update(hostedFiles).set({ expirationNotifiedAt: notifiedAt }).where(eq(hostedFiles.id, id));
}
