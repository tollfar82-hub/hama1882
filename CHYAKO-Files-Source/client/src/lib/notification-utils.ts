export type SiteNotificationRecord = { createdAt: number };

export function getUnreadNotificationCount(items: SiteNotificationRecord[], readAt: number) {
  return items.reduce((count, item) => count + (item.createdAt > readAt ? 1 : 0), 0);
}
