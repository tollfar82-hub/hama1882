import { describe, expect, it } from "vitest";
import { configureBackblazeB2Cors, createBackblazeB2Upload, deleteBackblazeB2FileVersion, getBackblazeB2DownloadUrl } from "./backblazeB2";

describe("active primary Backblaze B2 pool", () => {
  it("configures browser CORS for the website and development preview", async () => {
    const result = await configureBackblazeB2Cors([
      "https://chyakofiles-w6azt2br.manus.space",
      "https://3000-io6awpg9brw5o69qme3iz-59d942cc.us1.manus.computer",
    ]);
    expect(result.allowedOrigins).toContain("https://chyakofiles-w6azt2br.manus.space");
  }, 60_000);

  it("accepts the website CORS preflight for a direct browser upload", async () => {
    const target = await createBackblazeB2Upload("files/chyako-primary-pool-cors.bin");
    const response = await fetch(target.uploadUrl, {
      method: "OPTIONS",
      headers: {
        Origin: "https://chyakofiles-w6azt2br.manus.space",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type,x-bz-file-name,x-bz-content-sha1",
      },
    });
    const responseText = await response.text();
    expect(response.ok, `B2 CORS preflight failed (${response.status}): ${responseText}`).toBe(true);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://chyakofiles-w6azt2br.manus.space");
  }, 60_000);

  it("uploads and downloads a verification file through the active primary pool", async () => {
    const target = await createBackblazeB2Upload("files/chyako-primary-pool-verification.txt");
    expect(target.key).toMatch(/^b2p1\/files\/chyako-primary-pool-verification_[a-f0-9]{8}\.txt$/);
    const body = "CHYAKO Files primary B2 pool verification";
    const uploaded = await fetch(target.uploadUrl, {
      method: target.uploadMethod,
      headers: { "Content-Type": "text/plain", ...target.uploadHeaders },
      body,
    });
    const uploadResponseText = await uploaded.text();
    expect(uploaded.ok, `B2 primary upload failed (${uploaded.status}): ${uploadResponseText}`).toBe(true);
    const metadata = JSON.parse(uploadResponseText) as { fileId?: string; fileName?: string };
    expect(metadata.fileId).toBeTruthy();
    expect(metadata.fileName).toBeTruthy();
    try {
      const url = await getBackblazeB2DownloadUrl(target.key, "chyako-primary-pool-verification.txt");
      const downloaded = await fetch(url);
      const responseText = await downloaded.text();
      expect(downloaded.ok, `B2 primary download failed (${downloaded.status}): ${responseText}`).toBe(true);
      expect(responseText).toBe(body);
    } finally {
      if (metadata.fileId && metadata.fileName) await deleteBackblazeB2FileVersion(metadata.fileName, metadata.fileId);
    }
  }, 60_000);
});
