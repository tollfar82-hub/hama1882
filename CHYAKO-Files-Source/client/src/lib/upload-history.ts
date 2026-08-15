export type UploadHistoryFilter = "all" | "failures";

export function filterUploadHistory<T extends { status: string }>(events: T[], filter: UploadHistoryFilter): T[] {
  return filter === "failures" ? events.filter(event => event.status === "failure") : events;
}
