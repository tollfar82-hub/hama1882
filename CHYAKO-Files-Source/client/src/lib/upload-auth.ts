export function getUploadAuthorizationHeader(sessionToken: string | null | undefined): Record<string, string> {
  const token = sessionToken?.trim();
  return token ? { Authorization: `Bearer ${token}` } : {};
}
