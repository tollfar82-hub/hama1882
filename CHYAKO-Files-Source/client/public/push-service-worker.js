self.addEventListener("push", event => {
  let payload = { title: "CHYAKO Files", body: "", url: "/", tag: "chyako-update" };
  try { payload = { ...payload, ...(event.data ? event.data.json() : {}) }; } catch { /* Keep the safe fallback payload. */ }
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body,
    icon: "/manus-storage/chyako-static-header-logo_459806be.webp",
    badge: "/manus-storage/chyako-static-header-logo_459806be.webp",
    tag: payload.tag,
    data: { url: payload.url },
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(windows => {
    const existing = windows.find(client => client.url === target || client.url.startsWith(self.location.origin));
    return existing ? existing.focus() : clients.openWindow(target);
  }));
});
