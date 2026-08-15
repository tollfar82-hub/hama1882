export type ServerErrorTranslationKey = "fileNotFound" | "saveFailed" | "ownerUploadOnly" | "invalidUploadKey" | "invalidPreview" | "fileLimit" | "uploadFailed";

export function getServerErrorTranslationKey(message: string): ServerErrorTranslationKey | null {
  if (message.includes("فایل نەدۆزرایەوە")) return "fileNotFound";
  if (message.includes("فایل پاشەکەوت نەکرا")) return "saveFailed";
  if (message.includes("تەنها خاوەنی وێبسایت")) return "ownerUploadOnly";
  if (message.includes("کلیلی بارکردنی فایل")) return "invalidUploadKey";
  if (message.includes("تەنها ڤیدیۆی پێشان‌دان")) return "invalidPreview";
  if (message.includes("قەبارەی فایل")) return "fileLimit";
  if (message.includes("بارکردنی فایل سەرکەوتوو نەبوو")) return "uploadFailed";
  return null;
}
