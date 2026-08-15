export function isValidDirectDownloadUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "https:") return true;
    if (parsed.protocol !== "itms-services:") return false;

    const manifestUrl = parsed.searchParams.get("url");
    if (parsed.searchParams.get("action") !== "download-manifest" || !manifestUrl) return false;
    return new URL(manifestUrl).protocol === "https:";
  } catch {
    return false;
  }
}
