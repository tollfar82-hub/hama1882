import { useAuth } from "@/_core/hooks/useAuth";
import { startLogin } from "@/const";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { trpc } from "@/lib/trpc";
import { formatBytes, formatDate, formatDuration } from "@/lib/file-utils";
import { getUploadAuthorizationHeader } from "@/lib/upload-auth";
import { getPrivateOwnerLinkHeaders, getPrivateOwnerLinkQuery } from "@/lib/private-owner-link";
import { getPrivateOwnerLinkToken } from "@/lib/private-owner-link";
import { getPrivateOwnerApiUrl, privateOwnerApi, type GoogleDriveMetadata, type OwnerStorageHealth, type OwnerStorageObject, type OwnerStoragePoolStatus, type OwnerStoragePoolUsage, type OwnerUploadHistoryEvent } from "@/lib/private-owner-api";
import { getUploadMetrics } from "@/lib/upload-progress";
import { filterUploadHistory, type UploadHistoryFilter } from "@/lib/upload-history";
import { areAllB2ObjectKeysSelected, filterB2Objects, getB2ObjectPage, type B2ObjectFilter } from "@/lib/b2-object-manager";
import "@/owner-history.css";
import { getServerErrorTranslationKey } from "@/lib/server-error-utils";
import { shouldUseDirectStorageUpload } from "@/lib/upload-transport";
import { getExpirationAtPublicationCompletion, hasValidPublicationExpiration } from "@/lib/publication-expiration";
import { getOwnerFileShareLink } from "@/lib/owner-file-link";
import type { ExpirationUnit } from "@/lib/expiration-time";
import { DIRECT_UPLOAD_MAX_ATTEMPTS, DIRECT_UPLOAD_STALL_MS, getDirectUploadRetryDelayMs, shouldUseProxyFallbackAfterDirectFailure } from "@/lib/resilient-upload";
import { getFirstDroppedFile, getPreviewVideoMimeType, isPreviewVideo } from "@/lib/upload-utils";
import {
  ArrowRight,
  Check,
  Copy,
  FileImage,
  FileUp,
  Film,
  FolderUp,
  History,
  KeyRound,
  Loader2,
  LogOut,
  Palette,
  Pencil,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UploadCloud,
  Moon,
  Sun,
  X,
} from "lucide-react";
import { ChangeEvent, DragEvent, FormEvent, KeyboardEvent, type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { toast } from "sonner";

type AdminFile = {
  id: number;
  name: string;
  fileSize: number;
  coverImageUrl: string | null;
  previewVideoUrl: string | null;
  note: string | null;
  keyInfo: string | null;
  keyInfoLabel: string | null;
  expirationLabel: string | null;
  directDownloadUrl: string | null;
  downloadActionMode: "ipa" | "direct" | "both" | "none";
  showCopyLink: number;
  mimeType: string;
  uploadedAt: Date;
  downloadCount: number;
};

const MAX_DIRECT_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024;

type UploadTransfer = { completedBytes: number; totalBytes: number; startedAtMs: number; attempt: number };
type UploadTarget = { key: string; uploadUrl?: string; uploadMethod?: "PUT" | "POST"; uploadHeaders?: Record<string, string> };
type UploadMessages = { interrupted: string; aborted: string; failed: string };
type UploadControl = { signal?: AbortSignal };
function sendUpload(file: File, url: string, headers: Record<string, string>, messages: UploadMessages, onProgress?: (loadedBytes: number) => void, method: "PUT" | "POST" = "PUT", control?: UploadControl) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    let settled = false;
    let lastProgressAtMs = performance.now();
    let lastProgressReportedAtMs = 0;
    const settle = (callback: () => void) => {
      if (settled) return;
      settled = true;
      window.clearInterval(stallTimer);
      control?.signal?.removeEventListener("abort", abortFromSignal);
      callback();
    };
    const abortFromSignal = () => request.abort();
    const stallTimer = window.setInterval(() => {
      if (performance.now() - lastProgressAtMs >= DIRECT_UPLOAD_STALL_MS) request.abort();
    }, 2_000);
    request.open(method, url);
    for (const [header, value] of Object.entries(headers)) request.setRequestHeader(header, value);
    request.upload.onloadstart = () => { lastProgressAtMs = performance.now(); };
    request.upload.onprogress = event => {
      const now = performance.now();
      lastProgressAtMs = now;
      if (event.lengthComputable && (event.loaded === event.total || now - lastProgressReportedAtMs >= 240)) {
        lastProgressReportedAtMs = now;
        onProgress?.(event.loaded);
      }
    };
    request.onerror = () => settle(() => reject(new Error(messages.interrupted)));
    request.onabort = () => settle(() => reject(new Error(control?.signal?.aborted ? messages.aborted : messages.interrupted)));
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        settle(resolve);
        return;
      }
      try {
        const response = JSON.parse(request.responseText) as { error?: string };
        settle(() => reject(new Error(response.error || messages.failed)));
      } catch {
        settle(() => reject(new Error(messages.failed)));
      }
    };
    if (control?.signal?.aborted) {
      request.abort();
      return;
    }
    control?.signal?.addEventListener("abort", abortFromSignal, { once: true });
    request.send(file);
  });
}

async function sendDirectUploadWithRecovery(file: File, url: string, headers: Record<string, string>, messages: UploadMessages, onProgress?: (loadedBytes: number) => void, onAttempt?: (attempt: number) => void, method: "PUT" | "POST" = "PUT", control?: UploadControl) {
  let latestError: unknown;
  for (let attempt = 1; attempt <= DIRECT_UPLOAD_MAX_ATTEMPTS; attempt += 1) {
    onAttempt?.(attempt);
    try {
      await sendUpload(file, url, headers, messages, onProgress, method, control);
      return;
    } catch (error) {
      latestError = error;
      if (control?.signal?.aborted) throw error;
      onProgress?.(0);
      if (attempt < DIRECT_UPLOAD_MAX_ATTEMPTS) {
        await new Promise(resolve => window.setTimeout(resolve, getDirectUploadRetryDelayMs(attempt)));
      }
    }
  }
  throw latestError instanceof Error ? latestError : new Error(messages.failed);
}

async function putToStorage(file: File, target: UploadTarget, messages: UploadMessages, onProgress?: (loadedBytes: number) => void, onAttempt?: (attempt: number) => void, control?: UploadControl, contentTypeOverride?: string) {
  const contentType = contentTypeOverride || file.type || "application/octet-stream";
  const privateOwnerLinkActive = Boolean(getPrivateOwnerLinkToken());
  // Every target from the owner API is an already-authorized B2 destination.
  // Send bytes directly to it even from custom or preview domains, avoiding
  // the application server as an unnecessary throughput bottleneck.
  if (target.uploadUrl) {
    try {
      await sendDirectUploadWithRecovery(file, target.uploadUrl, { "Content-Type": contentType, ...target.uploadHeaders }, messages, onProgress, onAttempt, target.uploadMethod, control);
      return;
    } catch (error) {
      if (!shouldUseProxyFallbackAfterDirectFailure(file.size)) throw error;
      onProgress?.(0);
    }
  }
  if (privateOwnerLinkActive) {
    const privateUploadUrl = `${getPrivateOwnerApiUrl("/upload")}?key=${encodeURIComponent(target.key)}`;
    await sendUpload(file, privateUploadUrl, { "Content-Type": contentType }, messages, onProgress, "PUT", control);
    return;
  }
  const token = window.sessionStorage.getItem("manus-cookie");
  const privateOwnerLinkQuery = getPrivateOwnerLinkQuery();
  const ownerUploadUrl = `/api/owner-upload?key=${encodeURIComponent(target.key)}${privateOwnerLinkQuery ? `&${privateOwnerLinkQuery}` : ""}`;
  await sendUpload(file, ownerUploadUrl, { "Content-Type": contentType, ...getPrivateOwnerLinkHeaders(), ...getUploadAuthorizationHeader(token) }, messages, onProgress, "PUT", control);
}

export default function Admin() {
  const [, navigate] = useLocation();
  const { user, loading, logout } = useAuth();
  const privateOwnerLinkActive = Boolean(getPrivateOwnerLinkToken());
  const { t, toggleLanguage, language } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const ownerQuery = trpc.auth.isOwner.useQuery(undefined, { enabled: Boolean(user) && !privateOwnerLinkActive });
  const isOwner = privateOwnerLinkActive || ownerQuery.data === true;
  const utils = trpc.useUtils();
  const filesQuery = trpc.admin.listFiles.useQuery(undefined, { enabled: isOwner && !privateOwnerLinkActive });
  const prepareUpload = trpc.admin.prepareUpload.useMutation();
  const finalizeUpload = trpc.admin.finalizeUpload.useMutation();
  const prepareCoverUpload = trpc.admin.prepareCoverUpload.useMutation();
  const preparePreviewVideoUpload = trpc.admin.preparePreviewVideoUpload.useMutation();
  const prepareReplacementUpload = trpc.admin.prepareReplacementUpload.useMutation();
  const updateFile = trpc.admin.updateFile.useMutation();
  const deleteFile = trpc.admin.deleteFile.useMutation();
  const ownerSiteSettings = trpc.admin.getSiteSettings.useQuery(undefined, { enabled: isOwner && !privateOwnerLinkActive });
  const updateOwnerSiteSettings = trpc.admin.updateSiteSettings.useMutation();

  const [binary, setBinary] = useState<File | null>(null);
  const [publicationSource, setPublicationSource] = useState<"upload" | "google-drive">("upload");
  const [googleDriveUrl, setGoogleDriveUrl] = useState("");
  const [googleDriveMetadata, setGoogleDriveMetadata] = useState<GoogleDriveMetadata | null>(null);
  const [googleDriveMetadataLoading, setGoogleDriveMetadataLoading] = useState(false);
  const [cover, setCover] = useState<File | null>(null);
  const [previewVideo, setPreviewVideo] = useState<File | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [displayNote, setDisplayNote] = useState("");
  const [keyInfo, setKeyInfo] = useState("");
  const [keyInfoLabel, setKeyInfoLabel] = useState("");
  const [directDownloadUrl, setDirectDownloadUrl] = useState("");
  const [downloadActionMode, setDownloadActionMode] = useState<"ipa" | "direct" | "both" | "none">("ipa");
  const [showCopyLink, setShowCopyLink] = useState(0);
  const [expirationAmount, setExpirationAmount] = useState("");
  const [expirationUnit, setExpirationUnit] = useState<ExpirationUnit>("never");
  const [expirationLabel, setExpirationLabel] = useState("");
  const [uploading, setUploading] = useState(false);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [uploadTransfer, setUploadTransfer] = useState<UploadTransfer | null>(null);
  const [uploadClock, setUploadClock] = useState(() => performance.now());
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingNote, setEditingNote] = useState("");
  const [editingKeyInfo, setEditingKeyInfo] = useState("");
  const [editingKeyInfoLabel, setEditingKeyInfoLabel] = useState("");
  const [editingDirectDownloadUrl, setEditingDirectDownloadUrl] = useState("");
  const [editingDownloadActionMode, setEditingDownloadActionMode] = useState<"ipa" | "direct" | "both" | "none">("ipa");
  const [editingShowCopyLink, setEditingShowCopyLink] = useState(0);
  const [editingExpirationLabel, setEditingExpirationLabel] = useState("");
  const [replacementBinary, setReplacementBinary] = useState<File | null>(null);
  const [replacementCover, setReplacementCover] = useState<File | null>(null);
  const [replacementPreviewVideo, setReplacementPreviewVideo] = useState<File | null>(null);
  const [isBinaryDragging, setIsBinaryDragging] = useState(false);
  const [isCoverDragging, setIsCoverDragging] = useState(false);
  const [isPreviewVideoDragging, setIsPreviewVideoDragging] = useState(false);
  const [privateRecords, setPrivateRecords] = useState<AdminFile[]>([]);
  const [privateFilesLoading, setPrivateFilesLoading] = useState(false);
  const [privateFilesError, setPrivateFilesError] = useState(false);
  const [storagePools, setStoragePools] = useState<OwnerStoragePoolStatus[]>([]);
  const [storageUsage, setStorageUsage] = useState<OwnerStoragePoolUsage[]>([]);
  const [storageUsageLoading, setStorageUsageLoading] = useState(false);
  const [storageUsageError, setStorageUsageError] = useState(false);
  const [storageObjectPool, setStorageObjectPool] = useState<"primary" | "secondary" | "tertiary">("primary");
  const [storageObjects, setStorageObjects] = useState<OwnerStorageObject[]>([]);
  const [storageObjectsLoading, setStorageObjectsLoading] = useState(false);
  const [storageObjectsError, setStorageObjectsError] = useState(false);
  const [deletingStorageObjectKey, setDeletingStorageObjectKey] = useState<string | null>(null);
  const [storageObjectFilter, setStorageObjectFilter] = useState<B2ObjectFilter>("all");
  const [storageObjectPage, setStorageObjectPage] = useState(1);
  const [selectedStorageObjectKeys, setSelectedStorageObjectKeys] = useState<string[]>([]);
  const [isDeletingSelectedStorageObjects, setIsDeletingSelectedStorageObjects] = useState(false);
  const [storageHealth, setStorageHealth] = useState<OwnerStorageHealth | null>(null);
  const [isCheckingStorage, setIsCheckingStorage] = useState(false);
  const [uploadHistory, setUploadHistory] = useState<OwnerUploadHistoryEvent[]>([]);
  const [uploadHistoryLoading, setUploadHistoryLoading] = useState(false);
  const [uploadHistoryError, setUploadHistoryError] = useState(false);
  const [uploadHistoryFilter, setUploadHistoryFilter] = useState<UploadHistoryFilter>("all");
  const [siteTitle, setSiteTitle] = useState("CHYAKO Files");
  const [siteSubtitle, setSiteSubtitle] = useState("فایلەکانت بە ئاسانی بدۆزەرەوە و دایبەزێنە");
  const [accentColor, setAccentColor] = useState("#b8f4fb");
  const [backgroundMode, setBackgroundMode] = useState<"video" | "dim" | "plain">("video");
  const [cardDensity, setCardDensity] = useState<"compact" | "comfortable">("compact");
  const [pageMaxWidth, setPageMaxWidth] = useState(1280);
  const [cardVisualHeight, setCardVisualHeight] = useState(220);
  const [cardGap, setCardGap] = useState(12);
  const [cardRadius, setCardRadius] = useState(14);
  const [cardBorderOpacity, setCardBorderOpacity] = useState(45);
  const [backgroundStrength, setBackgroundStrength] = useState(72);
  const [glowMode, setGlowMode] = useState<"rainbow" | "single" | "off">("rainbow");
  const [glowColor, setGlowColor] = useState("#6ee7ff");
  const [glowStrength, setGlowStrength] = useState(65);
  const [glowSpread, setGlowSpread] = useState(120);
  const [toolbarScale, setToolbarScale] = useState(100);
  const [publicBackgroundVideoUrl, setPublicBackgroundVideoUrl] = useState("");
  const [publicBackgroundCss, setPublicBackgroundCss] = useState("");
  const [publicBackgroundOpacity, setPublicBackgroundOpacity] = useState(72);
  const [publicBackgroundBlur, setPublicBackgroundBlur] = useState(0);
  const [ownerBackgroundVideoUrl, setOwnerBackgroundVideoUrl] = useState("");
  const [ownerBackgroundCss, setOwnerBackgroundCss] = useState("");
  const [showCopyLinksByDefault, setShowCopyLinksByDefault] = useState(0);
  const [activeB2Pool, setActiveB2Pool] = useState<"primary" | "secondary" | "tertiary">("primary");
  const [b2Pool1WarningGb, setB2Pool1WarningGb] = useState(0);
  const [b2Pool2WarningGb, setB2Pool2WarningGb] = useState(0);
  const [b2Pool3WarningGb, setB2Pool3WarningGb] = useState(0);
  const [activeOwnerTab, setActiveOwnerTab] = useState<"publish" | "files" | "history" | "website" | "background" | "editor">("publish");
  const [activeEditorPanel, setActiveEditorPanel] = useState<"content" | "layout" | "effects" | "background">("content");
  const [designPreviewOpen, setDesignPreviewOpen] = useState(false);
  const [siteSettingsSaving, setSiteSettingsSaving] = useState(false);
  const binaryInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const previewVideoInputRef = useRef<HTMLInputElement>(null);
  const replacementBinaryInputRef = useRef<HTMLInputElement>(null);

  const reloadPrivateFiles = useCallback(async () => {
    if (!privateOwnerLinkActive) return;
    try {
      setPrivateFilesLoading(true);
      setPrivateFilesError(false);
      const result = await privateOwnerApi.listFiles();
      setPrivateRecords(result as AdminFile[]);
    } catch {
      setPrivateFilesError(true);
    } finally {
      setPrivateFilesLoading(false);
    }
  }, [privateOwnerLinkActive]);

  const reloadStoragePools = useCallback(async () => {
    if (!privateOwnerLinkActive) return;
    try {
      setStoragePools(await privateOwnerApi.getStoragePools());
    } catch {
      setStoragePools([]);
    }
  }, [privateOwnerLinkActive]);

  const reloadStorageUsage = useCallback(async (refresh = false) => {
    if (!privateOwnerLinkActive) return;
    try {
      setStorageUsageLoading(true);
      setStorageUsageError(false);
      setStorageUsage(await privateOwnerApi.getStorageUsage(refresh));
    } catch {
      setStorageUsageError(true);
    } finally {
      setStorageUsageLoading(false);
    }
  }, [privateOwnerLinkActive]);

  const reloadStorageObjects = useCallback(async (pool = storageObjectPool) => {
    if (!privateOwnerLinkActive) return;
    try {
      setStorageObjectsLoading(true);
      setStorageObjectsError(false);
      setStorageObjects(await privateOwnerApi.getStorageObjects(pool));
      setSelectedStorageObjectKeys([]);
    } catch {
      setStorageObjectsError(true);
    } finally {
      setStorageObjectsLoading(false);
    }
  }, [privateOwnerLinkActive, storageObjectPool]);

  const reloadUploadHistory = useCallback(async () => {
    if (!privateOwnerLinkActive) return;
    try {
      setUploadHistoryLoading(true);
      setUploadHistoryError(false);
      setUploadHistory(await privateOwnerApi.getUploadHistory());
    } catch {
      setUploadHistoryError(true);
    } finally {
      setUploadHistoryLoading(false);
    }
  }, [privateOwnerLinkActive]);

  const checkStorageHealth = async () => {
    if (!privateOwnerLinkActive) return;
    try {
      setIsCheckingStorage(true);
      const health = await privateOwnerApi.checkStorageHealth();
      setStorageHealth(health);
      await Promise.all([reloadStoragePools(), reloadStorageUsage(true), reloadUploadHistory()]);
      toast.success(language === "en" ? "B2 storage is working and ready for files." : "کۆگای B2 کاردەکات و ئامادەی فایلەکانە.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (language === "en" ? "B2 storage verification failed." : "پشکنینی کۆگای B2 سەرکەوتوو نەبوو."));
    } finally {
      setIsCheckingStorage(false);
    }
  };

  const deleteStorageObject = async (object: OwnerStorageObject) => {
    const warning = object.linkedFile
      ? (language === "en" ? `This will permanently delete the published card “${object.linkedFile.name}” and all of its B2 assets. Continue?` : `ئەمە کارتی بڵاوکراوی «${object.linkedFile.name}» و هەموو فایلەکانی B2 ـی بە تەواوی دەسڕێتەوە. بەردەوام بیت؟`)
      : (language === "en" ? `Permanently delete “${object.name}” from B2? This cannot be undone.` : `«${object.name}» بە تەواوی لە B2 بسڕدرێتەوە؟ ئەمە ناگەڕێتەوە.`);
    if (!window.confirm(warning)) return;
    try {
      setDeletingStorageObjectKey(object.key);
      await privateOwnerApi.deleteStorageObject(object.key);
      await Promise.all([reloadStorageObjects(), reloadStorageUsage(true), reloadPrivateFiles(), reloadUploadHistory()]);
      toast.success(language === "en" ? "The B2 file was permanently deleted." : "فایلی B2 بە تەواوی سڕایەوە.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (language === "en" ? "The B2 file could not be deleted." : "سڕینەوەی فایلی B2 سەرکەوتوو نەبوو."));
    } finally {
      setDeletingStorageObjectKey(null);
    }
  };

  const deleteSelectedStorageObjects = async () => {
    if (selectedStorageObjectKeys.length === 0) return;
    const selectedObjects = storageObjects.filter(object => selectedStorageObjectKeys.includes(object.key));
    const linkedCardCount = new Set(selectedObjects.flatMap(object => object.linkedFile ? [object.linkedFile.id] : [])).size;
    const warning = language === "en"
      ? `Permanently delete ${selectedObjects.length} selected B2 file(s)? ${linkedCardCount ? `${linkedCardCount} published card(s) and every related B2 asset will also be deleted. ` : ""}This cannot be undone.`
      : `${selectedObjects.length} فایلی هەڵبژێردراوی B2 بە تەواوی بسڕدرێتەوە؟ ${linkedCardCount ? `${linkedCardCount} کارتی بڵاوکراوە و هەموو asset ـە پەیوەستەکانی B2 ـیش دەسڕێتەوە. ` : ""}ئەمە ناگەڕێتەوە.`;
    if (!window.confirm(warning)) return;
    try {
      setIsDeletingSelectedStorageObjects(true);
      const result = await privateOwnerApi.deleteStorageObjects(selectedStorageObjectKeys);
      setSelectedStorageObjectKeys([]);
      setStorageObjectPage(1);
      await Promise.all([reloadStorageObjects(), reloadStorageUsage(true), reloadPrivateFiles(), reloadUploadHistory()]);
      toast.success(language === "en" ? `${result.deletedObjects} B2 file(s) were permanently deleted.` : `${result.deletedObjects} فایلی B2 بە تەواوی سڕایەوە.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (language === "en" ? "The selected B2 files could not be deleted." : "سڕینەوەی فایلە هەڵبژێردراوەکانی B2 سەرکەوتوو نەبوو."));
    } finally {
      setIsDeletingSelectedStorageObjects(false);
    }
  };

  const resolveGoogleDriveMetadata = useCallback(async (value = googleDriveUrl) => {
    const url = value.trim();
    if (!url || !privateOwnerLinkActive) return null;
    try {
      setGoogleDriveMetadataLoading(true);
      const metadata = await privateOwnerApi.inspectGoogleDrive(url);
      setGoogleDriveMetadata(metadata);
      if (metadata.name) setDisplayName(current => current.trim() ? current : metadata.name!);
      return metadata;
    } catch (error) {
      setGoogleDriveMetadata(null);
      toast.error(error instanceof Error ? error.message : "فایلی Google Drive بەردەست نییە.");
      return null;
    } finally {
      setGoogleDriveMetadataLoading(false);
    }
  }, [googleDriveUrl, privateOwnerLinkActive]);

  const applySiteSettings = useCallback((settings: { siteTitle: string; siteSubtitle: string; accentColor: string; backgroundMode: string; cardDensity: string; pageMaxWidth: number; cardVisualHeight: number; cardGap: number; cardRadius: number; cardBorderOpacity: number; backgroundStrength: number; glowMode: string; glowColor: string; glowStrength: number; glowSpread: number; toolbarScale: number; publicBackgroundVideoUrl: string | null; publicBackgroundCss: string | null; publicBackgroundOpacity: number | null; publicBackgroundBlur: number | null; ownerBackgroundVideoUrl: string | null; ownerBackgroundCss: string | null; showCopyLinksByDefault?: number | null; activeB2Pool?: string | null; b2Pool1WarningBytes?: number | null; b2Pool2WarningBytes?: number | null; b2Pool3WarningBytes?: number | null }) => {
    setSiteTitle(settings.siteTitle);
    setSiteSubtitle(settings.siteSubtitle);
    setAccentColor(settings.accentColor);
    setBackgroundMode(settings.backgroundMode === "dim" || settings.backgroundMode === "plain" ? settings.backgroundMode : "video");
    setCardDensity(settings.cardDensity === "comfortable" ? "comfortable" : "compact");
    setPageMaxWidth(settings.pageMaxWidth);
    setCardVisualHeight(settings.cardVisualHeight);
    setCardGap(settings.cardGap);
    setCardRadius(settings.cardRadius);
    setCardBorderOpacity(settings.cardBorderOpacity);
    setBackgroundStrength(settings.backgroundStrength);
    setGlowMode(settings.glowMode === "single" || settings.glowMode === "off" ? settings.glowMode : "rainbow");
    setGlowColor(settings.glowColor);
    setGlowStrength(settings.glowStrength);
    setGlowSpread(settings.glowSpread);
    setToolbarScale(Math.min(200, Math.max(60, settings.toolbarScale)));
    setPublicBackgroundVideoUrl(settings.publicBackgroundVideoUrl ?? "");
    setPublicBackgroundCss(settings.publicBackgroundCss ?? "");
    setPublicBackgroundOpacity(Math.min(100, Math.max(0, settings.publicBackgroundOpacity ?? settings.backgroundStrength ?? 72)));
    setPublicBackgroundBlur(Math.min(24, Math.max(0, settings.publicBackgroundBlur ?? 0)));
    setOwnerBackgroundVideoUrl(settings.ownerBackgroundVideoUrl ?? "");
    setOwnerBackgroundCss(settings.ownerBackgroundCss ?? "");
    setShowCopyLinksByDefault(settings.showCopyLinksByDefault ? 1 : 0);
    setActiveB2Pool(settings.activeB2Pool === "secondary" || settings.activeB2Pool === "tertiary" ? settings.activeB2Pool : "primary");
    setB2Pool1WarningGb(Math.max(0, (settings.b2Pool1WarningBytes ?? 0) / 1024 ** 3));
    setB2Pool2WarningGb(Math.max(0, (settings.b2Pool2WarningBytes ?? 0) / 1024 ** 3));
    setB2Pool3WarningGb(Math.max(0, (settings.b2Pool3WarningBytes ?? 0) / 1024 ** 3));
  }, []);

  const reloadPrivateSiteSettings = useCallback(async () => {
    if (!privateOwnerLinkActive) return;
    try {
      applySiteSettings(await privateOwnerApi.getSiteSettings());
    } catch {
      toast.error("ڕێکخستنەکانی وێبسایت بارنەکرا.");
    }
  }, [applySiteSettings, privateOwnerLinkActive]);
  const records = privateOwnerLinkActive ? privateRecords : (filesQuery.data ?? []) as AdminFile[];
  const filesLoading = privateOwnerLinkActive ? privateFilesLoading : filesQuery.isLoading;
  const filesError = privateOwnerLinkActive ? privateFilesError : filesQuery.isError;
  const isBusy = uploading || prepareUpload.isPending || finalizeUpload.isPending;
  const selectedFileName = useMemo(() => displayName.trim() || binary?.name || "", [binary?.name, displayName]);
  const uploadMetrics = useMemo(
    () => uploadTransfer ? getUploadMetrics(uploadTransfer.completedBytes, uploadTransfer.totalBytes, uploadTransfer.startedAtMs, uploadClock) : null,
    [uploadClock, uploadTransfer],
  );
  const visibleUploadHistory = useMemo(() => filterUploadHistory(uploadHistory, uploadHistoryFilter), [uploadHistory, uploadHistoryFilter]);
  const filteredStorageObjects = useMemo(() => filterB2Objects(storageObjects, storageObjectFilter), [storageObjectFilter, storageObjects]);
  const storageObjectPageSize = 12;
  const storageObjectPaging = useMemo(() => getB2ObjectPage(filteredStorageObjects, storageObjectPage, storageObjectPageSize), [filteredStorageObjects, storageObjectPage]);
  const activeStorageObjectPage = storageObjectPaging.page;
  const storageObjectPageCount = storageObjectPaging.pageCount;
  const visibleStorageObjects = storageObjectPaging.objects;
  const allFilteredStorageObjectsSelected = areAllB2ObjectKeysSelected(filteredStorageObjects, selectedStorageObjectKeys);

  useEffect(() => {
    if (!uploading) return;
    const timer = window.setInterval(() => setUploadClock(performance.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [uploading]);

  useEffect(() => {
    void reloadPrivateFiles();
  }, [reloadPrivateFiles]);

  useEffect(() => {
    void reloadStoragePools();
  }, [reloadStoragePools]);

  useEffect(() => {
    void reloadStorageUsage();
  }, [reloadStorageUsage]);

  useEffect(() => {
    void reloadStorageObjects();
  }, [reloadStorageObjects]);

  useEffect(() => {
    setStorageObjectPage(1);
    setSelectedStorageObjectKeys([]);
  }, [storageObjectFilter, storageObjectPool]);

  useEffect(() => {
    void reloadUploadHistory();
  }, [reloadUploadHistory]);

  useEffect(() => {
    void reloadPrivateSiteSettings();
  }, [reloadPrivateSiteSettings]);

  useEffect(() => {
    if (ownerSiteSettings.data) applySiteSettings(ownerSiteSettings.data);
  }, [applySiteSettings, ownerSiteSettings.data]);

  const uploadMessages = useMemo(() => ({ interrupted: t("uploadInterrupted"), aborted: t("uploadAborted"), failed: t("uploadFailed") }), [t]);
  const localizedError = (error: unknown, fallback: "uploadFailed" | "updateFailed") => {
    const message = error instanceof Error ? error.message : "";
    const translationKey = getServerErrorTranslationKey(message);
    if (translationKey) return t(translationKey);
    return message || t(fallback);
  };

  const selectBinary = (file: File | null) => {
    if (file && file.size > MAX_DIRECT_UPLOAD_BYTES) {
      toast.error(t("fileLimit"));
      setBinary(null);
      return;
    }
    setBinary(file);
    if (file && !displayName) setDisplayName(file.name);
  };

  const selectCover = (file: File | null) => setCover(file);

  const selectPreviewVideo = (file: File | null) => {
    if (file && !isPreviewVideo(file)) {
      toast.error(t("invalidPreview"));
      return;
    }
    setPreviewVideo(file);
  };

  const chooseBinary = (event: ChangeEvent<HTMLInputElement>) => {
    selectBinary(getFirstDroppedFile(event.target.files));
  };

  const openPicker = (event: KeyboardEvent<HTMLLabelElement>, input: React.RefObject<HTMLInputElement | null>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    input.current?.click();
  };

  const handleBinaryDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsBinaryDragging(false);
    selectBinary(getFirstDroppedFile(event.dataTransfer.files));
  };

  const handleCoverDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsCoverDragging(false);
    const dropped = getFirstDroppedFile(event.dataTransfer.files);
    if (dropped && !dropped.type.startsWith("image/")) {
      toast.error(t("invalidCover"));
      return;
    }
    selectCover(dropped);
  };

  const handlePreviewVideoDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsPreviewVideoDragging(false);
    selectPreviewVideo(getFirstDroppedFile(event.dataTransfer.files));
  };

  const submitUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const usingGoogleDrive = publicationSource === "google-drive";
    let driveMetadata: GoogleDriveMetadata | null = null;
    let publicationName = selectedFileName;
    if (!hasValidPublicationExpiration(expirationAmount, expirationUnit)) {
      toast.error(language === "en" ? "Enter a valid expiration amount." : "تکایە ژمارەیەکی دروست بۆ بەسەرچوون بنووسە.");
      return;
    }
    if (!usingGoogleDrive && (!binary || !selectedFileName)) {
      toast.error(t("selectFile"));
      return;
    }
    if (usingGoogleDrive && !privateOwnerLinkActive) {
      toast.error("بڵاوکردنەوەی Google Drive تەنها لە لینکی تایبەتی بەڕێوبەرەوە بەردەستە.");
      return;
    }
    if (usingGoogleDrive) {
      if (!googleDriveUrl.trim()) {
        toast.error("تکایە لینکی Google Drive دابنێ.");
        return;
      }
      driveMetadata = googleDriveMetadata ?? await resolveGoogleDriveMetadata();
      if (!driveMetadata) return;
      publicationName = displayName.trim() || driveMetadata.name || "";
      if (!publicationName) {
        toast.error("ناوی فایل لە Google Drive نەدۆزرایەوە؛ تکایە ناوێک بنووسە.");
        return;
      }
    }

    try {
      setUploading(true);
      const uploadAbortController = new AbortController();
      uploadAbortRef.current = uploadAbortController;
      setUploadSuccess(null);
      if (usingGoogleDrive) {
        const created = await privateOwnerApi.publishGoogleDrive({
          name: publicationName,
          fileSize: driveMetadata!.fileSize,
          mimeType: driveMetadata!.mimeType,
          googleDriveUrl: googleDriveUrl.trim(),
          downloadActionMode,
          showCopyLink,
          ...(displayNote.trim() ? { note: displayNote.trim() } : {}),
          ...(keyInfo.trim() ? { keyInfo: keyInfo.trim() } : {}),
          ...(keyInfoLabel.trim() ? { keyInfoLabel: keyInfoLabel.trim() } : {}),
          ...(expirationLabel.trim() ? { expirationLabel: expirationLabel.trim() } : {}),
        });
        if (cover) {
          const target = await privateOwnerApi.prepareCover({ id: created.id, coverMimeType: cover.type || "image/jpeg" });
        await putToStorage(cover, target, uploadMessages, undefined, undefined, { signal: uploadAbortController.signal });
          await privateOwnerApi.update(created.id, { coverKey: target.key });
        }
        if (previewVideo) {
          const previewVideoMimeType = getPreviewVideoMimeType(previewVideo) ?? "video/mp4";
          const target = await privateOwnerApi.preparePreviewVideo({ id: created.id, previewVideoMimeType });
        await putToStorage(previewVideo, target, uploadMessages, undefined, undefined, { signal: uploadAbortController.signal }, previewVideoMimeType);
          await privateOwnerApi.update(created.id, { previewVideoKey: target.key });
        }
        const expiresAt = getExpirationAtPublicationCompletion(expirationAmount, expirationUnit);
        if (expiresAt) await privateOwnerApi.update(created.id, { expiresAt });
        await reloadPrivateFiles();
        toast.success(t("uploadPublished"));
        setUploadSuccess(publicationName);
        setGoogleDriveUrl("");
        setGoogleDriveMetadata(null);
        setCover(null);
        setPreviewVideo(null);
        setDisplayName("");
        setDisplayNote("");
        setKeyInfo("");
        setKeyInfoLabel("");
        setExpirationLabel("");
        setDownloadActionMode("ipa");
        setShowCopyLink(0);
        return;
      }
      if (!binary) throw new Error(t("selectFile"));
      const startedAtMs = performance.now();
      const totalBytes = binary.size + (cover?.size ?? 0) + (previewVideo?.size ?? 0);
      setUploadTransfer({ completedBytes: 0, totalBytes, startedAtMs, attempt: 1 });
      setUploadClock(startedAtMs);
      setUploadProgress(0);
      const prepareInput = {
        name: selectedFileName,
        fileSize: binary.size,
        mimeType: binary.type || "application/octet-stream",
        ...(cover ? { coverMimeType: cover.type || "image/jpeg" } : {}),
        ...(previewVideo ? { previewVideoMimeType: getPreviewVideoMimeType(previewVideo) ?? "video/mp4" } : {}),
      };
      const prepared = privateOwnerLinkActive ? await privateOwnerApi.prepare(prepareInput) : await prepareUpload.mutateAsync(prepareInput);
      let uploadedFileBytes = 0;
      let uploadedCoverBytes = 0;
      let uploadedPreviewVideoBytes = 0;
      const reportTransferredBytes = () => {
        const completedBytes = uploadedFileBytes + uploadedCoverBytes + uploadedPreviewVideoBytes;
        setUploadTransfer(current => current ? { ...current, completedBytes } : current);
        setUploadClock(performance.now());
      };
      await putToStorage(
        binary,
        prepared.file,
        uploadMessages,
        loadedBytes => { uploadedFileBytes = loadedBytes; reportTransferredBytes(); },
        attempt => setUploadTransfer(current => current ? { ...current, attempt } : current),
        { signal: uploadAbortController.signal },
      );
      if (cover && prepared.cover) {
        await putToStorage(cover, prepared.cover, uploadMessages, loadedBytes => { uploadedCoverBytes = loadedBytes; reportTransferredBytes(); }, undefined, { signal: uploadAbortController.signal });
      }
      if (previewVideo && prepared.previewVideo) {
        await putToStorage(previewVideo, prepared.previewVideo, uploadMessages, loadedBytes => { uploadedPreviewVideoBytes = loadedBytes; reportTransferredBytes(); }, undefined, { signal: uploadAbortController.signal }, getPreviewVideoMimeType(previewVideo) ?? "video/mp4");
      }
      uploadedFileBytes = binary.size;
      uploadedCoverBytes = cover?.size ?? 0;
      uploadedPreviewVideoBytes = previewVideo?.size ?? 0;
      reportTransferredBytes();
      setUploadProgress(96);
      // Start the public expiration period only after every selected asset has
      // arrived in storage. Short periods must never expire during the upload.
      const expiresAt = getExpirationAtPublicationCompletion(expirationAmount, expirationUnit);
      const finalizeInput = {
        name: selectedFileName,
        fileSize: binary.size,
        mimeType: binary.type || "application/octet-stream",
        fileKey: prepared.file.key,
        ...(prepared.cover ? { coverKey: prepared.cover.key } : {}),
        ...(prepared.previewVideo ? { previewVideoKey: prepared.previewVideo.key } : {}),
        ...(directDownloadUrl.trim() ? { directDownloadUrl: directDownloadUrl.trim() } : {}),
        downloadActionMode,
        showCopyLink,
        ...(displayNote.trim() ? { note: displayNote.trim() } : {}),
        ...(keyInfo.trim() ? { keyInfo: keyInfo.trim() } : {}),
        ...(keyInfoLabel.trim() ? { keyInfoLabel: keyInfoLabel.trim() } : {}),
        ...(expirationLabel.trim() ? { expirationLabel: expirationLabel.trim() } : {}),
        ...(expiresAt ? { expiresAt } : {}),
      };
      if (privateOwnerLinkActive) await privateOwnerApi.finalize(finalizeInput);
      else await finalizeUpload.mutateAsync(finalizeInput);
      setUploadProgress(100);
      if (privateOwnerLinkActive) await reloadPrivateFiles();
      else await utils.admin.listFiles.invalidate();
      toast.success(t("uploadPublished"));
      setUploadSuccess(selectedFileName);
      setBinary(null);
      setCover(null);
      setPreviewVideo(null);
      setDisplayName("");
      setDisplayNote("");
      setKeyInfo("");
      setKeyInfoLabel("");
      setDirectDownloadUrl("");
      setDownloadActionMode("ipa");
      setShowCopyLink(0);
      setExpirationAmount("");
      setExpirationUnit("never");
      setExpirationLabel("");
      setTimeout(() => setUploadProgress(0), 600);
    } catch (error) {
      if (privateOwnerLinkActive && !uploadAbortRef.current?.signal.aborted) {
        const detail = error instanceof Error ? error.message : "The browser could not complete the upload.";
        void privateOwnerApi.recordUploadFailure({ fileName: selectedFileName || binary?.name, fileSize: binary?.size, detail }).then(reloadUploadHistory).catch(() => undefined);
      }
      toast.error(localizedError(error, "uploadFailed"));
      setUploadProgress(0);
    } finally {
      uploadAbortRef.current = null;
      setUploadTransfer(null);
      setUploading(false);
    }
  };

  const cancelActiveUpload = () => {
    uploadAbortRef.current?.abort();
    setBinary(null);
    setCover(null);
    setPreviewVideo(null);
    setUploadProgress(0);
    setUploadTransfer(null);
    setUploadSuccess(null);
    toast.message(language === "en" ? "Upload cancelled and removed." : "بارکردن ڕاگیرا و لابرا.");
  };

  const startEditing = (file: AdminFile) => {
    setEditingId(file.id);
    setEditingName(file.name);
    setEditingNote(file.note ?? "");
    setEditingKeyInfo(file.keyInfo ?? "");
    setEditingKeyInfoLabel(file.keyInfoLabel ?? "");
    setEditingDirectDownloadUrl(file.directDownloadUrl ?? "");
    setEditingDownloadActionMode(file.downloadActionMode ?? "ipa");
    setEditingShowCopyLink(file.showCopyLink ? 1 : 0);
    setEditingExpirationLabel(file.expirationLabel ?? "");
    setReplacementBinary(null);
    setReplacementCover(null);
    setReplacementPreviewVideo(null);
  };

  const saveEdit = async (file: AdminFile) => {
    try {
      let fileKey: string | undefined;
      let fileSize: number | undefined;
      let mimeType: string | undefined;
      if (replacementBinary) {
        const prepareInput = { id: file.id, originalName: replacementBinary.name, fileSize: replacementBinary.size, mimeType: replacementBinary.type || "application/octet-stream" };
        const prepared = privateOwnerLinkActive ? await privateOwnerApi.prepareReplacement(prepareInput) : await prepareReplacementUpload.mutateAsync(prepareInput);
        await putToStorage(replacementBinary, prepared, uploadMessages);
        fileKey = prepared.key;
        fileSize = replacementBinary.size;
        mimeType = replacementBinary.type || "application/octet-stream";
      }
      let coverKey: string | undefined;
      let previewVideoKey: string | undefined;
      if (replacementCover) {
        const prepareInput = {
          id: file.id,
          coverMimeType: replacementCover.type || "image/jpeg",
        };
        const prepared = privateOwnerLinkActive ? await privateOwnerApi.prepareCover(prepareInput) : await prepareCoverUpload.mutateAsync(prepareInput);
        await putToStorage(replacementCover, prepared, uploadMessages);
        coverKey = prepared.key;
      }
      if (replacementPreviewVideo) {
        const prepareInput = {
          id: file.id,
          previewVideoMimeType: replacementPreviewVideo.type,
        };
        const prepared = privateOwnerLinkActive ? await privateOwnerApi.preparePreviewVideo(prepareInput) : await preparePreviewVideoUpload.mutateAsync(prepareInput);
        await putToStorage(replacementPreviewVideo, prepared, uploadMessages);
        previewVideoKey = prepared.key;
      }
      const updateInput = {
        id: file.id,
        name: editingName.trim() || file.name,
        ...(fileKey && fileSize && mimeType ? { fileKey, fileSize, mimeType } : {}),
        note: editingNote.trim(),
        keyInfo: editingKeyInfo.trim() || null,
        keyInfoLabel: editingKeyInfoLabel.trim() || null,
        directDownloadUrl: editingDirectDownloadUrl.trim() || null,
        downloadActionMode: editingDownloadActionMode,
        showCopyLink: editingShowCopyLink,
        expirationLabel: editingExpirationLabel.trim() || null,
        ...(coverKey ? { coverKey } : {}),
        ...(previewVideoKey ? { previewVideoKey } : {}),
      };
      if (privateOwnerLinkActive) await privateOwnerApi.update(file.id, updateInput);
      else await updateFile.mutateAsync(updateInput);
      if (privateOwnerLinkActive) await reloadPrivateFiles();
      else await utils.admin.listFiles.invalidate();
      setEditingId(null);
      toast.success(t("updateSaved"));
    } catch (error) {
      toast.error(localizedError(error, "updateFailed"));
    }
  };

  const removeFile = async (file: AdminFile) => {
    if (!window.confirm(t("deleteConfirm").replace("{name}", file.name))) return;
    try {
      if (privateOwnerLinkActive) await privateOwnerApi.remove(file.id);
      else await deleteFile.mutateAsync({ id: file.id });
      if (privateOwnerLinkActive) await reloadPrivateFiles();
      else await utils.admin.listFiles.invalidate();
      toast.success(t("deleteSucceeded"));
    } catch {
      toast.error(t("deleteFailed"));
    }
  };

  const copyOwnerFileLink = async (file: AdminFile) => {
    const link = getOwnerFileShareLink(window.location.origin, file.id, file.directDownloadUrl);
    try {
      await navigator.clipboard.writeText(link);
      toast.success(t("copied"));
    } catch {
      const fallback = document.createElement("textarea");
      fallback.value = link;
      fallback.style.position = "fixed";
      fallback.style.opacity = "0";
      document.body.appendChild(fallback);
      fallback.select();
      const copied = document.execCommand("copy");
      fallback.remove();
      if (copied) toast.success(t("copied"));
      else toast.error(t("copyFailed"));
    }
  };

  const saveSiteSettings = async (nextShowCopyLinksByDefault = showCopyLinksByDefault, announce = true): Promise<boolean> => {
    const input = { siteTitle: siteTitle.trim(), siteSubtitle: siteSubtitle.trim(), accentColor: accentColor.trim(), backgroundMode, cardDensity, pageMaxWidth, cardVisualHeight, cardGap, cardRadius, cardBorderOpacity, backgroundStrength, glowMode, glowColor, glowStrength, glowSpread, toolbarScale, publicBackgroundVideoUrl: publicBackgroundVideoUrl.trim(), publicBackgroundCss: publicBackgroundCss.trim(), publicBackgroundOpacity, publicBackgroundBlur, ownerBackgroundVideoUrl: ownerBackgroundVideoUrl.trim(), ownerBackgroundCss: ownerBackgroundCss.trim(), showCopyLinksByDefault: nextShowCopyLinksByDefault, activeB2Pool, b2Pool1WarningBytes: Math.round(Math.max(0, b2Pool1WarningGb) * 1024 ** 3), b2Pool2WarningBytes: Math.round(Math.max(0, b2Pool2WarningGb) * 1024 ** 3), b2Pool3WarningBytes: Math.round(Math.max(0, b2Pool3WarningGb) * 1024 ** 3) };
    if (input.accentColor && !/^#[0-9a-fA-F]{6}$/.test(input.accentColor)) {
      toast.error("ڕەنگەکە دەبێت وەک #b8f4fb بێت، یان بەتاڵی بهێڵەوە.");
      return false;
    }
    try {
      setSiteSettingsSaving(true);
      if (privateOwnerLinkActive) await privateOwnerApi.updateSiteSettings(input);
      else await updateOwnerSiteSettings.mutateAsync(input);
      if (announce) toast.success("ڕێکخستنەکانی وێبسایت پاشەکەوت کران.");
      return true;
    } catch (error) {
      toast.error(localizedError(error, "updateFailed"));
      return false;
    } finally {
      setSiteSettingsSaving(false);
    }
  };

  const setAutomaticCopyLinks = async (checked: boolean) => {
    const previous = showCopyLinksByDefault;
    const next = checked ? 1 : 0;
    setShowCopyLinksByDefault(next);
    const saved = await saveSiteSettings(next, false);
    if (!saved) {
      setShowCopyLinksByDefault(previous);
      return;
    }
    toast.success(checked ? (language === "en" ? "Copy link will appear on every file." : "دوگمەی کۆپی لەسەر هەموو فایلەکان دەردەکەوێت.") : (language === "en" ? "Automatic Copy link is off. Per-file choices remain." : "دوگمەی کۆپیی خۆکار ناچالاک کرا؛ هەڵبژاردەکانی هەر فایلێک دەمێنن."));
  };

  if ((!privateOwnerLinkActive && loading) || (user && !privateOwnerLinkActive && ownerQuery.isLoading)) {
    return <main className="auth-screen"><Loader2 className="h-7 w-7 animate-spin" /><p>{t("preparingManage")}</p></main>;
  }

  if (!user && !privateOwnerLinkActive) {
    return (
      <main className="auth-screen px-5 text-center">
        <div className="glass-panel max-w-lg p-8 sm:p-10">
          <ShieldAlert className="mx-auto mb-5 h-10 w-10 text-cyan-200" />
          <h1 className="text-2xl font-bold">{t("protectedArea")}</h1>
          <p className="mt-3 leading-8 text-white/65">{t("ownerOnly")}</p>
          <Button onClick={() => startLogin()} className="action-button mt-7 w-full">{t("ownerSignIn")}</Button>
          <Link href="/" className="mt-5 inline-flex items-center gap-2 text-sm text-white/70 hover:text-white"><ArrowRight className="h-4 w-4" />{t("backToFiles")}</Link>
        </div>
      </main>
    );
  }

  if (!isOwner) {
    return (
      <main className="auth-screen px-5 text-center">
        <div className="glass-panel max-w-lg p-8 sm:p-10">
          <ShieldAlert className="mx-auto mb-5 h-10 w-10 text-rose-200" />
          <h1 className="text-2xl font-bold">{t("accessDenied")}</h1>
          <p className="mt-3 leading-8 text-white/65">{t("ownerAccountOnly")}</p>
          <Button onClick={async () => { try { await logout(); } finally { startLogin(); } }} className="action-button mt-7 w-full">{t("logout")} · {t("ownerSignIn")}</Button>
          <Button variant="ghost" onClick={() => navigate("/")} className="mt-3 w-full text-white/75 hover:bg-white/10 hover:text-white">{t("backHome")}</Button>
        </div>
      </main>
    );
  }

  return (
    <main className="owner-shell relative isolate min-h-screen px-4 py-5 sm:px-8 sm:py-8" style={{ background: ownerBackgroundCss || undefined }}>
      {ownerBackgroundVideoUrl && <video className="video-background owner-background-video" autoPlay loop muted playsInline aria-hidden="true"><source src={ownerBackgroundVideoUrl} type="video/mp4" /></video>}
      <section className="relative z-10 mx-auto max-w-7xl">
        <header className="glass-panel flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <div>
            <p className="eyebrow">CHYAKO FILES / {t("manager")}</p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{t("storage")} — {t("manager")}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="language-toggle" onClick={toggleLanguage}>{t("language")}</button>
            <button type="button" className="sound-toggle" onClick={() => toggleTheme?.()} aria-label={theme === "dark" ? "ڕووناکی" : "تاریکی"}>{theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
            <Button type="button" variant="outline" className="border-cyan-200/30 text-cyan-50 hover:bg-cyan-100/10" onClick={() => document.getElementById("owner-design-studio")?.scrollIntoView({ behavior: "smooth", block: "start" })}><Palette className="h-4 w-4" />{language === "en" ? "Design" : "دیزاین"}</Button>
            <Button variant="ghost" className="text-white/80 hover:bg-white/10 hover:text-white" onClick={() => navigate("/")}><ArrowRight className="h-4 w-4" />{t("publicView")}</Button>
            <Button variant="ghost" className="text-white/80 hover:bg-white/10 hover:text-white" onClick={logout}><LogOut className="h-4 w-4" />{t("logout")}</Button>
          </div>
        </header>

        <nav className="owner-quick-nav glass-panel sticky top-2 z-20 mt-3" aria-label={language === "en" ? "Owner workspace sections" : "بەشەکانی بەشی تایبەت"}>
          <button type="button" className={activeOwnerTab === "publish" ? "is-active" : ""} onClick={() => setActiveOwnerTab("publish")}><UploadCloud className="h-3.5 w-3.5" />{language === "en" ? "Publish" : "بارکردن"}</button>
          <button type="button" className={activeOwnerTab === "files" ? "is-active" : ""} onClick={() => setActiveOwnerTab("files")}><FolderUp className="h-3.5 w-3.5" />{language === "en" ? "Files" : "فایلەکان"}</button>
          <button type="button" className={activeOwnerTab === "history" ? "is-active" : ""} onClick={() => setActiveOwnerTab("history")}><History className="h-3.5 w-3.5" />{language === "en" ? "B2 & history" : "B2 و مێژوو"}</button>
          <button type="button" className={activeOwnerTab === "website" ? "is-active" : ""} onClick={() => { setActiveOwnerTab("website"); setActiveEditorPanel("content"); }}><Palette className="h-3.5 w-3.5" />{language === "en" ? "Website" : "وێبسایت"}</button>
          <button type="button" className={activeOwnerTab === "background" ? "is-active" : ""} onClick={() => { setActiveOwnerTab("background"); setActiveEditorPanel("background"); }}><Film className="h-3.5 w-3.5" />{language === "en" ? "Background" : "باگراوند"}</button>
          <button type="button" className={activeOwnerTab === "editor" ? "is-active" : ""} onClick={() => { setActiveOwnerTab("editor"); setActiveEditorPanel("content"); setDesignPreviewOpen(true); }}><Pencil className="h-3.5 w-3.5" />{language === "en" ? "Direct edit" : "دەستکاری"}</button>
        </nav>

        <div className="owner-tab-stage mt-6" data-owner-tab={activeOwnerTab}>
        <div className="owner-tab-grid grid gap-6 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)]">
          <section id="owner-upload" className="owner-tab-panel owner-tab-publish owner-tab-card glass-panel scroll-mt-24 p-5 sm:p-7">
            <div className="flex items-start gap-3">
              <div className="icon-orb"><UploadCloud className="h-5 w-5" /></div>
              <div>
                <p className="eyebrow">{t("file")}</p>
                <h2 className="mt-1 text-xl font-bold">{t("uploadFile")}</h2>
              </div>
            </div>
            <form onSubmit={submitUpload} className="mt-7 space-y-5">
              <div className="space-y-2">
                <Label>{language === "en" ? "File source" : "سەرچاوەی فایل"}</Label>
                <div className="grid grid-cols-2 gap-2"><Button type="button" variant={publicationSource === "upload" ? "default" : "outline"} className={publicationSource === "upload" ? "action-button" : ""} onClick={() => setPublicationSource("upload")}>{language === "en" ? "Upload file" : "بارکردنی فایل"}</Button><Button type="button" variant={publicationSource === "google-drive" ? "default" : "outline"} className={publicationSource === "google-drive" ? "action-button" : ""} onClick={() => setPublicationSource("google-drive")}>Google Drive</Button></div>
                {publicationSource === "upload" ? <><Label htmlFor="file">{t("chooseFile")}</Label><Input ref={binaryInputRef} id="file" type="file" onChange={chooseBinary} className="sr-only" /><label htmlFor="file" role="button" tabIndex={0} onKeyDown={event => openPicker(event, binaryInputRef)} onDragEnter={event => { event.preventDefault(); setIsBinaryDragging(true); }} onDragOver={event => event.preventDefault()} onDragLeave={() => setIsBinaryDragging(false)} onDrop={handleBinaryDrop} className={`file-picker ${isBinaryDragging ? "drop-active" : ""}`}><FileUp className="h-4 w-4" />{binary ? t("fileSelected") : t("dragFile")}<span className="drop-hint">{t("clickHere")}</span></label><p className="text-xs text-white/55">{t("uploadLimit")}</p><p className="text-xs text-cyan-100/80">{language === "en" ? "Fast path: sent directly from this browser to your private Backblaze storage." : "ڕێڕەوی خێرا: فایلەکە ڕاستەوخۆ لەم وێبگەڕەوە بۆ پاشەکەوتی تایبەتی Backblaze دەچێت."}</p>{binary && <p className="text-xs text-white/55">{binary.name} — {formatBytes(binary.size, language)}</p>}</> : <><Input value={googleDriveUrl} onChange={event => { setGoogleDriveUrl(event.target.value); setGoogleDriveMetadata(null); }} onBlur={() => void resolveGoogleDriveMetadata()} placeholder="https://drive.google.com/file/d/..." inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} dir="ltr" className="field-input" />{googleDriveMetadataLoading ? <p className="text-xs text-cyan-100/80">{language === "en" ? "Finding file size automatically…" : "قەبارەی فایل بە خۆکار دەدۆزرێتەوە…"}</p> : googleDriveMetadata ? <p className="rounded-lg border border-emerald-200/20 bg-emerald-200/5 px-3 py-2 text-xs text-emerald-100">{language === "en" ? `Detected automatically: ${formatBytes(googleDriveMetadata.fileSize, language)}${googleDriveMetadata.name ? ` · ${googleDriveMetadata.name}` : ""}` : `بە خۆکار دۆزرایەوە: ${formatBytes(googleDriveMetadata.fileSize, language)}${googleDriveMetadata.name ? ` · ${googleDriveMetadata.name}` : ""}`}</p> : <p className="text-xs text-white/55">{language === "en" ? "Paste a public Drive link. The file name and size are detected automatically." : "لینکی گشتیی Drive دابنێ؛ ناو و قەبارەی فایل بە خۆکار دۆزرێتەوە."}</p>}</>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="file-name">{t("displayName")}</Label>
                <Input id="file-name" value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder={t("fileNamePlaceholder")} className="field-input" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="file-note">{t("note")}</Label>
                <textarea id="file-note" value={displayNote} onChange={event => setDisplayNote(event.target.value)} maxLength={2000} rows={3} placeholder={t("notePlaceholder")} className="field-input min-h-24 w-full resize-y rounded-xl px-3 py-2 text-sm" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="file-key-info"><KeyRound className="mr-1 inline h-3.5 w-3.5" />{language === "en" ? "Key information" : "زانیاری کلیل"} <span className="text-white/45">({t("optional")})</span></Label>
                <Input value={keyInfoLabel} onChange={event => setKeyInfoLabel(event.target.value)} maxLength={120} placeholder={language === "en" ? "Label beside the key, e.g. Password" : "دەقی لەتەنیشت کلیل، نموونە: وشەی نهێنی"} className="field-input" />
                <Input id="file-key-info" value={keyInfo} onChange={event => setKeyInfo(event.target.value)} maxLength={512} placeholder={language === "en" ? "Optional key, code, or access information" : "کلیل، کۆد، یان زانیاریی دەستگەیشتن (ئارەزوومەندانە)"} className="field-input" dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                <p className="text-xs text-white/55">{language === "en" ? "Visitors will see a one-tap Copy button only if you add this." : "تەنها ئەگەر ئەمە دابنێیت، دوگمەی یەک‌پەنجەی کۆپی بۆ سەردانکەران دەردەکەوێت."}</p>
              </div>
              <div className="space-y-2 rounded-xl border border-amber-200/20 bg-amber-200/5 p-3">
                <Label htmlFor="expiration-amount">{language === "en" ? "Hide from public after" : "شارکردنەوە لە خەڵک دوای"} <span className="text-white/45">({language === "en" ? "optional" : "ئارەزوومەندانە"})</span></Label>
                <div className="flex gap-2" dir="ltr"><Input id="expiration-amount" value={expirationAmount} onChange={event => setExpirationAmount(event.target.value)} inputMode="numeric" placeholder="e.g. 6" disabled={expirationUnit === "never"} className="field-input flex-1" /><select value={expirationUnit} onChange={event => setExpirationUnit(event.target.value as ExpirationUnit)} className="field-input h-10 w-32 px-2"><option value="never">{language === "en" ? "Never" : "هەرگیز"}</option><option value="seconds">{language === "en" ? "Seconds" : "چرکە"}</option><option value="minutes">{language === "en" ? "Minutes" : "خولەک"}</option><option value="hours">{language === "en" ? "Hours" : "کاژمێر"}</option><option value="days">{language === "en" ? "Days" : "ڕۆژ"}</option><option value="weeks">{language === "en" ? "Weeks" : "هەفتە"}</option><option value="months">{language === "en" ? "Months" : "مانگ"}</option></select></div>
                <Input value={expirationLabel} onChange={event => setExpirationLabel(event.target.value)} maxLength={240} placeholder={language === "en" ? "Text beside expiration, e.g. Limited release" : "دەقی لەتەنیشت بەسەرچوون، نموونە: بڵاوکردنەوەی سنووردار"} disabled={expirationUnit === "never"} className="field-input" />
                <p className="text-xs text-amber-100/75">{language === "en" ? "The timer starts after publishing is complete. Then the file is hidden from visitors but remains in your private Files tab." : "کاتژمێرەکە دوای تەواوبوونی بڵاوکردنەوە دەست پێدەکات؛ دواتر فایلەکە تەنها لە خەڵک دەشاردرێتەوە و لە tab ـی فایلەکانی تۆ دەمێنێت."}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="download-action-mode">{language === "en" ? "Visitor download buttons" : "دوگمەکانی داونلۆدی سەردانکەر"}</Label>
                <select id="download-action-mode" value={downloadActionMode} onChange={event => setDownloadActionMode(event.target.value as "ipa" | "direct" | "both" | "none")} className="field-input h-10 w-full px-3">
                  <option value="ipa">{language === "en" ? "IPA download only" : "تەنها داونلۆدی IPA"}</option>
                  <option value="direct">{language === "en" ? "Direct download only" : "تەنها داونلۆدی ڕاستەوخۆ"}</option>
                  <option value="both">{language === "en" ? "Show both buttons" : "هەردوو دوگمەکە پیشان بدە"}</option>
                  <option value="none">{language === "en" ? "Media view only (no download buttons)" : "تەنها بینینی میدیا (بێ دوگمەی داونلۆد)"}</option>
                </select>
                <p className="text-xs text-white/55">{language === "en" ? "Choose this for each item. Use Media view only for images or videos you want visitors to view without download buttons." : "بۆ هەر شتێک خۆت هەڵیبژێرە. بۆ وێنە یان ڤیدیۆی تەنها بینین، هەڵبژاردەی «تەنها بینینی میدیا» بەکاربهێنە."}</p>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-xl border border-cyan-200/20 bg-cyan-200/5 p-3">
                <div><Label htmlFor="file-copy-link">{language === "en" ? "Show a Copy link button for this file" : "دوگمەی کۆپیکردنی بەستەر بۆ ئەم فایلە پیشان بدە"}</Label><p className="mt-1 text-xs text-white/55">{language === "en" ? "You can turn this on only for the files you choose." : "تەنها بۆ ئەو فایلانەی خۆت هەڵیدەبژێریت چالاکی بکە."}</p></div>
                <Switch id="file-copy-link" checked={showCopyLink === 1} onCheckedChange={checked => setShowCopyLink(checked ? 1 : 0)} />
              </div>
              <div className="flex items-center justify-between gap-4 rounded-xl border border-emerald-200/20 bg-emerald-200/5 p-3">
                <div><Label htmlFor="automatic-copy-links">{language === "en" ? "Keep Copy link on every file" : "دوگمەی کۆپی لەگەڵ هەموو فایلەکان جێگیر بکە"}</Label><p className="mt-1 text-xs text-white/55">{language === "en" ? "This saves immediately and also applies to files already published." : "ئەمە دەستبەجێ پاشەکەوت دەکرێت و بۆ فایلە بڵاوکراوە کۆنەکانیش کار دەکات."}</p></div>
                <Switch id="automatic-copy-links" checked={showCopyLinksByDefault === 1} onCheckedChange={checked => void setAutomaticCopyLinks(checked)} disabled={siteSettingsSaving} />
              </div>
              {publicationSource === "upload" && <div className="space-y-2">
                <Label htmlFor="direct-download-url">{t("directLink")} <span className="text-white/45">({t("optional")})</span></Label>
                <Input id="direct-download-url" type="text" value={directDownloadUrl} onChange={event => setDirectDownloadUrl(event.target.value)} placeholder="https://example.com/app.ipa  •  itms-services://…" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} dir="ltr" className="field-input" />
                <p className="text-xs text-white/55">{t("directLinkHelp")}</p>
              </div>}
              <div className="space-y-2">
                <Label htmlFor="cover">{t("coverImage")} <span className="text-white/45">({t("optional")})</span></Label>
                <Input ref={coverInputRef} id="cover" type="file" accept="image/*" onChange={event => selectCover(getFirstDroppedFile(event.target.files))} className="sr-only" />
                <label htmlFor="cover" role="button" tabIndex={0} onKeyDown={event => openPicker(event, coverInputRef)} onDragEnter={event => { event.preventDefault(); setIsCoverDragging(true); }} onDragOver={event => event.preventDefault()} onDragLeave={() => setIsCoverDragging(false)} onDrop={handleCoverDrop} className={`file-picker ${isCoverDragging ? "drop-active" : ""}`}><FileImage className="h-4 w-4" />{cover ? t("coverSelected") : t("addCover")}<span className="drop-hint">{t("clickHere")}</span></label>
                {cover && <p className="text-xs text-white/55">{cover.name}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="preview-video">{t("previewVideo")} <span className="text-white/45">({t("optional")})</span></Label>
                <Input ref={previewVideoInputRef} id="preview-video" type="file" accept="video/*" onChange={event => selectPreviewVideo(getFirstDroppedFile(event.target.files))} className="sr-only" />
                <label htmlFor="preview-video" role="button" tabIndex={0} onKeyDown={event => openPicker(event, previewVideoInputRef)} onDragEnter={event => { event.preventDefault(); setIsPreviewVideoDragging(true); }} onDragOver={event => event.preventDefault()} onDragLeave={() => setIsPreviewVideoDragging(false)} onDrop={handlePreviewVideoDrop} className={`file-picker ${isPreviewVideoDragging ? "drop-active" : ""}`}><Film className="h-4 w-4" />{previewVideo ? t("previewSelected") : t("addPreview")}<span className="drop-hint">{t("clickHere")}</span></label>
                {previewVideo && <p className="text-xs text-white/55">{previewVideo.name} — {formatBytes(previewVideo.size, language)}</p>}
              </div>
              {(binary || (publicationSource === "google-drive" && googleDriveMetadata)) && <aside className="selected-file-summary"><div><strong>{publicationSource === "google-drive" ? (displayName || googleDriveMetadata?.name || "Google Drive") : binary?.name}</strong><span>{publicationSource === "google-drive" ? formatBytes(googleDriveMetadata?.fileSize ?? 0, language) : binary ? formatBytes(binary.size, language) : ""}</span></div><p>{publicationSource === "google-drive" ? "Google Drive" : binary?.type || t("fileTypeUnknown")}{cover ? ` · ${t("coverReady")}` : ""}{previewVideo ? ` · ${t("previewReady")}` : ""}</p></aside>}
              {isBusy && <div className="space-y-2"><Progress value={uploadMetrics?.percentage ?? uploadProgress} className="h-2 bg-white/10" /><div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-white/65"><p>{uploadTransfer ? `${t("uploadingProgress")}… ${uploadMetrics?.percentage ?? 0}%${uploadTransfer.attempt > 1 ? ` · ${t("retry")} ${uploadTransfer.attempt}/${DIRECT_UPLOAD_MAX_ATTEMPTS}` : ""}` : t("savingUpload")}</p>{uploadTransfer && <p>{formatBytes(uploadTransfer.completedBytes, language)} / {formatBytes(uploadTransfer.totalBytes, language)} · {t("speed")} {uploadMetrics?.bytesPerSecond ? `${formatBytes(uploadMetrics.bytesPerSecond, language)}/${language === "en" ? "s" : "چرکە"}` : "—"} · {t("elapsed")} {formatDuration(uploadMetrics?.elapsedSeconds ?? null, language)} · {t("remaining")} {formatDuration(uploadMetrics?.remainingSeconds ?? null, language)}</p>}</div>{uploading && <Button type="button" variant="outline" onClick={cancelActiveUpload} className="w-full border-rose-300/40 text-rose-100 hover:bg-rose-400/15"><X className="h-4 w-4" />{language === "en" ? "Cancel and remove upload" : "ڕاگرتن و لابردنی بارکردن"}</Button>}</div>}
              <Button type="submit" disabled={isBusy} className="action-button w-full">
                {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderUp className="h-4 w-4" />}
                {isBusy ? `${t("uploading")}…` : t("uploadFile")}
              </Button>
              {uploadSuccess && <div role="status" className="rounded-xl border border-emerald-300/35 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100"><div className="flex items-center gap-2 font-bold"><Check className="h-4 w-4" />{t("uploadPublished")}</div><p className="mt-1 text-xs text-emerald-100/80">{uploadSuccess}</p></div>}
            </form>
          </section>

          <section id="owner-files" className="owner-tab-panel owner-tab-files owner-tab-card glass-panel scroll-mt-24 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-5 sm:px-7">
              <div><p className="eyebrow">{t("storage")}</p><h2 className="mt-1 text-xl font-bold">{t("publishedFiles")}</h2></div>
              <span className="count-pill">{records.length} {t("file")}</span>
            </div>
            {privateOwnerLinkActive && storagePools.length > 0 && <div className="grid gap-2 border-t border-white/10 bg-white/[0.025] px-5 py-3 sm:grid-cols-3 sm:px-7">
              {storagePools.map(pool => <div key={pool.id} className="rounded-xl border border-white/10 bg-black/10 px-3 py-2 text-xs">
                <p className="font-semibold text-white/90">{language === "en" ? `Storage ${pool.id === "primary" ? "1" : pool.id === "secondary" ? "2" : "3"}` : `کۆگا ${pool.id === "primary" ? "١" : pool.id === "secondary" ? "٢" : "٣"}`}</p>
                <p className={pool.active ? "mt-1 text-emerald-200" : pool.configured ? "mt-1 text-amber-100" : "mt-1 text-white/45"}>{pool.active ? (language === "en" ? "Active" : "چالاکە") : pool.configured ? (language === "en" ? "Ready to verify" : "ئامادەی تاقیکردنەوە") : (language === "en" ? "Not connected" : "پەیوەست نەکراوە")}</p>
              </div>)}
            </div>}
            <div className="border-t border-white/10">
              {filesLoading ? (
                <div className="flex min-h-56 items-center justify-center text-white/60"><Loader2 className="ml-3 h-5 w-5 animate-spin" />{t("loadingFiles")}</div>
              ) : filesError ? (
                <div className="flex min-h-56 flex-col items-center justify-center px-5 text-center text-rose-100"><ShieldAlert className="mb-3 h-8 w-8" />{t("filesLoadFailed")}<Button variant="ghost" className="mt-3 text-white hover:bg-white/10 hover:text-white" onClick={() => { if (privateOwnerLinkActive) void reloadPrivateFiles(); else void filesQuery.refetch(); }}>{t("retry")}</Button></div>
              ) : records.length === 0 ? (
                <div className="flex min-h-56 flex-col items-center justify-center px-5 text-center text-white/55"><FileUp className="mb-3 h-8 w-8" />{t("noFiles")}</div>
              ) : (
                <div className="divide-y divide-white/10">
                  {records.map(file => (
                    <article key={file.id} className="p-4 sm:p-5">
                      <div className="flex gap-4">
                        {file.coverImageUrl ? <img src={file.coverImageUrl} alt={t("fileCoverAlt")} className="h-20 w-20 rounded-xl object-cover" /> : <div className="file-icon h-20 w-20 rounded-xl"><FileUp className="h-7 w-7" /></div>}
                        <div className="min-w-0 flex-1">
                          {editingId === file.id ? (
                            <div className="space-y-3">
                              <Input value={editingName} onChange={event => setEditingName(event.target.value)} className="field-input h-9" />
                              <textarea value={editingNote} onChange={event => setEditingNote(event.target.value)} maxLength={2000} rows={3} placeholder={t("notePlaceholderShort")} className="field-input min-h-20 w-full resize-y rounded-xl px-3 py-2 text-sm" />
                              <Input value={editingKeyInfoLabel} onChange={event => setEditingKeyInfoLabel(event.target.value)} maxLength={120} placeholder={language === "en" ? "Key label, e.g. Password" : "ناونیشانی کلیل، نموونە: وشەی نهێنی"} className="field-input h-9" />
                              <Input value={editingKeyInfo} onChange={event => setEditingKeyInfo(event.target.value)} maxLength={512} placeholder={language === "en" ? "Key information (optional)" : "زانیاری کلیل (ئارەزوومەندانە)"} className="field-input h-9" dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                              <Input value={editingExpirationLabel} onChange={event => setEditingExpirationLabel(event.target.value)} maxLength={240} placeholder={language === "en" ? "Expiration label, e.g. Limited release" : "ناونیشانی بەسەرچوون، نموونە: بڵاوکردنەوەی سنووردار"} className="field-input h-9" />
                              <select value={editingDownloadActionMode} onChange={event => setEditingDownloadActionMode(event.target.value as "ipa" | "direct" | "both" | "none")} className="field-input h-9 w-full px-3"><option value="ipa">{language === "en" ? "IPA download only" : "تەنها داونلۆدی IPA"}</option><option value="direct">{language === "en" ? "Direct download only" : "تەنها داونلۆدی ڕاستەوخۆ"}</option><option value="both">{language === "en" ? "Show both buttons" : "هەردوو دوگمەکە پیشان بدە"}</option><option value="none">{language === "en" ? "Media view only" : "تەنها بینینی میدیا"}</option></select>
                              <div className="flex items-center justify-between gap-3 rounded-lg border border-cyan-200/20 bg-cyan-200/5 px-3 py-2"><Label htmlFor={`edit-copy-link-${file.id}`} className="text-xs">{language === "en" ? "Show Copy link button" : "دوگمەی کۆپیکردنی بەستەر پیشان بدە"}</Label><Switch id={`edit-copy-link-${file.id}`} checked={editingShowCopyLink === 1} onCheckedChange={checked => setEditingShowCopyLink(checked ? 1 : 0)} /></div>
                              <div className="space-y-1"><Input type="url" value={editingDirectDownloadUrl} onChange={event => setEditingDirectDownloadUrl(event.target.value)} placeholder={language === "en" ? "Backup download link (Google Drive supported)" : "لینکی پاشبنەمای داونلۆد (Google Drive پشتگیری دەکرێت)"} inputMode="url" dir="ltr" className="field-input h-9" /><p className="text-xs text-amber-100/80">{language === "en" ? "Use a Google Drive link here as a backup if Backblaze temporarily reaches its download cap." : "لێرە لینکی Google Drive دابنێ وەک پاشبنەما، ئەگەر Backblaze بە کاتی سنووری داونلۆدی پڕکرد."}</p></div>
                              <Input ref={replacementBinaryInputRef} id={`replacement-file-${file.id}`} type="file" onChange={event => { const selected = event.target.files?.[0] ?? null; if (selected && selected.size > MAX_DIRECT_UPLOAD_BYTES) { toast.error(t("fileLimit")); return; } setReplacementBinary(selected); }} className="sr-only" />
                              <label htmlFor={`replacement-file-${file.id}`} className="file-picker compact"><UploadCloud className="h-4 w-4" />{replacementBinary ? `${language === "en" ? "New file:" : "فایلی نوێ:"} ${replacementBinary.name}` : (language === "en" ? "Replace original file" : "گۆڕینی فایلە سەرەکییەکە")}</label>
                              <Input id={`replacement-cover-${file.id}`} type="file" accept="image/*" onChange={event => setReplacementCover(event.target.files?.[0] ?? null)} className="sr-only" />
                              <label htmlFor={`replacement-cover-${file.id}`} className="file-picker compact"><FileImage className="h-4 w-4" />{replacementCover ? t("newCoverSelected") : t("replaceCover")}</label>
                              <Input id={`replacement-preview-video-${file.id}`} type="file" accept="video/*" onChange={event => { const selected = event.target.files?.[0] ?? null; if (selected && !isPreviewVideo(selected)) { toast.error(t("invalidPreview")); return; } setReplacementPreviewVideo(selected); }} className="sr-only" />
                              <label htmlFor={`replacement-preview-video-${file.id}`} className="file-picker compact"><Film className="h-4 w-4" />{replacementPreviewVideo ? t("newPreviewSelected") : t("replacePreview")}</label>
                              <div className="flex gap-2"><Button size="sm" className="action-button" onClick={() => saveEdit(file)} disabled={updateFile.isPending || prepareReplacementUpload.isPending || prepareCoverUpload.isPending || preparePreviewVideoUpload.isPending}><Check className="h-4 w-4" />{t("save")}</Button><Button size="sm" variant="ghost" className="text-white/75 hover:bg-white/10 hover:text-white" onClick={() => setEditingId(null)}>{t("cancel")}</Button></div>
                            </div>
                          ) : (
                            <>
                              <h3 className="truncate font-bold">{file.name}</h3>
                              {file.note && <p className="mt-2 line-clamp-2 text-sm text-white/70">{file.note}</p>}
                              {file.keyInfo && <p className="mt-2 flex items-center gap-1.5 text-xs text-cyan-100"><KeyRound className="h-3.5 w-3.5" />{language === "en" ? "Copyable key information is published" : "زانیاری کلیل بۆ کۆپی بڵاوکراوەتەوە"}</p>}
                              <p className="mt-1 flex items-center gap-1.5 text-sm text-white/55">{file.mimeType.startsWith("video/") ? <Film className="h-3.5 w-3.5" /> : <FileImage className="h-3.5 w-3.5" />}{formatBytes(file.fileSize, language)} · {formatDate(file.uploadedAt, language)} · {file.downloadCount.toLocaleString(language === "en" ? "en-US" : "ku")}</p>
                              {file.previewVideoUrl && <p className="mt-1 flex items-center gap-1.5 text-xs text-emerald-200/80"><Film className="h-3.5 w-3.5" />{t("previewAvailable")}</p>}
                              <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="ghost" className="text-cyan-100 hover:bg-cyan-200/10 hover:text-cyan-50" onClick={() => void copyOwnerFileLink(file)}><Copy className="h-4 w-4" />{t("copyLink")}</Button><Button size="sm" variant="ghost" className="text-white/75 hover:bg-white/10 hover:text-white" onClick={() => startEditing(file)}><Pencil className="h-4 w-4" />{t("edit")}</Button><Button size="sm" variant="ghost" className="text-rose-200 hover:bg-rose-400/10 hover:text-rose-100" onClick={() => removeFile(file)} disabled={deleteFile.isPending}><Trash2 className="h-4 w-4" />{t("delete")}</Button></div>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        <section className="owner-tab-panel owner-tab-history owner-tab-card glass-panel mt-6 overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-5 sm:px-7">
            <div><p className="eyebrow">B2</p><h2 className="mt-1 text-xl font-bold">{language === "en" ? "Storage check and upload history" : "پشکنینی کۆگا و مێژووی بارکردن"}</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-white/60">{language === "en" ? "Run a safe connection check before publishing. Your private keys are never shown here." : "پێش بڵاوکردنەوە پشکنینێکی پارێزراو بکە. کلیلی تایبەتی تۆ هەرگیز لێرە نیشان نادرێت."}</p></div>
            <Button type="button" className="action-button" onClick={() => void checkStorageHealth()} disabled={!privateOwnerLinkActive || isCheckingStorage}>{isCheckingStorage ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{language === "en" ? "Check B2 now" : "ئێستا B2 پشکنە"}</Button>
          </div>
          <div className="grid gap-3 border-t border-white/10 bg-white/[0.025] px-5 py-4 sm:grid-cols-3 sm:px-7">
            {(storagePools.length ? storagePools : [{ id: "primary" as const, configured: false, active: true }]).map(pool => <div key={pool.id} className="rounded-xl border border-white/10 bg-black/10 p-3 text-sm"><p className="font-bold text-white/90">{language === "en" ? `Storage ${pool.id === "primary" ? "1" : pool.id === "secondary" ? "2" : "3"}` : `کۆگا ${pool.id === "primary" ? "١" : pool.id === "secondary" ? "٢" : "٣"}`}</p><p className={pool.active ? "mt-1 text-emerald-200" : pool.configured ? "mt-1 text-amber-100" : "mt-1 text-white/45"}>{pool.active ? (language === "en" ? "Active pool" : "کۆگای چالاک") : pool.configured ? (language === "en" ? "Configured" : "ڕێکخراو") : (language === "en" ? "Not connected" : "پەیوەست نەکراوە")}</p></div>)}
          </div>
          <section className="border-t border-white/10 bg-slate-950/15 px-5 py-5 sm:px-7">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="eyebrow">{language === "en" ? "Live storage usage" : "بەکارهێنانی ڕاستەقینەی کۆگا"}</p><h3 className="mt-1 font-bold">{language === "en" ? "Bytes and files in every B2 pool" : "قەبارە و ژمارەی فایل لە هەموو کۆگاکان"}</h3><p className="mt-1 max-w-2xl text-xs leading-5 text-white/55">{language === "en" ? "This counts the bytes currently stored in each connected bucket. Backblaze B2 does not expose a fixed bucket-size limit, so the dashboard reports real use rather than an invented remaining-capacity number." : "ئەمە قەبارەی ڕاستەقینەی فایلە هەڵگیراوەکان لە هەر bucket ـێکدا دەژمێرێت. Backblaze B2 سنووری بایتی جێگیر بۆ bucket نیشان نادات؛ بۆیە لێرە بەکارهێنانی ڕاستەقینە دەبینیت، نەک ژمارەی ماوەی نادروست."}</p></div><Button type="button" variant="ghost" size="sm" className="text-white/75 hover:bg-white/10 hover:text-white" onClick={() => void reloadStorageUsage(true)} disabled={storageUsageLoading}>{storageUsageLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}{language === "en" ? "Refresh usage" : "نوێکردنەوەی بەکارهێنان"}</Button></div>
            {storageUsageLoading && storageUsage.length === 0 ? <div className="flex min-h-28 items-center justify-center text-sm text-white/60"><Loader2 className="mr-2 h-4 w-4 animate-spin" />{language === "en" ? "Reading storage usage…" : "بەکارهێنانی کۆگا دەخوێندرێتەوە…"}</div> : storageUsageError ? <p className="mt-4 text-sm text-rose-100">{language === "en" ? "Usage could not be read right now. Refresh to try again." : "ئێستا بەکارهێنانی کۆگا نەتوانرا بخوێندرێتەوە؛ تکایە نوێی بکەرەوە."}</p> : <div className="mt-4 grid gap-3 sm:grid-cols-3">{storageUsage.map(pool => <article key={pool.id} className="rounded-xl border border-white/10 bg-black/20 p-4"><div className="flex items-center justify-between gap-2"><strong className="text-sm text-white/95">{language === "en" ? `Storage ${pool.id === "primary" ? "1" : pool.id === "secondary" ? "2" : "3"}` : `کۆگا ${pool.id === "primary" ? "١" : pool.id === "secondary" ? "٢" : "٣"}`}</strong><span className={pool.status === "ready" ? "rounded-full bg-emerald-300/15 px-2 py-0.5 text-[11px] font-bold text-emerald-100" : "rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white/55"}>{pool.status === "ready" ? (language === "en" ? "Live" : "ڕاستەقینە") : pool.status === "not-connected" ? (language === "en" ? "Not connected" : "پەیوەست نەکراوە") : (language === "en" ? "Check needed" : "پشکنین پێویستە")}</span></div><p className="mt-2 truncate text-xs text-cyan-100/75" title={pool.bucketName ?? undefined}>{pool.bucketName || "—"}</p>{pool.status === "ready" ? <><p className="mt-4 text-2xl font-black tracking-tight text-cyan-50">{formatBytes(pool.usedBytes ?? 0, language)}</p><p className="mt-1 text-xs text-white/60">{language === "en" ? `${(pool.objectCount ?? 0).toLocaleString()} stored files` : `${(pool.objectCount ?? 0).toLocaleString("ku")} فایل هەڵگیراوە`}</p><p className="mt-3 text-[11px] text-white/40">{pool.checkedAt ? (language === "en" ? `Checked ${formatDate(new Date(pool.checkedAt), language)}` : `کاتی پشکنین: ${formatDate(new Date(pool.checkedAt), language)}`) : ""}</p></> : <p className="mt-4 text-sm leading-6 text-white/55">{pool.status === "not-connected" ? (language === "en" ? "Add this pool’s credentials to connect it." : "کلیلی ئەم کۆگایە دابنێ بۆ پەیوەستکردن.") : (language === "en" ? "The connection needs another check." : "پەیوەندییەکە پێویستی بە پشکنینێکی تر هەیە.")}</p>}</article>)}</div>}
            <div className="mt-4 space-y-2">{storageUsage.map(pool => { const limit = pool.id === "primary" ? b2Pool1WarningGb : pool.id === "secondary" ? b2Pool2WarningGb : b2Pool3WarningGb; return limit > 0 && pool.status === "ready" && (pool.usedBytes ?? 0) >= limit * 1024 ** 3 ? <p key={`warning-${pool.id}`} className="rounded-lg border border-amber-200/30 bg-amber-200/10 px-3 py-2 text-xs font-bold text-amber-50">{language === "en" ? `Storage ${pool.id === "primary" ? "1" : pool.id === "secondary" ? "2" : "3"} reached its ${limit} GB warning limit. New uploads will automatically use the next ready pool.` : `کۆگای ${pool.id === "primary" ? "١" : pool.id === "secondary" ? "٢" : "٣"} گەیشتە سنووری ئاگادارکردنەوەی ${limit} GB. بارکردنی نوێ خۆکارانە دەچێت بۆ کۆگای ئامادەی دواتر.`}</p> : null; })}</div>
          </section>
          <section className="border-t border-white/10 bg-black/10 px-5 py-5 sm:px-7">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="eyebrow">{language === "en" ? "Upload routing" : "ڕێڕەوی بارکردن"}</p><h3 className="mt-1 font-bold">{language === "en" ? "Choose a main pool and safe warning limits" : "کۆگای سەرەکی و سنووری پارێزراو هەڵبژێرە"}</h3><p className="mt-1 max-w-2xl text-xs leading-5 text-white/55">{language === "en" ? "Uploads start in your chosen pool. If it reaches its warning limit or B2 temporarily rejects an upload, the next ready pool is used automatically." : "بارکردن لە کۆگای هەڵبژێردراوت دەست پێدەکات. ئەگەر گەیشتە سنوورەکەی یان B2 بەکاتی بارکردن ڕەتیکردەوە، کۆگای ئامادەی دواتر خۆکارانە بەکاردێت."}</p></div><Button type="button" className="action-button" size="sm" onClick={() => void saveSiteSettings()} disabled={siteSettingsSaving}>{siteSettingsSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}{language === "en" ? "Save storage controls" : "پاشەکەوتی کۆنتڕۆڵی کۆگا"}</Button></div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="space-y-2"><span className="text-sm font-bold">{language === "en" ? "Main upload pool" : "کۆگای سەرەکیی بارکردن"}</span><select value={activeB2Pool} onChange={event => setActiveB2Pool(event.target.value as "primary" | "secondary" | "tertiary")} className="field-input h-10 w-full px-3"><option value="primary">{language === "en" ? "Storage 1" : "کۆگا ١"}</option><option value="secondary">{language === "en" ? "Storage 2" : "کۆگا ٢"}</option><option value="tertiary">{language === "en" ? "Storage 3" : "کۆگا ٣"}</option></select></label><div className="rounded-xl border border-emerald-200/20 bg-emerald-200/5 p-3 text-sm text-emerald-100"><strong>{language === "en" ? "Automatic fallback: on" : "گۆڕینی خۆکار: چالاکە"}</strong><p className="mt-1 text-xs leading-5 text-emerald-100/75">{language === "en" ? "The order follows the main pool, then the two remaining ready pools." : "ڕیزەکە لە کۆگای سەرەکییەوە دەست پێدەکات، پاشان دوو کۆگای ئامادەی تر."}</p></div><label className="space-y-2"><span className="text-sm font-bold">{language === "en" ? "Storage 1 warning (GB, 0 = off)" : "ئاگادارکردنەوەی کۆگا ١ (GB، ٠ = ناچالاک)"}</span><Input type="number" min="0" step="0.1" value={b2Pool1WarningGb} onChange={event => setB2Pool1WarningGb(Number(event.target.value) || 0)} className="field-input h-10" /></label><label className="space-y-2"><span className="text-sm font-bold">{language === "en" ? "Storage 2 warning (GB, 0 = off)" : "ئاگادارکردنەوەی کۆگا ٢ (GB، ٠ = ناچالاک)"}</span><Input type="number" min="0" step="0.1" value={b2Pool2WarningGb} onChange={event => setB2Pool2WarningGb(Number(event.target.value) || 0)} className="field-input h-10" /></label><label className="space-y-2"><span className="text-sm font-bold">{language === "en" ? "Storage 3 warning (GB, 0 = off)" : "ئاگادارکردنەوەی کۆگا ٣ (GB، ٠ = ناچالاک)"}</span><Input type="number" min="0" step="0.1" value={b2Pool3WarningGb} onChange={event => setB2Pool3WarningGb(Number(event.target.value) || 0)} className="field-input h-10" /></label></div>
          </section>
          <section className="border-t border-white/10 bg-slate-950/20 px-5 py-5 sm:px-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="eyebrow">{language === "en" ? "B2 file manager" : "بەڕێوەبەری فایلەکانی B2"}</p><h3 className="mt-1 font-bold">{language === "en" ? "Permanently delete stored files" : "سڕینەوەی تەواوی فایلە هەڵگیراوەکان"}</h3><p className="mt-1 max-w-2xl text-xs leading-5 text-rose-100/70">{language === "en" ? "Use filters and pages to keep the list short. Deleting a linked file also permanently removes its published card and every related B2 asset." : "بە فلتەر و پەڕەکان لیستەکە کورت بهێڵەوە. سڕینەوەی فایلی پەیوەست، کارتی بڵاوکراوە و هەموو asset ـەکانی B2 ـیش بە تەواوی دەسڕێتەوە."}</p></div>
              <div className="flex gap-2"><select value={storageObjectPool} onChange={event => setStorageObjectPool(event.target.value as "primary" | "secondary" | "tertiary")} className="field-input h-9 px-2 text-xs"><option value="primary">{language === "en" ? "Storage 1" : "کۆگا ١"}</option><option value="secondary">{language === "en" ? "Storage 2" : "کۆگا ٢"}</option><option value="tertiary">{language === "en" ? "Storage 3" : "کۆگا ٣"}</option></select><Button type="button" variant="ghost" size="sm" className="text-white/75 hover:bg-white/10 hover:text-white" onClick={() => void reloadStorageObjects()} disabled={storageObjectsLoading}>{storageObjectsLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}{language === "en" ? "Refresh" : "نوێکردنەوە"}</Button></div>
            </div>
            {storageObjectsLoading ? <div className="flex min-h-24 items-center justify-center text-sm text-white/60"><Loader2 className="mr-2 h-4 w-4 animate-spin" />{language === "en" ? "Loading B2 files…" : "فایلەکانی B2 باردەکرێن…"}</div> : storageObjectsError ? <p className="mt-4 text-sm text-rose-100">{language === "en" ? "B2 files could not be loaded." : "فایلەکانی B2 بارنەکران."}</p> : storageObjects.length === 0 ? <p className="mt-4 text-sm text-white/55">{language === "en" ? "This storage pool has no files." : "ئەم کۆگایە هیچ فایلی تێدا نییە."}</p> : <>
              <div className="mt-4 flex gap-2 overflow-x-auto pb-1 text-xs">{(["all", "files", "covers", "previews", "published", "orphaned"] as const).map(filter => <button key={filter} type="button" onClick={() => setStorageObjectFilter(filter)} className={`whitespace-nowrap rounded-lg px-3 py-2 font-bold transition-colors ${storageObjectFilter === filter ? "bg-cyan-100 text-slate-950" : "border border-white/10 bg-black/10 text-white/70 hover:bg-white/10 hover:text-white"}`}>{filter === "all" ? (language === "en" ? "All" : "هەموو") : filter === "files" ? (language === "en" ? "Main files" : "فایلە سەرەکییەکان") : filter === "covers" ? (language === "en" ? "Covers" : "وێنەی سەرپۆش") : filter === "previews" ? (language === "en" ? "Videos" : "ڤیدیۆ") : filter === "published" ? (language === "en" ? "Published" : "بڵاوکراوە") : (language === "en" ? "Unlinked" : "نەپەیوەست")}</button>)}</div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/15 p-3"><label className="flex items-center gap-2 text-xs font-bold text-white/85"><input type="checkbox" checked={allFilteredStorageObjectsSelected} onChange={() => setSelectedStorageObjectKeys(allFilteredStorageObjectsSelected ? [] : filteredStorageObjects.map(object => object.key))} className="h-4 w-4 accent-cyan-200" />{language === "en" ? `Select all filtered (${filteredStorageObjects.length})` : `هەمووی فلتەرکراو هەڵبژێرە (${filteredStorageObjects.length})`}</label><div className="flex items-center gap-2"><span className="text-xs text-white/55">{selectedStorageObjectKeys.length ? (language === "en" ? `${selectedStorageObjectKeys.length} selected` : `${selectedStorageObjectKeys.length} هەڵبژێردراوە`) : ""}</span><Button type="button" size="sm" className="bg-rose-400/90 text-rose-950 hover:bg-rose-300" onClick={() => void deleteSelectedStorageObjects()} disabled={selectedStorageObjectKeys.length === 0 || isDeletingSelectedStorageObjects}>{isDeletingSelectedStorageObjects ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}{language === "en" ? "Delete selected" : "هەڵبژێردراوەکان بسڕەوە"}</Button></div></div>
              {filteredStorageObjects.length === 0 ? <p className="mt-4 text-sm text-white/55">{language === "en" ? "No files match this section." : "هیچ فایلێک بە ئەم بەشە ناگونجێت."}</p> : <><div className="mt-4 divide-y divide-white/10 rounded-xl border border-white/10 bg-black/10">{visibleStorageObjects.map(object => <article key={object.key} className={`flex items-center gap-3 p-3 ${selectedStorageObjectKeys.includes(object.key) ? "bg-cyan-200/10" : ""}`}><input type="checkbox" checked={selectedStorageObjectKeys.includes(object.key)} onChange={event => setSelectedStorageObjectKeys(current => event.target.checked ? Array.from(new Set([...current, object.key])) : current.filter(key => key !== object.key))} aria-label={language === "en" ? `Select ${object.name}` : `${object.name} هەڵبژێرە`} className="h-4 w-4 flex-none accent-cyan-200" /><div className="min-w-0 flex-1"><strong className="block truncate text-sm">{object.name}</strong><p className="mt-1 text-xs text-white/55">{formatBytes(object.size, language)}{object.linkedFile ? ` · ${language === "en" ? `Published card: ${object.linkedFile.name}` : `کارتی بڵاوکراوە: ${object.linkedFile.name}`}` : ` · ${language === "en" ? "Unlinked B2 file" : "فایلی B2 ـی نەپەیوەست"}`}</p></div><Button type="button" variant="ghost" size="sm" className="text-rose-200 hover:bg-rose-400/10 hover:text-rose-100" onClick={() => void deleteStorageObject(object)} disabled={deletingStorageObjectKey === object.key}>{deletingStorageObjectKey === object.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}{language === "en" ? "Delete" : "سڕینەوە"}</Button></article>)}</div>
              <div className="mt-3 flex items-center justify-between gap-3 text-xs"><span className="text-white/55">{language === "en" ? `Page ${activeStorageObjectPage} of ${storageObjectPageCount}` : `پەڕەی ${activeStorageObjectPage} لە ${storageObjectPageCount}`}</span><div className="flex gap-2"><Button type="button" variant="ghost" size="sm" className="text-white/75 hover:bg-white/10 hover:text-white" onClick={() => setStorageObjectPage(page => Math.max(1, page - 1))} disabled={activeStorageObjectPage <= 1}>{language === "en" ? "Previous" : "پێشوو"}</Button><Button type="button" variant="ghost" size="sm" className="text-white/75 hover:bg-white/10 hover:text-white" onClick={() => setStorageObjectPage(page => Math.min(storageObjectPageCount, page + 1))} disabled={activeStorageObjectPage >= storageObjectPageCount}>{language === "en" ? "Next" : "دواتر"}</Button></div></div></>}
            </>}
          </section>
          {storageHealth && <div className="mx-5 mt-4 rounded-xl border border-emerald-300/30 bg-emerald-400/10 p-4 text-sm text-emerald-50 sm:mx-7"><div className="flex items-center gap-2 font-bold"><Check className="h-4 w-4" />{language === "en" ? "B2 is ready" : "B2 ئامادەیە"}</div><p className="mt-1 text-xs text-emerald-100/80">{language === "en" ? `Pool 1 has confirmed read and write access. Checked: ${formatDate(new Date(storageHealth.checkedAt), language)}` : `کۆگای ١ مافی خوێندنەوە و بارکردنی پشتڕاستکراوەی هەیە. کاتی پشکنین: ${formatDate(new Date(storageHealth.checkedAt), language)}`}</p></div>}
          <div className="mt-5 border-t border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-7"><div><p className="eyebrow">{language === "en" ? "Activity" : "چالاکی"}</p><h3 className="mt-1 font-bold">{language === "en" ? "Recent publications and errors" : "دوا بڵاوکردنەوە و هەڵەکان"}</h3></div><div className="flex flex-wrap items-center gap-2"><div className="flex rounded-lg border border-white/10 bg-black/10 p-1 text-xs"><button type="button" className={`rounded-md px-2.5 py-1.5 font-bold transition-colors ${uploadHistoryFilter === "all" ? "bg-cyan-100 text-slate-950" : "text-white/65 hover:bg-white/10 hover:text-white"}`} onClick={() => setUploadHistoryFilter("all")}>{language === "en" ? "All" : "هەموو"}</button><button type="button" className={`rounded-md px-2.5 py-1.5 font-bold transition-colors ${uploadHistoryFilter === "failures" ? "bg-rose-200 text-rose-950" : "text-white/65 hover:bg-white/10 hover:text-white"}`} onClick={() => setUploadHistoryFilter("failures")}>{language === "en" ? "Errors only" : "تەنها هەڵەکان"}</button></div><Button type="button" variant="ghost" size="sm" className="text-white/75 hover:bg-white/10 hover:text-white" onClick={() => void reloadUploadHistory()}><RefreshCw className="h-3.5 w-3.5" />{language === "en" ? "Refresh" : "نوێکردنەوە"}</Button></div></div>
            {uploadHistoryLoading ? <div className="flex min-h-28 items-center justify-center text-sm text-white/60"><Loader2 className="mr-2 h-4 w-4 animate-spin" />{language === "en" ? "Loading history…" : "مێژوو باردەکرێت…"}</div> : uploadHistoryError ? <div className="px-5 pb-5 text-sm text-rose-100 sm:px-7">{language === "en" ? "History could not be loaded." : "مێژوو بارنەکرا."}</div> : visibleUploadHistory.length === 0 ? <div className="px-5 pb-5 text-sm text-white/55 sm:px-7">{uploadHistoryFilter === "failures" ? (language === "en" ? "No upload or B2 errors are recorded." : "هیچ هەڵەیەکی بارکردن یان B2 تۆمار نەکراوە.") : (language === "en" ? "No upload activity is recorded yet." : "هێشتا هیچ چالاکییەکی بارکردن تۆمار نەکراوە.")}</div> : <div className="divide-y divide-white/10">{visibleUploadHistory.map(event => <article key={event.id} className="flex gap-3 px-5 py-4 sm:px-7"><div className={`mt-1 h-2.5 w-2.5 flex-none rounded-full ${event.status === "success" ? "bg-emerald-300" : event.status === "failure" ? "bg-rose-300" : "bg-cyan-200"}`} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="truncate text-sm">{event.fileName || (event.eventType === "b2_check" ? "B2" : language === "en" ? "Upload" : "بارکردن")}</strong><time className="text-xs text-white/50">{formatDate(new Date(event.createdAt), language)}</time></div><p className="mt-1 text-xs leading-5 text-white/65">{event.detail || "—"}</p>{event.fileSize ? <p className="mt-1 text-xs text-cyan-100/75">{formatBytes(event.fileSize, language)}</p> : null}</div></article>)}</div>}
          </div>
        </section>

        <section id="owner-design-studio" className="owner-tab-panel owner-tab-website owner-tab-background owner-tab-editor owner-tab-card glass-panel mt-6 scroll-mt-4 p-5 sm:p-7">
          <div className="flex items-start gap-3">
            <div className="icon-orb"><Palette className="h-5 w-5" /></div>
            <div><p className="eyebrow">{language === "en" ? "Owner controls" : "دەسەڵاتی خاوەن"}</p><h2 className="mt-1 text-xl font-bold">{language === "en" ? "Website appearance and content" : "ڕێکخستنی ڕووکار و ناوەڕۆکی وێبسایت"}</h2></div>
          </div>
          <div className={`mt-6 grid gap-4 md:grid-cols-2 editor-fields editor-panel-${activeEditorPanel}`}>
            <div className="space-y-2 owner-tab-website-only editor-content-control"><Label htmlFor="site-title">{language === "en" ? "Website title" : "ناونیشانی وێبسایت"}</Label><Input id="site-title" value={siteTitle} onChange={event => setSiteTitle(event.target.value)} maxLength={120} className="field-input" /></div>
            <div className="space-y-2 owner-tab-website-only editor-content-control"><Label htmlFor="site-accent">{language === "en" ? "Accent color" : "ڕەنگی سەرەکی"} <span className="text-white/45">({t("optional")})</span></Label><div className="flex gap-2"><input id="site-accent" type="color" value={/^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : "#b8f4fb"} onChange={event => setAccentColor(event.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-white/20 bg-transparent p-1" /><Input value={accentColor} onChange={event => setAccentColor(event.target.value)} maxLength={7} placeholder="#b8f4fb" className="field-input" dir="ltr" /></div></div>
            <div className="space-y-2 md:col-span-2 owner-tab-website-only editor-content-control"><Label htmlFor="site-subtitle">{language === "en" ? "Heading subtitle" : "دەقی ژێرناونیشان"}</Label><textarea id="site-subtitle" value={siteSubtitle} onChange={event => setSiteSubtitle(event.target.value)} maxLength={280} rows={3} className="field-input min-h-24 w-full resize-y rounded-xl px-3 py-2 text-sm" /></div>
            <div className="space-y-2 owner-tab-background-only"><Label htmlFor="site-background">{language === "en" ? "Public background" : "باگراوندی گشتی"}</Label><select id="site-background" value={backgroundMode} onChange={event => setBackgroundMode(event.target.value as "video" | "dim" | "plain")} className="field-input h-10 w-full px-3"><option value="video">{language === "en" ? "Cinematic video" : "ڤیدیۆی سینەمایی"}</option><option value="dim">{language === "en" ? "Dim video" : "ڤیدیۆی ئارام"}</option><option value="plain">{language === "en" ? "Clean dark" : "تاریکیی سادە"}</option></select></div>
            <div className="space-y-2 owner-tab-website-only editor-layout-control"><Label htmlFor="site-density">{language === "en" ? "File card size" : "قەبارەی کارتی فایل"}</Label><select id="site-density" value={cardDensity} onChange={event => setCardDensity(event.target.value as "compact" | "comfortable")} className="field-input h-10 w-full px-3"><option value="compact">{language === "en" ? "Compact" : "کورت و ڕێک"}</option><option value="comfortable">{language === "en" ? "Comfortable" : "فراوانتر"}</option></select></div>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-cyan-200/20 bg-cyan-200/5 p-3 owner-tab-website-only editor-content-control"><div><Label htmlFor="site-copy-links">{language === "en" ? "Show Copy link on every file" : "دوگمەی کۆپیکردنی بەستەر لەسەر هەموو فایلەکان پیشان بدە"}</Label><p className="mt-1 text-xs text-white/55">{language === "en" ? "This saves immediately and adds the button to all visitor cards." : "ئەمە دەستبەجێ پاشەکەوت دەکرێت و دوگمەکە لە کارتی هەموو فایلەکان دەردەکەوێت."}</p></div><Switch id="site-copy-links" checked={showCopyLinksByDefault === 1} onCheckedChange={checked => void setAutomaticCopyLinks(checked)} disabled={siteSettingsSaving} /></div>
            <div id="owner-background-settings" className="space-y-2 scroll-mt-24 owner-tab-background-only"><Label htmlFor="public-background-video">{language === "en" ? "Public background video URL" : "لینکی ڤیدیۆی باگراوندی گشتی"}</Label><Input id="public-background-video" value={publicBackgroundVideoUrl} onChange={event => setPublicBackgroundVideoUrl(event.target.value)} placeholder="https://example.com/background.mp4" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} dir="ltr" className="field-input" /></div>
            <div className="space-y-2 owner-tab-background-only"><Label htmlFor="owner-background-video">{language === "en" ? "Private workspace video URL" : "لینکی ڤیدیۆی بەشی تایبەت"}</Label><Input id="owner-background-video" value={ownerBackgroundVideoUrl} onChange={event => setOwnerBackgroundVideoUrl(event.target.value)} placeholder="https://example.com/private-background.mp4" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} dir="ltr" className="field-input" /></div>
            <div className="space-y-2 md:col-span-2 owner-tab-background-only"><Label htmlFor="public-background-css">{language === "en" ? "Public background CSS value" : "نرخی CSS ـی باگراوندی گشتی"}</Label><Input id="public-background-css" value={publicBackgroundCss} onChange={event => setPublicBackgroundCss(event.target.value)} maxLength={2048} placeholder="linear-gradient(135deg, #071018, #0e3140)" autoCapitalize="none" autoCorrect="off" spellCheck={false} dir="ltr" className="field-input" /><p className="text-xs text-white/55">{language === "en" ? "Paste one background value only; do not add braces or semicolons." : "تەنها یەک نرخی background دابنێ؛ { یان ; مەنووسە."}</p></div>
            <div className="space-y-2 md:col-span-2 owner-tab-background-only"><Label htmlFor="owner-background-css">{language === "en" ? "Private workspace CSS value" : "نرخی CSS ـی باگراوندی بەشی تایبەت"}</Label><Input id="owner-background-css" value={ownerBackgroundCss} onChange={event => setOwnerBackgroundCss(event.target.value)} maxLength={2048} placeholder="radial-gradient(circle at top, #13354a, #071018)" autoCapitalize="none" autoCorrect="off" spellCheck={false} dir="ltr" className="field-input" /></div>
            <div className={`visual-editor-grid md:col-span-2 editor-always-visible editor-panel-${activeEditorPanel}`}>
              <div className="visual-editor-heading"><p className="eyebrow">{language === "en" ? "Advanced live editor" : "دەستکاری پێشکەوتوو بە پێشبینینی زنده"}</p><p>{language === "en" ? "Choose a section, edit safely, preview instantly, then save only when you are ready." : "بەشێک هەڵبژێرە، بە ئاسانی دەستکاری بکە، بە زنده پێشبینین ببینە و تەنها کاتێک ئامادەیت پاشەکەوتی بکە."}</p><div className="editor-panel-tabs" role="tablist" aria-label={language === "en" ? "Live editor sections" : "بەشەکانی دەستکاری زنده"}><button type="button" className={activeEditorPanel === "content" ? "is-active" : ""} onClick={() => setActiveEditorPanel("content")}>{language === "en" ? "Text & color" : "دەق و ڕەنگ"}</button><button type="button" className={activeEditorPanel === "layout" ? "is-active" : ""} onClick={() => setActiveEditorPanel("layout")}>{language === "en" ? "Cards & layout" : "کارت و ڕێکخستن"}</button><button type="button" className={activeEditorPanel === "effects" ? "is-active" : ""} onClick={() => setActiveEditorPanel("effects")}>{language === "en" ? "Glow & effects" : "درەوشانەوە و کاریگەری"}</button><button type="button" className={activeEditorPanel === "background" ? "is-active" : ""} onClick={() => setActiveEditorPanel("background")}>{language === "en" ? "Background" : "باگراوند"}</button></div></div>
              <div className="visual-preview-actions"><Button type="button" variant="outline" onClick={() => setDesignPreviewOpen(current => !current)}>{designPreviewOpen ? <X className="h-4 w-4" /> : <Play className="h-4 w-4" />}{designPreviewOpen ? (language === "en" ? "Close preview" : "داخستنی پێشبینین") : (language === "en" ? "Preview before saving" : "پێشبینین پێش پاشەکەوتکردن")}</Button><p>{language === "en" ? "This preview uses your unsaved slider values only." : "ئەم پێشبینینە تەنها نرخە پاشەنەخراوەکانی slider ـەکانت بەکاردەهێنێت."}</p></div>
              {designPreviewOpen && <div className="owner-design-preview" style={{ "--preview-card-height": `${Math.min(260, cardVisualHeight)}px`, "--preview-radius": `${cardRadius}px`, "--preview-border": `${cardBorderOpacity / 100}`, "--preview-gap": `${cardGap}px`, "--preview-bg-opacity": `${publicBackgroundOpacity / 100}`, "--preview-bg-blur": `${publicBackgroundBlur}px`, "--preview-glow": glowColor, "--preview-glow-strength": `${glowStrength / 100}`, "--preview-spread": `${glowSpread}px`, "--preview-toolbar-scale": `${toolbarScale / 100}` } as CSSProperties}><div className={`owner-preview-surface owner-preview-${backgroundMode}`}>{publicBackgroundCss ? <div className="owner-preview-background" style={{ background: publicBackgroundCss }} /> : publicBackgroundVideoUrl ? <video className="owner-preview-background" src={publicBackgroundVideoUrl} autoPlay loop muted playsInline /> : <div className="owner-preview-background owner-preview-default-media" />}<button type="button" className={`owner-preview-readability owner-preview-select-target ${activeEditorPanel === "background" ? "is-selected" : ""}`} onClick={() => setActiveEditorPanel("background")} aria-label={language === "en" ? "Edit background" : "دەستکاری باگراوند"} /><div className="owner-preview-content"><p className="owner-preview-hint">{language === "en" ? "Tap a preview part to edit it" : "پەنجە لە هەر بەشێک بدە بۆ دەستکاری"}</p><button type="button" className={`owner-preview-toolbar owner-preview-select-target ${activeEditorPanel === "layout" ? "is-selected" : ""}`} onClick={() => setActiveEditorPanel("layout")}><span>{language === "en" ? "Search files" : "گەڕان بە ناوی فایل"}</span><b>{language === "en" ? "All" : "هەموو"}</b></button><article className={`owner-preview-card owner-preview-${glowMode} owner-preview-select-target ${activeEditorPanel === "effects" ? "is-selected" : ""}`} onClick={() => setActiveEditorPanel("effects")}><div className="owner-preview-image" /><button type="button" className="owner-preview-copy" onClick={event => { event.stopPropagation(); setActiveEditorPanel("content"); }}><b>{language === "en" ? "Preview file card" : "پێشبینینی کارتی فایل"}</b><span>{language === "en" ? "Your unsaved dimensions, background, and effects" : "قەبارە، باگراوند و کاریگەریی پاشەنەخراوەکانت"}</span><i>{language === "en" ? "Download" : "دابەزاندن"}</i></button></article></div></div></div>}
              <div className="direct-text-editor-control editor-content-control"><p className="eyebrow">{language === "en" ? "Text and color" : "دەق و ڕەنگ"}</p><div className="mt-3 grid gap-3 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="direct-editor-title">{language === "en" ? "Website title" : "ناونیشانی وێبسایت"}</Label><Input id="direct-editor-title" value={siteTitle} onChange={event => setSiteTitle(event.target.value)} maxLength={120} className="field-input" /></div><div className="space-y-2"><Label htmlFor="direct-editor-accent">{language === "en" ? "Accent color" : "ڕەنگی سەرەکی"}</Label><div className="flex gap-2"><input id="direct-editor-accent" type="color" value={/^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : "#b8f4fb"} onChange={event => setAccentColor(event.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-white/20 bg-transparent p-1" /><Input value={accentColor} onChange={event => setAccentColor(event.target.value)} maxLength={7} placeholder="#b8f4fb" className="field-input" dir="ltr" /></div></div><div className="space-y-2 sm:col-span-2"><Label htmlFor="direct-editor-subtitle">{language === "en" ? "Heading subtitle" : "دەقی ژێرناونیشان"}</Label><textarea id="direct-editor-subtitle" value={siteSubtitle} onChange={event => setSiteSubtitle(event.target.value)} maxLength={280} rows={3} className="field-input min-h-24 w-full resize-y rounded-xl px-3 py-2 text-sm" /></div></div></div>
              <label className="visual-slider editor-layout-control"><span>{language === "en" ? "Page width" : "پانی پەڕە"}<b>{pageMaxWidth}px</b></span><input type="range" min="360" max="2600" step="20" value={pageMaxWidth} onChange={event => setPageMaxWidth(Number(event.target.value))} /></label>
              <label className="visual-slider editor-layout-control"><span>{language === "en" ? "Card media height" : "بەرزی وێنەی کارت"}<b>{cardVisualHeight}px</b></span><input type="range" min="60" max="900" step="10" value={cardVisualHeight} onChange={event => setCardVisualHeight(Number(event.target.value))} /></label>
              <label className="visual-slider editor-layout-control"><span>{language === "en" ? "Card spacing" : "بۆشایی نێوان کارت"}<b>{cardGap}px</b></span><input type="range" min="0" max="80" value={cardGap} onChange={event => setCardGap(Number(event.target.value))} /></label>
              <label className="visual-slider editor-layout-control"><span>{language === "en" ? "Corner roundness" : "گۆشەی چوارچێوە"}<b>{cardRadius}px</b></span><input type="range" min="0" max="80" value={cardRadius} onChange={event => setCardRadius(Number(event.target.value))} /></label>
              <label className="visual-slider editor-layout-control"><span>{language === "en" ? "Card border visibility" : "دەرکەوتنی چوارچێوە"}<b>{cardBorderOpacity}%</b></span><input type="range" min="0" max="100" value={cardBorderOpacity} onChange={event => setCardBorderOpacity(Number(event.target.value))} /></label>
              <label className="visual-slider owner-tab-background-only editor-background-control"><span>{language === "en" ? "Background opacity" : "ڕوونی باگراوند"}<b>{publicBackgroundOpacity}%</b></span><input type="range" min="0" max="100" value={publicBackgroundOpacity} onChange={event => setPublicBackgroundOpacity(Number(event.target.value))} /></label>
              <label className="visual-slider owner-tab-background-only editor-background-control"><span>{language === "en" ? "Background blur" : "بلۆری باگراوند"}<b>{publicBackgroundBlur}px</b></span><input type="range" min="0" max="24" value={publicBackgroundBlur} onChange={event => setPublicBackgroundBlur(Number(event.target.value))} /></label>
              <div className="background-reset-control owner-tab-background-only editor-background-control"><div><b>{language === "en" ? "Background readability" : "ڕوونی نووسین لەسەر باگراوند"}</b><p>{language === "en" ? "Restore opacity to 72% and blur to 0px before saving." : "ڕوونی بگەڕێنەوە بۆ ٧٢٪ و blur بۆ ٠px پێش پاشەکوتکردن."}</p></div><Button type="button" variant="outline" onClick={() => { setPublicBackgroundOpacity(72); setPublicBackgroundBlur(0); }}>{language === "en" ? "Reset background" : "گەڕاندنەوەی باگراوند"}</Button></div>
              <div className="space-y-2 editor-effects-control"><Label>{language === "en" ? "Touch glow style" : "شێوازی درەوشانەوەی پەنجە"}</Label><select value={glowMode} onChange={event => setGlowMode(event.target.value as "rainbow" | "single" | "off")} className="field-input h-10 w-full px-3"><option value="rainbow">{language === "en" ? "Rainbow border" : "چوارچێوەی ڕەنگاوڕەنگ"}</option><option value="single">{language === "en" ? "Single color" : "یەک ڕەنگ"}</option><option value="off">{language === "en" ? "Off" : "داخراو"}</option></select></div>
              <div className="space-y-2 editor-effects-control"><Label>{language === "en" ? "Touch glow color" : "ڕەنگی درەوشانەوە"}</Label><div className="flex gap-2"><input type="color" value={/^#[0-9a-fA-F]{6}$/.test(glowColor) ? glowColor : "#6ee7ff"} onChange={event => setGlowColor(event.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-white/20 bg-transparent p-1" /><Input value={glowColor} onChange={event => setGlowColor(event.target.value)} maxLength={7} className="field-input" dir="ltr" /></div></div>
              <label className="visual-slider editor-effects-control"><span>{language === "en" ? "Glow strength" : "هێزی درەوشانەوە"}<b>{glowStrength}%</b></span><input type="range" min="0" max="150" value={glowStrength} onChange={event => setGlowStrength(Number(event.target.value))} /></label>
              <label className="visual-slider editor-effects-control"><span>{language === "en" ? "Glow spread" : "بڵاوبوونەوەی درەوشانەوە"}<b>{glowSpread}px</b></span><input type="range" min="0" max="480" step="5" value={glowSpread} onChange={event => setGlowSpread(Number(event.target.value))} /></label>
              <label className="visual-slider editor-layout-control"><span>{language === "en" ? "Search and category panel size" : "قەبارەی پانێڵی گەڕان و پۆلێن"}<b>{toolbarScale}%</b></span><input type="range" min="60" max="200" step="5" value={toolbarScale} onChange={event => setToolbarScale(Number(event.target.value))} /></label>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-white/55">{language === "en" ? "These controls change the public title, supporting text, and accent color. Your files and storage are unaffected." : "ئەم ڕێکخستنانە ناونیشان، دەقی ڕوونکەرەوە، و ڕەنگی وێبسایتی گشتی دەگۆڕن؛ فایلەکانت کاریان پێ ناکرێت."}</p><Button type="button" className="action-button" onClick={() => void saveSiteSettings()} disabled={siteSettingsSaving || updateOwnerSiteSettings.isPending}>{siteSettingsSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{language === "en" ? "Save website settings" : "پاشەکەوتکردنی ڕێکخستن"}</Button></div>
        </section>
        </div>
      </section>
    </main>
  );
}
