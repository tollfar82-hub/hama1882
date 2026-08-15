import { describe, expect, it } from "vitest";
import { getUnreadNotificationCount } from "./notification-utils";

describe("notification unread state", () => {
  it("counts only notifications created after the last time the panel was opened", () => {
    const notifications = [{ createdAt: 10 }, { createdAt: 30 }, { createdAt: 50 }];
    expect(getUnreadNotificationCount(notifications, 30)).toBe(1);
    expect(getUnreadNotificationCount(notifications, 50)).toBe(0);
  });
});
