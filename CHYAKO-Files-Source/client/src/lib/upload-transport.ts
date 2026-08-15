export function shouldPreferDirectStorageUpload(origin: string): boolean {
  try {
    return new URL(origin).hostname.endsWith(".manus.space");
  } catch {
    return false;
  }
}

export function shouldUseDirectStorageUpload(origin: string, isPrivateOwnerLink: boolean): boolean {
  // Private-link authorization is now completed before the server returns a
  // short-lived upload URL. On the published site the browser can therefore
  // send large bytes directly to storage rather than through the app server.
  void isPrivateOwnerLink;
  return shouldPreferDirectStorageUpload(origin);
}
