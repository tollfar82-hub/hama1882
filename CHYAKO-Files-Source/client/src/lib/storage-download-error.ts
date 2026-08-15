type Language = "ckb" | "en";

const backblazeCapPattern = /download bandwidth or transaction \(class b\) cap exceeded/i;

export function isBackblazeDownloadCapError(value: string) {
  return backblazeCapPattern.test(value);
}

export function getStorageDownloadErrorMessage(status: number, body: string, language: Language) {
  if (isBackblazeDownloadCapError(body)) {
    return language === "en"
      ? "Backblaze has reached its download limit. The owner must raise the B2 cap or add a Google Drive backup link for this file."
      : "کۆگای Backblaze سنووری داونلۆدی پڕکردووە. خاوەنی وێبسایت دەبێت سنووری B2 زیاد بکات یان لینکی پاشبنەمای Google Drive بۆ ئەم فایلە دابنێت.";
  }
  return language === "en"
    ? `This file could not be downloaded right now (error ${status || "unknown"}).`
    : `ئەم فایلە ئێستا نەتوانرا دابەزێت (هەڵەی ${status || "نادیار"}).`;
}
