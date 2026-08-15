import type { Express, Request, Response } from "express";
import { ENV } from "./_core/env";
import { sdk } from "./_core/sdk";
import { matchesOwnerIdentity } from "./_core/trpc";
import { getUserByOpenId } from "./db";
import { matchesPrivateOwnerLink } from "./privateOwnerLink";
import { storageUploadStream } from "./storage";

export const MAX_STREAMED_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024;

export function isAllowedOwnerUploadKey(key: string): boolean {
  return /^(?:(?:b2|b2p1|b2p2|b2p3)\/)?(files|covers|previews)\/[A-Za-z0-9._-]+$/.test(key);
}

export function isAcceptedUploadLength(contentLength: number): boolean {
  return Number.isSafeInteger(contentLength) && contentLength > 0 && contentLength <= MAX_STREAMED_UPLOAD_BYTES;
}

function sendError(res: Response, status: number, error: string) {
  res.status(status).json({ error });
}

export function registerOwnerUploadProxy(app: Express) {
  app.put("/api/owner-upload", async (req: Request, res: Response) => {
    const key = typeof req.query.key === "string" ? req.query.key : "";
    const contentLength = Number(req.header("content-length"));
    const contentType = req.header("content-type")?.split(";", 1)[0] || "application/octet-stream";

    if (!isAllowedOwnerUploadKey(key)) {
      sendError(res, 400, "کلیلی بارکردنی فایل دروست نییە.");
      return;
    }
    if (!isAcceptedUploadLength(contentLength)) {
      sendError(res, 413, "قەبارەی فایل دەبێت لە ٥ گ.ب کەمتر بێت.");
      return;
    }

    let user;
    try {
      user = await sdk.authenticateRequest(req);
    } catch {
      user = null;
    }
    const privateOwnerToken = req.header("x-owner-link") ?? req.query.owner;
    if (!user && matchesPrivateOwnerLink(privateOwnerToken, ENV.ownerPrivateLinkToken)) {
      user = await getUserByOpenId(ENV.ownerOpenId);
    }
    if (!user || !matchesOwnerIdentity(user.openId, ENV.ownerOpenId)) {
      sendError(res, 403, "تەنها خاوەنی وێبسایت دەتوانێت فایل باربکات.");
      return;
    }

    try {
      await storageUploadStream(key, req, contentType, contentLength);
      res.status(204).end();
    } catch (error) {
      console.error("[Owner upload] Streaming upload failed", error);
      sendError(res, 502, "بارکردنی فایل سەرکەوتوو نەبوو؛ تکایە دووبارە هەوڵ بدە.");
    }
  });
}
