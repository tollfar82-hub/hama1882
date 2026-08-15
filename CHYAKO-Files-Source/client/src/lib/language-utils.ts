import type { AppLanguage } from "@/contexts/LanguageContext";

export function resolveLanguage(storedLanguage: string | null, requestedLanguage: string | null): AppLanguage {
  if (requestedLanguage === "en" || storedLanguage === "en") return "en";
  return "ckb";
}

export function getStableDocumentDirection(): "ltr" {
  return "ltr";
}
