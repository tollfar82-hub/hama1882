import { describe, expect, it } from "vitest";
import { getServerErrorTranslationKey } from "./server-error-utils";

describe("server error localization", () => {
  it("maps server-originated Sorani errors to language-neutral keys for English display", () => {
    expect(getServerErrorTranslationKey("فایل نەدۆزرایەوە.")).toBe("fileNotFound");
    expect(getServerErrorTranslationKey("فایل پاشەکەوت نەکرا.")).toBe("saveFailed");
    expect(getServerErrorTranslationKey("تەنها خاوەنی وێبسایت دەتوانێت فایل باربکات.")).toBe("ownerUploadOnly");
    expect(getServerErrorTranslationKey("کلیلی بارکردنی فایل دروست نییە.")).toBe("invalidUploadKey");
    expect(getServerErrorTranslationKey("تەنها ڤیدیۆی پێشان‌دان قبوڵدەکرێت.")).toBe("invalidPreview");
    expect(getServerErrorTranslationKey("قەبارەی فایل دەبێت لە ٥ گ.ب کەمتر بێت.")).toBe("fileLimit");
    expect(getServerErrorTranslationKey("بارکردنی فایل سەرکەوتوو نەبوو؛ تکایە دووبارە هەوڵ بدە.")).toBe("uploadFailed");
  });

  it("leaves unknown server errors on the safe localized fallback path", () => {
    expect(getServerErrorTranslationKey("unexpected failure")).toBeNull();
  });
});
