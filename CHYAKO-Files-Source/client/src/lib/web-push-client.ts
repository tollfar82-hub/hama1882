export type BrowserPushResult = "enabled" | "denied" | "unsupported";

export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const decoded = globalThis.atob(padded);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) bytes[index] = decoded.charCodeAt(index);
  return bytes;
}

export function supportsBrowserPush() {
  return typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
}

export function canShowDownloadCompletionNotification(isPushSupported: boolean, permission: NotificationPermission) {
  return isPushSupported && permission === "granted";
}

export async function showDownloadCompletionNotification(fileName: string, language: string, readyToSave = false) {
  if (!canShowDownloadCompletionNotification(supportsBrowserPush(), Notification.permission)) return false;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration) return false;
  await registration.showNotification("CHYAKO Files", {
    body: language === "en"
      ? (readyToSave ? `“${fileName}” is ready to save in your iPhone share sheet.` : `“${fileName}” has finished downloading.`)
      : (readyToSave ? `«${fileName}» ئامادەیە بۆ پاشەکەوتکردن لە شیتی هاوبەشکردنی ئایفۆن.` : `داونلۆدی «${fileName}» تەواو بوو.`),
    icon: "/manus-storage/chyako-static-header-logo_459806be.webp",
    badge: "/manus-storage/chyako-static-header-logo_459806be.webp",
    tag: `chyako-download-${fileName}`,
    data: { url: "/" },
  });
  return true;
}

export async function enableBrowserPush(): Promise<BrowserPushResult> {
  if (!supportsBrowserPush()) return "unsupported";
  const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (permission !== "granted") return "denied";

  const keyResponse = await fetch("/api/web-push/public-key");
  if (!keyResponse.ok) throw new Error("Browser notifications are temporarily unavailable");
  const { publicKey } = await keyResponse.json() as { publicKey: string };
  const registration = await navigator.serviceWorker.register("/push-service-worker.js", { scope: "/" });
  const activeRegistration = await navigator.serviceWorker.ready;
  const subscription = await activeRegistration.pushManager.getSubscription() ?? await activeRegistration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });
  const response = await fetch("/api/web-push/subscriptions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription.toJSON()),
  });
  if (!response.ok) throw new Error("Browser subscription could not be saved");
  return "enabled";
}

export async function disableBrowserPush() {
  if (!supportsBrowserPush()) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await fetch("/api/web-push/subscriptions", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  await subscription.unsubscribe();
}
