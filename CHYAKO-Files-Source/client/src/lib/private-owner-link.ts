const OWNER_PATH_PATTERN = /^\/owner\/([A-Za-z0-9_-]{32,128})$/;

export function getPrivateOwnerLinkToken(pathname = window.location.pathname): string | null {
  return OWNER_PATH_PATTERN.exec(pathname)?.[1] ?? null;
}

export function getPrivateOwnerLinkHeaders(pathname = window.location.pathname): Record<string, string> {
  const token = getPrivateOwnerLinkToken(pathname);
  return token ? { "X-Owner-Link": token } : {};
}

export function getPrivateOwnerLinkQuery(pathname = window.location.pathname): string {
  const token = getPrivateOwnerLinkToken(pathname);
  return token ? `owner=${encodeURIComponent(token)}` : "";
}

export function appendPrivateOwnerLinkQuery(url: string, pathname = window.location.pathname): string {
  const query = getPrivateOwnerLinkQuery(pathname);
  if (!query) return url;
  return `${url}${url.includes("?") ? "&" : "?"}${query}`;
}
