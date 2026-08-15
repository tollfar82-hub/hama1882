import { bigint, int, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Extend this file with additional tables as your product grows.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  /**
   * Surrogate primary key. Auto-incremented numeric value managed by the database.
   * Use this for relations between tables.
   */
  id: int("id").autoincrement().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const hostedFiles = mysqlTable("hostedFiles", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 512 }).notNull(),
  fileSize: bigint("fileSize", { mode: "number" }).notNull(),
  mimeType: varchar("mimeType", { length: 255 }).notNull(),
  fileKey: varchar("fileKey", { length: 1024 }).notNull().unique(),
  coverKey: varchar("coverKey", { length: 1024 }).unique(),
  coverImageUrl: text("coverImageUrl"),
  previewVideoKey: varchar("previewVideoKey", { length: 1024 }).unique(),
  previewVideoUrl: text("previewVideoUrl"),
  directDownloadUrl: text("directDownloadUrl"),
  downloadActionMode: varchar("downloadActionMode", { length: 16 }).default("ipa").notNull(),
  showCopyLink: int("showCopyLink").default(0).notNull(),
  note: text("note"),
  keyInfo: varchar("keyInfo", { length: 512 }),
  keyInfoLabel: varchar("keyInfoLabel", { length: 120 }),
  expirationLabel: varchar("expirationLabel", { length: 240 }),
  expiresAt: timestamp("expiresAt"),
  expirationNotifiedAt: timestamp("expirationNotifiedAt"),
  uploadedAt: timestamp("uploadedAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  downloadCount: int("downloadCount").default(0).notNull(),
});

export type HostedFile = typeof hostedFiles.$inferSelect;
export type InsertHostedFile = typeof hostedFiles.$inferInsert;

export const ownerUploadEvents = mysqlTable("ownerUploadEvents", {
  id: int("id").autoincrement().primaryKey(),
  eventType: varchar("eventType", { length: 32 }).notNull(),
  status: varchar("status", { length: 16 }).notNull(),
  fileName: varchar("fileName", { length: 512 }),
  fileSize: bigint("fileSize", { mode: "number" }),
  detail: text("detail"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type OwnerUploadEvent = typeof ownerUploadEvents.$inferSelect;
export type InsertOwnerUploadEvent = typeof ownerUploadEvents.$inferInsert;

export const webPushSubscriptions = mysqlTable("webPushSubscriptions", {
  id: int("id").autoincrement().primaryKey(),
  endpoint: varchar("endpoint", { length: 2048 }).notNull().unique(),
  p256dh: varchar("p256dh", { length: 512 }).notNull(),
  auth: varchar("auth", { length: 512 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type WebPushSubscription = typeof webPushSubscriptions.$inferSelect;
export type InsertWebPushSubscription = typeof webPushSubscriptions.$inferInsert;

export const siteSettings = mysqlTable("siteSettings", {
  id: int("id").primaryKey(),
  siteTitle: varchar("siteTitle", { length: 120 }).notNull(),
  siteSubtitle: varchar("siteSubtitle", { length: 280 }).notNull(),
  accentColor: varchar("accentColor", { length: 16 }).notNull(),
  backgroundMode: varchar("backgroundMode", { length: 16 }).default("video").notNull(),
  cardDensity: varchar("cardDensity", { length: 16 }).default("compact").notNull(),
  pageMaxWidth: int("pageMaxWidth").default(1280).notNull(),
  cardVisualHeight: int("cardVisualHeight").default(220).notNull(),
  cardGap: int("cardGap").default(12).notNull(),
  cardRadius: int("cardRadius").default(14).notNull(),
  cardBorderOpacity: int("cardBorderOpacity").default(45).notNull(),
  backgroundStrength: int("backgroundStrength").default(72).notNull(),
  glowMode: varchar("glowMode", { length: 16 }).default("rainbow").notNull(),
  glowColor: varchar("glowColor", { length: 16 }).default("#6ee7ff").notNull(),
  glowStrength: int("glowStrength").default(65).notNull(),
  glowSpread: int("glowSpread").default(120).notNull(),
  toolbarScale: int("toolbarScale").default(100).notNull(),
  publicBackgroundVideoUrl: text("publicBackgroundVideoUrl"),
  publicBackgroundCss: text("publicBackgroundCss"),
  publicBackgroundOpacity: int("publicBackgroundOpacity").default(72).notNull(),
  publicBackgroundBlur: int("publicBackgroundBlur").default(0).notNull(),
  ownerBackgroundVideoUrl: text("ownerBackgroundVideoUrl"),
  ownerBackgroundCss: text("ownerBackgroundCss"),
  showCopyLinksByDefault: int("showCopyLinksByDefault").default(0).notNull(),
  activeB2Pool: varchar("activeB2Pool", { length: 16 }).default("primary").notNull(),
  b2Pool1WarningBytes: bigint("b2Pool1WarningBytes", { mode: "number" }).default(0).notNull(),
  b2Pool2WarningBytes: bigint("b2Pool2WarningBytes", { mode: "number" }).default(0).notNull(),
  b2Pool3WarningBytes: bigint("b2Pool3WarningBytes", { mode: "number" }).default(0).notNull(),
  expirationNotificationScheduleTaskUid: varchar("expirationNotificationScheduleTaskUid", { length: 65 }),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type SiteSettings = typeof siteSettings.$inferSelect;
export type InsertSiteSettings = typeof siteSettings.$inferInsert;
