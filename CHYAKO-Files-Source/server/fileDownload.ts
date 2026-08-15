import type { Express, Response } from "express";
import { once } from "node:events";
import { getHostedFileById, incrementDownloadCount } from "./db";
import { getGoogleDriveBrowserDownloadUrl, getGoogleDriveDownloadError } from "./googleDriveLink";
import { storageGet, storageProbeLargeB2Download } from "./storage";
import { isBackblazeB2Key } from "./backblazeB2";
import { isBackblazeDownloadCapError } from "../client/src/lib/storage-download-error";

/**
 * A conventional HTTP download route is intentionally kept separate from tRPC.
 * This lets the browser or operating system take ownership of a direct file
 * transfer when a visitor opens a copied share link.
 */
type MediaAsset = "file" | "cover" | "preview";
const LARGE_EXTERNAL_DOWNLOAD_BYTES = 50 * 1024 * 1024;

async function redirectLargeGoogleDriveFile(res: Response, file: NonNullable<Awaited<ReturnType<typeof getHostedFileById>>>, recordDownload: boolean) {
  const upstreamUrl = file.directDownloadUrl ? getGoogleDriveBrowserDownloadUrl(file.directDownloadUrl) : null;
  if (!upstreamUrl) {
    res.status(404).send("External file not found");
    return;
  }

  if (recordDownload) await incrementDownloadCount(file.id);
  res.set("Cache-Control", "no-store");
  res.redirect(302, upstreamUrl);
}

async function streamGoogleDriveFile(res: Response, file: NonNullable<Awaited<ReturnType<typeof getHostedFileById>>>, recordDownload: boolean, range?: string) {
  const upstreamUrl = file.directDownloadUrl ? getGoogleDriveBrowserDownloadUrl(file.directDownloadUrl) : null;
  if (!upstreamUrl) {
    res.status(404).send("External file not found");
    return;
  }

  const upstream = await fetch(upstreamUrl, {
    redirect: "follow",
    headers: range ? { Range: range } : undefined,
  });
  const providerError = getGoogleDriveDownloadError(upstream.status, upstream.headers.get("content-type"));
  if (providerError || !upstream.body) {
    res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).type("text/plain").send(providerError || "External file download is unavailable");
    return;
  }

  if (recordDownload) await incrementDownloadCount(file.id);
  const contentType = upstream.headers.get("content-type") || file.mimeType || "application/octet-stream";
  const contentLength = upstream.headers.get("content-length");
  res.status(upstream.status === 206 ? 206 : 200);
  res.set("Content-Type", contentType);
  res.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`);
  res.set("Cache-Control", "no-store");
  res.set("Accept-Ranges", "bytes");
  if (contentLength) res.set("Content-Length", contentLength);
  const contentRange = upstream.headers.get("content-range");
  if (contentRange) res.set("Content-Range", contentRange);

  try {
    for await (const chunk of upstream.body as unknown as AsyncIterable<Uint8Array>) {
      if (!res.write(chunk)) await once(res, "drain");
    }
    res.end();
  } catch (error) {
    console.error("[GoogleDriveDownload] Unable to stream external file", error);
    if (!res.headersSent) res.status(502).send("External file download failed");
    else res.destroy(error instanceof Error ? error : undefined);
  }
}

async function probeGoogleDriveFile(res: Response, file: NonNullable<Awaited<ReturnType<typeof getHostedFileById>>>) {
  const upstreamUrl = file.directDownloadUrl ? getGoogleDriveBrowserDownloadUrl(file.directDownloadUrl) : null;
  if (!upstreamUrl) {
    res.status(404).set("X-CHYAKO-Download-Status", "missing").end();
    return;
  }

  const upstream = await fetch(upstreamUrl, { method: "HEAD", redirect: "follow" });
  const providerError = getGoogleDriveDownloadError(upstream.status, upstream.headers.get("content-type"));
  if (providerError) {
    res.status(409).set("X-CHYAKO-Download-Status", "google-drive-unavailable").end();
    return;
  }

  res.status(204).set("X-CHYAKO-Download-Status", "ready").end();
}

function getStoredAssetKey(file: Awaited<ReturnType<typeof getHostedFileById>>, asset: MediaAsset) {
  if (!file) return null;
  if (asset === "cover") return file.coverKey ?? file.fileKey;
  if (asset === "preview") return file.previewVideoKey ?? file.fileKey;
  return file.fileKey;
}

async function redirectToStoredFile(res: Response, fileId: number, recordDownload: boolean, asset: MediaAsset = "file", range?: string) {
  const file = await getHostedFileById(fileId);
  if (!file) {
    res.status(404).send("File not found");
    return;
  }

  if (file.expiresAt && file.expiresAt <= new Date()) {
    res.status(404).send("File not found");
    return;
  }

  if (asset === "file" && file.fileKey.startsWith("external/google-drive/") && file.directDownloadUrl) {
    if (!range && file.fileSize >= LARGE_EXTERNAL_DOWNLOAD_BYTES) {
      await redirectLargeGoogleDriveFile(res, file, recordDownload);
      return;
    }
    await streamGoogleDriveFile(res, file, recordDownload, range);
    return;
  }

  const assetKey = getStoredAssetKey(file, asset);
  if (!assetKey || (asset === "cover" && !file.coverKey) || (asset === "preview" && !file.previewVideoKey)) {
    res.status(404).send("Media asset not found");
    return;
  }

  if (recordDownload) await incrementDownloadCount(file.id);
  if (asset === "file" && isBackblazeB2Key(assetKey)) {
    const probe = await storageProbeLargeB2Download(assetKey, file.name);
    if (!probe.ready) {
      if (isBackblazeDownloadCapError(probe.body)) {
        res.status(409).set("X-CHYAKO-Download-Status", "b2-cap").type("text/plain").send("Backblaze download capacity is temporarily unavailable for this file. The owner must add a backup link or republish the file to another B2 pool.");
        return;
      }
      res.status(probe.status >= 400 && probe.status < 600 ? probe.status : 502).set("X-CHYAKO-Download-Status", "unavailable").type("text/plain").send("This B2 file is temporarily unavailable for download.");
      return;
    }
  }
  const { url } = await storageGet(assetKey);
  res.set("Cache-Control", recordDownload ? "no-store" : "public, max-age=3600");
  res.redirect(307, url);
}

function parseFileId(value: string): number | undefined {
  const fileId = Number(value);
  return Number.isSafeInteger(fileId) && fileId > 0 ? fileId : undefined;
}

export function registerFileDownloadRoute(app: Express) {
  app.head("/download/:fileId", async (req, res) => {
    const fileId = parseFileId(req.params.fileId);
    if (!fileId) {
      res.status(400).set("X-CHYAKO-Download-Status", "invalid").end();
      return;
    }

    try {
      const file = await getHostedFileById(fileId);
      if (!file || (file.expiresAt && file.expiresAt <= new Date())) {
        res.status(404).set("X-CHYAKO-Download-Status", "missing").end();
        return;
      }
      if (file.fileKey.startsWith("external/google-drive/") && file.directDownloadUrl) {
        await probeGoogleDriveFile(res, file);
        return;
      }
      if (isBackblazeB2Key(file.fileKey)) {
        const probe = await storageProbeLargeB2Download(file.fileKey, file.name);
        if (!probe.ready) {
          const status = isBackblazeDownloadCapError(probe.body) ? "b2-cap" : "unavailable";
          res.status(status === "b2-cap" ? 409 : 502).set("X-CHYAKO-Download-Status", status).end();
          return;
        }
      }
      res.status(204).set("X-CHYAKO-Download-Status", "ready").end();
    } catch (error) {
      console.error("[FileDownloadProbe] Unable to probe download", error);
      res.status(502).set("X-CHYAKO-Download-Status", "unavailable").end();
    }
  });

  app.get("/download/:fileId", async (req, res) => {
    const fileId = parseFileId(req.params.fileId);

    if (!fileId) {
      res.status(400).send("Invalid file identifier");
      return;
    }

    try {
      await redirectToStoredFile(res, fileId, true, "file", req.headers.range);
    } catch (error) {
      console.error("[FileDownload] Unable to start download", error);
      res.status(502).send("Unable to start download");
    }
  });

  app.get("/media/:fileId", async (req, res) => {
    const fileId = parseFileId(req.params.fileId);
    if (!fileId) {
      res.status(400).send("Invalid file identifier");
      return;
    }

    try {
      const asset = req.query.asset === "cover" || req.query.asset === "preview" ? req.query.asset : "file";
      await redirectToStoredFile(res, fileId, false, asset);
    } catch (error) {
      console.error("[MediaPreview] Unable to load media", error);
      res.status(502).send("Unable to load media");
    }
  });
}
