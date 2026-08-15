import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { PreviewVideoPlayer } from "@/components/PreviewVideoPlayer";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { startLogin } from "@/const";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { filterMediaFiles, formatBytes, formatDuration, formatFullDateTime, getDirectDownloadTarget, getDownloadPath, getMediaKind, getMediaPreviewPath, isGoogleDriveDownloadUrl, uniqueFilesById, type MediaKind } from "@/lib/file-utils";
import { chooseDownloadStrategy } from "@/lib/interaction-utils";
import { getDownloadActionVisibility, type DownloadActionMode } from "@/lib/download-action-mode";
import { isCancellableDownload, shouldContinueManagedDownload } from "@/lib/download-interactions";
import { advanceInteractionClick, completeInteractionHold, createInteractionStageState } from "@/lib/interaction-flow";
import { getMotionLayerKey } from "@/lib/motion-keys";
import { getHoldProgress, HOLD_DURATION_MS, isHoldComplete } from "@/lib/hold-gesture";
import { advanceContinuousMusic, createContinuousMusicState, pauseContinuousMusic, updateContinuousMusicPosition, type ContinuousMusicState } from "@/lib/continuous-music";
import { getGalleryLayoutClass, normalizeGalleryLayout, type GalleryLayout } from "@/lib/gallery-layout";
import { normalizeGallerySort, sortGalleryFiles, type GallerySort } from "@/lib/gallery-sort";
import { getExpirationCardText } from "@/lib/expiration-utils";
import { canPrepareFileForIosShare, isIosHomeScreenWebApp, shouldUseIosExternalSafariHandoff } from "@/lib/ios-download";
import { getDownloadStreamMetrics } from "@/lib/download-progress";
import { getUnreadNotificationCount } from "@/lib/notification-utils";
import { getStorageDownloadErrorMessage, isBackblazeDownloadCapError } from "@/lib/storage-download-error";
import { disableBrowserPush, enableBrowserPush, showDownloadCompletionNotification, supportsBrowserPush } from "@/lib/web-push-client";
import { shouldShowCopyAction } from "@/lib/copy-link-visibility";
import "@/file-metadata.css";
import "@/copy-link-mobile.css";
import { trpc } from "@/lib/trpc";
import { Bell, BellOff, Check, Clock3, Copy, Download, FileArchive, FolderOpen, HardDriveDownload, Image as ImageIcon, List, Loader2, Moon, Play, Search, Sun, Video, Volume2, VolumeX, X } from "lucide-react";
import { type CSSProperties, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";

type PublicFile = {
  id: number;
  name: string;
  fileSize: number;
  mimeType: string;
  isExternalSource: boolean;
  isGoogleDriveSource: boolean;
  googleDriveDownloadUrl: string | null;
  coverImageUrl: string | null;
  previewVideoUrl: string | null;
  directDownloadUrl: string | null;
  downloadActionMode: DownloadActionMode;
  showCopyLink: number;
  note: string | null;
  keyInfo: string | null;
  keyInfoLabel: string | null;
  expirationLabel: string | null;
  expiresAt: Date | null;
  uploadedAt: Date;
  downloadCount: number;
};

type DownloadState = {
  fileName: string;
  receivedBytes: number;
  totalBytes: number | null;
  elapsedSeconds: number;
  remainingSeconds: number | null;
  bytesPerSecond?: number | null;
  status: "preparing" | "downloading" | "complete" | "fallback" | "error";
};

type IosDownloadHandoff = { fileName: string; file?: File; url?: string };

type SignalOrigin = { x: number; y: number };
type SiteNotification = { id: string; title: string; body: string; createdAt: number };
function triggerBrowserDownload(url: string, fileName: string) {
  if (/^itms-services:/i.test(url)) {
    window.location.assign(url);
    return;
  }
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function isIosStandaloneDownloadMode() {
  if (typeof window === "undefined") return false;
  const navigatorWithStandalone = navigator as Navigator & { standalone?: boolean };
  return isIosHomeScreenWebApp(
    navigator.userAgent,
    navigator.maxTouchPoints,
    Boolean(navigatorWithStandalone.standalone),
    window.matchMedia?.("(display-mode: standalone)").matches ?? false,
  );
}

function hasNonB2BackupLink(file: PublicFile) {
  return Boolean(file.directDownloadUrl && !/backblazeb2\.com/i.test(file.directDownloadUrl));
}

function isRemoteDownloadTarget(value: string) {
  return /^(https?:\/\/|itms-services:)/i.test(value);
}

function kindLabel(kind: MediaKind, language: "ckb" | "en") {
  if (language === "en") return kind === "image" ? "Image" : kind === "video" ? "Video" : "File";
  return kind === "image" ? "وێنە" : kind === "video" ? "ڤیدیۆ" : "فایل";
}

function conciseFileNote(note: string | null) {
  if (!note) return "";
  return note.length > 120 ? `${note.slice(0, 117)}…` : note;
}

function getPublicationNotificationBody(file: Pick<PublicFile, "fileSize" | "note" | "expiresAt">, language: "ckb" | "en") {
  const summary = conciseFileNote(file.note) || formatBytes(file.fileSize, language);
  const expiry = file.expiresAt ? (language === "en" ? `Expires: ${formatFullDateTime(file.expiresAt, language)}` : `کاتی بەسەرچوون: ${formatFullDateTime(file.expiresAt, language)}`) : "";
  const guidance = language === "en" ? "Download now." : "ئێستا ڕاستەوخۆ دایبەزێنە.";
  return [summary, expiry, guidance].filter(Boolean).join(" • ");
}

function getExpirationNotificationBody(file: { name: string; expiresAt?: Date | string | null }, language: "ckb" | "en") {
  const timing = file.expiresAt ? formatFullDateTime(file.expiresAt, language) : "—";
  return language === "en" ? `Expiration time: ${timing}. ${file.name} is no longer publicly downloadable.` : `کاتی بەسەرچوون: ${timing}. فایلەکە ئێستا لە گەلەری گشتی شاردراوەتەوە و ناتوانرێت دابەزێت.`;
}

export default function Home() {
  const { theme, toggleTheme } = useTheme();
  const { language, toggleLanguage, t } = useLanguage();
  const filesQuery = trpc.files.list.useQuery();
  const siteSettingsQuery = trpc.files.siteSettings.useQuery();
  const requestDownload = trpc.files.requestDownload.useMutation();
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<number | null>(null);
  const [download, setDownload] = useState<DownloadState | null>(null);
  const [iosDownloadHandoff, setIosDownloadHandoff] = useState<IosDownloadHandoff | null>(null);
  const [backblazeCapReached, setBackblazeCapReached] = useState(false);
  const [previewModalFile, setPreviewModalFile] = useState<PublicFile | null>(null);
  const [mediaModalFile, setMediaModalFile] = useState<PublicFile | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<MediaKind | "all">("all");
  const [galleryLayout, setGalleryLayout] = useState<GalleryLayout>(() => normalizeGalleryLayout(typeof window === "undefined" ? null : window.localStorage.getItem("chyako-gallery-layout")));
  const [gallerySort, setGallerySort] = useState<GallerySort>(() => normalizeGallerySort(typeof window === "undefined" ? null : window.localStorage.getItem("chyako-gallery-sort")));
  const [signalRun, setSignalRun] = useState(0);
  const [signalPhase, setSignalPhase] = useState(1);
  const [signalOrigin, setSignalOrigin] = useState<SignalOrigin>({ x: 0, y: 0 });
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [holdProgress, setHoldProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const [holdRun, setHoldRun] = useState(0);
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => typeof window !== "undefined" && window.localStorage.getItem("chyako-notifications-enabled") === "on");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [siteNotifications, setSiteNotifications] = useState<SiteNotification[]>(() => {
    if (typeof window === "undefined") return [];
    try { return JSON.parse(window.localStorage.getItem("chyako-notification-history") ?? "[]") as SiteNotification[]; } catch { return []; }
  });
  const [notificationsReadAt, setNotificationsReadAt] = useState(() => {
    if (typeof window === "undefined") return 0;
    const stored = Number(window.localStorage.getItem("chyako-notifications-read-at"));
    return Number.isFinite(stored) && stored > 0 ? stored : 0;
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [notificationPromptOpen, setNotificationPromptOpen] = useState(false);
  const interactionStageRef = useRef(createInteractionStageState());
  const musicPlaybackRef = useRef<ContinuousMusicState>(createContinuousMusicState());
  const interactionMusicRef = useRef<HTMLAudioElement>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdStartedAtRef = useRef(0);
  const holdOriginRef = useRef<SignalOrigin>({ x: 0, y: 0 });
  const holdTriggeredRef = useRef(false);
  const downloadAbortRef = useRef<AbortController | null>(null);
  const downloadCancelRequestedRef = useRef(false);

  const files = useMemo(() => uniqueFilesById((filesQuery.data ?? []) as PublicFile[]), [filesQuery.data]);
  const savedSiteSettings = siteSettingsQuery.data;
  const siteSettings = {
    siteTitle: savedSiteSettings?.siteTitle ?? "CHYAKO Files",
    siteSubtitle: savedSiteSettings?.siteSubtitle ?? "فایلەکانت بە ئاسانی بدۆزەرەوە و دایبەزێنە",
    accentColor: savedSiteSettings?.accentColor || "#b8f4fb",
    backgroundMode: savedSiteSettings?.backgroundMode === "dim" || savedSiteSettings?.backgroundMode === "plain" ? savedSiteSettings.backgroundMode : "video",
    cardDensity: savedSiteSettings?.cardDensity === "comfortable" ? "comfortable" : "compact",
    pageMaxWidth: Math.min(2600, Math.max(360, savedSiteSettings?.pageMaxWidth ?? 1280)),
    cardVisualHeight: Math.min(900, Math.max(60, savedSiteSettings?.cardVisualHeight ?? 220)),
    cardGap: Math.min(80, Math.max(0, savedSiteSettings?.cardGap ?? 12)),
    cardRadius: Math.min(80, Math.max(0, savedSiteSettings?.cardRadius ?? 14)),
    cardBorderOpacity: Math.min(100, Math.max(0, savedSiteSettings?.cardBorderOpacity ?? 45)),
    backgroundStrength: Math.min(100, Math.max(0, savedSiteSettings?.backgroundStrength ?? 72)),
    glowMode: savedSiteSettings?.glowMode === "single" || savedSiteSettings?.glowMode === "off" ? savedSiteSettings.glowMode : "rainbow",
    glowColor: /^#[0-9a-fA-F]{6}$/.test(savedSiteSettings?.glowColor ?? "") ? savedSiteSettings!.glowColor : "#6ee7ff",
    glowStrength: Math.min(150, Math.max(0, savedSiteSettings?.glowStrength ?? 65)),
    glowSpread: Math.min(480, Math.max(0, savedSiteSettings?.glowSpread ?? 120)),
    toolbarScale: Math.min(200, Math.max(60, savedSiteSettings?.toolbarScale ?? 100)),
    publicBackgroundVideoUrl: /^https:\/\//.test(savedSiteSettings?.publicBackgroundVideoUrl ?? "") ? savedSiteSettings!.publicBackgroundVideoUrl : "",
    publicBackgroundCss: savedSiteSettings?.publicBackgroundCss ?? "",
    publicBackgroundOpacity: Math.min(100, Math.max(0, savedSiteSettings?.publicBackgroundOpacity ?? 72)),
    publicBackgroundBlur: Math.min(24, Math.max(0, savedSiteSettings?.publicBackgroundBlur ?? 0)),
    showCopyLinksByDefault: savedSiteSettings?.showCopyLinksByDefault ? 1 : 0,
  };
  const visibleFiles = useMemo(() => sortGalleryFiles(filterMediaFiles(files, query, kind), gallerySort), [files, gallerySort, kind, query]);

  const launchCyberSignalAt = (x: number, y: number) => {
    setSignalOrigin({ x, y });
    setSignalRun(current => current + 1);
  };

  useEffect(() => {
    if (!download || (download.status !== "preparing" && download.status !== "downloading" && download.status !== "fallback")) return;
    const timer = window.setInterval(() => setDownload(current => current ? { ...current, elapsedSeconds: current.elapsedSeconds + 1 } : null), 1000);
    return () => window.clearInterval(timer);
  }, [download?.status]);

  useEffect(() => {
    const stored = window.localStorage.getItem("chyako-cyber-sound");
    if (stored === "off") setSoundEnabled(false);
  }, []);

  useEffect(() => {
    window.localStorage.setItem("chyako-gallery-layout", galleryLayout);
  }, [galleryLayout]);

  useEffect(() => {
    window.localStorage.setItem("chyako-gallery-sort", gallerySort);
  }, [gallerySort]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    window.localStorage.setItem("chyako-notifications-read-at", String(notificationsReadAt));
  }, [notificationsReadAt]);

  useEffect(() => {
    if (!supportsBrowserPush()) return;
    const wasDismissed = window.localStorage.getItem("chyako-notification-prompt") === "dismissed";
    if (Notification.permission === "default" && !wasDismissed) setNotificationPromptOpen(true);
  }, []);

  useEffect(() => {
    if (!filesQuery.data) return;
    const current = files.map(file => ({ id: file.id, name: file.name, fileSize: file.fileSize, note: file.note, expiresAt: file.expiresAt }));
    const rawKnown = window.localStorage.getItem("chyako-known-public-files");
    let known: Array<{ id: number; name: string; note?: string | null; expiresAt?: string | Date | null }> = [];
    try { known = rawKnown ? JSON.parse(rawKnown) as Array<{ id: number; name: string; note?: string | null; expiresAt?: string | Date | null }> : []; } catch { known = []; }
    if (!rawKnown) {
      window.localStorage.setItem("chyako-known-public-files", JSON.stringify(current));
      return;
    }
    const currentIds = new Set(current.map(file => file.id));
    const knownIds = new Set(known.map(file => file.id));
    const additions = current.filter(file => !knownIds.has(file.id)).map(file => ({ id: `published-${file.id}-${Date.now()}`, title: language === "en" ? `New file: ${file.name}` : `فایلێکی نوێ: ${file.name}`, body: getPublicationNotificationBody(file, language), createdAt: Date.now() }));
    const expirations = known.filter(file => !currentIds.has(file.id)).map(file => ({ id: `expired-${file.id}-${Date.now()}`, title: language === "en" ? `File expired: ${file.name}` : `کاتی فایل تەواو بوو: ${file.name}`, body: getExpirationNotificationBody(file, language), createdAt: Date.now() }));
    const updates = [...additions, ...expirations];
    if (updates.length) {
      const browserPushAlreadyDelivered = notificationsEnabled && "Notification" in window && Notification.permission === "granted";
      if (!browserPushAlreadyDelivered) {
        setSiteNotifications(previous => {
          const next = [...updates, ...previous].slice(0, 20);
          window.localStorage.setItem("chyako-notification-history", JSON.stringify(next));
          return next;
        });
      }
      // Publication alerts are already delivered once by the server-side Web Push
      // service. A push-enabled visitor should not see the same file again in
      // the in-site center when they reopen the gallery.
    }
    window.localStorage.setItem("chyako-known-public-files", JSON.stringify(current));
  }, [filesQuery.data, files, language, notificationsEnabled]);

  useEffect(() => () => {
    if (holdTimerRef.current !== null) window.clearInterval(holdTimerRef.current);
    downloadAbortRef.current?.abort();
  }, []);

  const toggleSound = () => {
    setSoundEnabled(current => {
      const next = !current;
      if (!next) {
        const audio = interactionMusicRef.current;
        if (audio) {
          audio.pause();
          musicPlaybackRef.current = pauseContinuousMusic(musicPlaybackRef.current, audio.currentTime);
        }
      }
      window.localStorage.setItem("chyako-cyber-sound", next ? "on" : "off");
      return next;
    });
  };

  const enableNotifications = async () => {
    try {
      const result = await enableBrowserPush();
      if (result === "enabled") {
        setNotificationsEnabled(true);
        window.localStorage.setItem("chyako-notifications-enabled", "on");
        window.localStorage.removeItem("chyako-notification-prompt");
        setNotificationPromptOpen(false);
        toast.success(language === "en" ? "Notifications are enabled" : "ئاگادارکردنەوە ڕاستەقینە چالاک کرا");
      } else if (result === "denied") {
        setNotificationPromptOpen(false);
        window.localStorage.setItem("chyako-notification-prompt", "dismissed");
        toast.message(language === "en" ? "Notifications were not allowed." : "ڕێگەدان بۆ ئاگادارکردنەوە نەدرا.");
      } else {
        setNotificationPromptOpen(false);
        toast.message(language === "en" ? "This browser does not support Web Push." : "ئەم وێبگەڕە نۆتفیکەیشنی ڕاستەقینە پشتگیری ناکات.");
      }
    } catch (error) {
      console.error("[Web Push] Browser subscription failed", error);
      toast.error(language === "en" ? "Notifications could not be enabled." : "چالاککردنی ئاگادارکردنەوە سەرکەوتوو نەبوو.");
    }
  };

  const toggleNotifications = async () => {
    if (notificationsEnabled) {
      await disableBrowserPush().catch(error => console.warn("[Web Push] Browser unsubscribe failed", error));
      setNotificationsEnabled(false);
      window.localStorage.setItem("chyako-notifications-enabled", "off");
      return;
    }
    await enableNotifications();
  };

  const dismissNotificationPrompt = () => {
    window.localStorage.setItem("chyako-notification-prompt", "dismissed");
    setNotificationPromptOpen(false);
  };

  const toggleNotificationPanel = () => {
    setNotificationsOpen(current => {
      const next = !current;
      if (next) setNotificationsReadAt(Date.now());
      return next;
    });
  };

  const advanceMusicPlayback = () => {
    const audio = interactionMusicRef.current;
    if (!audio) return;
    const next = advanceContinuousMusic(musicPlaybackRef.current, audio.duration);
    musicPlaybackRef.current = next.state;
    if (next.shouldStart) {
      audio.currentTime = next.state.cursor;
      audio.volume = 0.24;
      void audio.play().catch(() => {
        musicPlaybackRef.current = pauseContinuousMusic(musicPlaybackRef.current, audio.currentTime);
      });
    }
  };

  const stopMusicSegmentAtTarget = () => {
    const audio = interactionMusicRef.current;
    if (!audio) return;
    const nextState = updateContinuousMusicPosition(musicPlaybackRef.current, audio.currentTime);
    musicPlaybackRef.current = nextState;
    if (!nextState.isPlaying) audio.pause();
  };

  const clearHoldGesture = () => {
    if (holdTimerRef.current !== null) window.clearInterval(holdTimerRef.current);
    holdTimerRef.current = null;
    if (!holdTriggeredRef.current) setHoldProgress(0);
    setIsHolding(false);
  };

  const completeHoldGesture = () => {
    if (holdTimerRef.current !== null) window.clearInterval(holdTimerRef.current);
    holdTimerRef.current = null;
    holdTriggeredRef.current = true;
    setHoldProgress(100);
    setIsHolding(false);
    interactionStageRef.current = completeInteractionHold();
    setSignalPhase(interactionStageRef.current.stage);
    launchCyberSignalAt(holdOriginRef.current.x, holdOriginRef.current.y);
    setHoldRun(current => current + 1);
    toast.success(t("fullEffect"));
  };

  const startHoldGesture = (x: number, y: number) => {
    clearHoldGesture();
    holdTriggeredRef.current = false;
    holdOriginRef.current = { x, y };
    holdStartedAtRef.current = performance.now();
    setHoldProgress(0);
    setIsHolding(true);
    holdTimerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - holdStartedAtRef.current;
      setHoldProgress(getHoldProgress(elapsed));
      if (isHoldComplete(elapsed)) completeHoldGesture();
    }, 50);
  };

  const handleSitePointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest("[data-sound-control]")) return;
    launchCyberSignalAt(event.clientX, event.clientY);
    interactionStageRef.current = advanceInteractionClick(interactionStageRef.current);
    setSignalPhase(interactionStageRef.current.stage);
    if (soundEnabled) advanceMusicPlayback();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    startHoldGesture(event.clientX, event.clientY);
  };

  const finishHoldGesture = () => {
    const elapsed = performance.now() - holdStartedAtRef.current;
    if (!holdTriggeredRef.current && isHolding && isHoldComplete(elapsed)) completeHoldGesture();
    else clearHoldGesture();
  };

  const copyShareLink = async (file: PublicFile) => {
    try {
      const target = file.isGoogleDriveSource && file.directDownloadUrl ? file.directDownloadUrl : `${window.location.origin}${getDownloadPath(file.id)}`;
      await navigator.clipboard.writeText(target);
      setCopiedId(file.id);
      toast.success(t("copied"));
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      toast.error(t("copyFailed"));
    }
  };

  const copyKeyInfo = async (file: PublicFile) => {
    if (!file.keyInfo) return;
    try {
      await navigator.clipboard.writeText(file.keyInfo);
      setCopiedKeyId(file.id);
      toast.success(language === "en" ? "Key information copied" : "زانیاری کلیل کۆپی کرا.");
      window.setTimeout(() => setCopiedKeyId(null), 1800);
    } catch {
      toast.error(t("copyFailed"));
    }
  };

  const prepareIosFileSave = async (file: PublicFile) => {
    try {
      const details = file.isExternalSource && file.directDownloadUrl
        ? { url: getDirectDownloadTarget(file.id, file.directDownloadUrl), fileName: file.name, fileSize: file.fileSize, mimeType: file.mimeType }
        : await requestDownload.mutateAsync({ id: file.id });
      if (shouldUseIosExternalSafariHandoff(file.isExternalSource, details.url)) {
        setDownload(null);
        setIosDownloadHandoff({ fileName: details.fileName, url: details.url });
        return;
      }
      setDownload({ fileName: file.name, receivedBytes: 0, totalBytes: details.fileSize, elapsedSeconds: 0, remainingSeconds: null, bytesPerSecond: null, status: "preparing" });
      if (!canPrepareFileForIosShare(details.fileSize)) {
        // Large iPhone downloads cannot be buffered safely for the Share Sheet.
        // Start the same-origin attachment route directly so the native iOS
        // downloader keeps the transfer in the app context instead of loading
        // Google Drive's blank usercontent page or asking the visitor to open Safari.
        triggerBrowserDownload(details.url, details.fileName);
        setDownload(current => current ? { ...current, status: "fallback" } : current);
        return;
      }
      const startedAt = performance.now();
      const abortController = new AbortController();
      downloadAbortRef.current = abortController;
      const response = await fetch(details.url, { signal: abortController.signal });
      if (!response.ok) throw new Error(getStorageDownloadErrorMessage(response.status, await response.text().catch(() => ""), language));
      if (!response.body) throw new Error(language === "en" ? "The browser did not receive a downloadable file stream." : "وێبگەڕ جریانێکی دابەزاندنی فایل وەرنەگرت.");
      const headerSize = Number(response.headers.get("content-length"));
      const totalBytes = Number.isFinite(headerSize) && headerSize > 0 ? headerSize : details.fileSize;
      const reader = response.body.getReader();
      const chunks: BlobPart[] = [];
      let receivedBytes = 0;
      setDownload(current => current ? { ...current, totalBytes, status: "downloading" } : current);
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        const chunk = value.slice();
        chunks.push(chunk.buffer);
        receivedBytes += chunk.byteLength;
        const metrics = getDownloadStreamMetrics(receivedBytes, totalBytes, startedAt, performance.now());
        setDownload({ fileName: details.fileName, ...metrics, status: "downloading" });
      }
      const blob = new Blob(chunks, { type: details.mimeType });
      const shareFile = new File([blob], details.fileName, { type: details.mimeType || blob.type || "application/octet-stream" });
      downloadAbortRef.current = null;
      setDownload(current => current ? { ...current, receivedBytes, remainingSeconds: 0, status: "complete" } : current);
      void showDownloadCompletionNotification(details.fileName, language, true).catch(() => undefined);
      setIosDownloadHandoff({ fileName: details.fileName, file: shareFile, url: details.url });
    } catch (error) {
      downloadAbortRef.current = null;
      if (error instanceof Error && error.name === "AbortError") {
        setDownload(null);
        return;
      }
      setDownload(null);
      console.error("[iOS Download] Preparing a file for Save to Files failed", error);
      const message = error instanceof Error ? error.message : "";
      if (isBackblazeDownloadCapError(message)) {
        setBackblazeCapReached(true);
        if (hasNonB2BackupLink(file) && file.directDownloadUrl) {
          setIosDownloadHandoff({ fileName: file.name, url: file.directDownloadUrl });
          toast.message(language === "en" ? "Backblaze is unavailable. A backup download link is ready." : "Backblaze بەردەست نییە؛ لینکی پاشبنەمای داونلۆد ئامادەیە.");
          return;
        }
      }
      toast.error(message || (language === "en" ? "Could not prepare the file for iPhone Files." : "ئامادەکردنی فایل بۆ Files ـی ئایفۆن سەرکەوتوو نەبوو."));
    }
  };

  const sharePreparedIosFile = async () => {
    if (!iosDownloadHandoff?.file) return;
    try {
      if (!navigator.canShare?.({ files: [iosDownloadHandoff.file] })) throw new Error("File sharing is unavailable");
      await navigator.share({ files: [iosDownloadHandoff.file], title: iosDownloadHandoff.fileName });
      setIosDownloadHandoff(null);
      setDownload(null);
      toast.success(language === "en" ? "Choose Save to Files in the iPhone share sheet." : "لە شیتەی هاوبەشکردنی ئایفۆن «Save to Files» هەڵبژێرە.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error(language === "en" ? "The iPhone share sheet could not open." : "شیتەی هاوبەشکردنی ئایفۆن نەکرایەوە.");
    }
  };

  const shareIosExternalDownload = async () => {
    if (!iosDownloadHandoff?.url) return;
    try {
      const isIpaInstaller = /^itms-services:/i.test(iosDownloadHandoff.url);
      if (isIpaInstaller) window.location.assign(iosDownloadHandoff.url);
      else window.open(iosDownloadHandoff.url, "_blank", "noopener,noreferrer");
      setIosDownloadHandoff(null);
      toast.message(isIpaInstaller
        ? (language === "en" ? "The IPA installer was opened." : "دامەزرێنەری IPA کرایەوە.")
        : (language === "en" ? "Safari opened the backup download page." : "Safari پەڕەی پاشبنەمای داونلۆدی کردەوە."));
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error(language === "en" ? "Safari could not be opened." : "Safari نەکرایەوە.");
    }
  };

  const startBackgroundDownload = (file: PublicFile) => {
    if (isIosStandaloneDownloadMode()) {
      void prepareIosFileSave(file);
      return;
    }
    triggerBrowserDownload(getDirectDownloadTarget(file.id, file.directDownloadUrl), file.name);
    toast.success(t("downloadStarted"));
  };

  const startDirectDownload = (file: PublicFile) => {
    const directUrl = file.directDownloadUrl;
    if (file.isGoogleDriveSource || isGoogleDriveDownloadUrl(directUrl)) {
      void startProgressDownload(file);
      return;
    }
    if (!directUrl || !isRemoteDownloadTarget(directUrl)) {
      void startProgressDownload(file);
      return;
    }
    triggerBrowserDownload(directUrl, file.name);
    toast.success(language === "en" ? "Direct download started" : "داونلۆدی ڕاستەوخۆ دەستی پێکرد");
  };

  const startProgressDownload = async (file: PublicFile) => {
    const isLargeGoogleDriveFile = (file.isGoogleDriveSource || (file.isExternalSource && isGoogleDriveDownloadUrl(file.directDownloadUrl))) && file.fileSize >= 50 * 1024 * 1024;
    const isManagedB2File = !file.isExternalSource;
    if (isLargeGoogleDriveFile && isIosStandaloneDownloadMode() && file.directDownloadUrl) {
      setDownload(null);
      setIosDownloadHandoff({ fileName: file.name, url: file.directDownloadUrl });
      return;
    }
    if (isLargeGoogleDriveFile && file.directDownloadUrl) {
      setDownload(null);
      window.location.assign(file.directDownloadUrl);
      return;
    }
    if (!isLargeGoogleDriveFile && (file.isGoogleDriveSource || (file.isExternalSource && isGoogleDriveDownloadUrl(file.directDownloadUrl)))) {
      try {
        const probe = await fetch(getDownloadPath(file.id), { method: "HEAD" });
        if (!probe.ok) {
          setDownload(null);
          const providerUnavailable = probe.headers.get("X-CHYAKO-Download-Status") === "google-drive-unavailable";
          toast.error(providerUnavailable
            ? (language === "en" ? "Google Drive has temporarily blocked this file because its download quota is reached. Ask the owner to publish a fresh public copy or upload the file to B2." : "Google Drive کاتاً داونلۆدی ئەم فایلەی ڕاگرتووە، چونکە سنووری داونلۆدی پڕ بووە. لە خاوەن داوا بکە کۆپییەکی نوێی گشتی بڵاو بکاتەوە یان فایلەکە بۆ B2 بار بکات.")
            : (language === "en" ? "This file is not available for download right now." : "ئەم فایلە ئێستا بۆ داونلۆد بەردەست نییە."));
          return;
        }
      } catch {
        setDownload(null);
        toast.error(language === "en" ? "The download could not be checked. Please try again shortly." : "پشکنینی داونلۆد سەرکەوتوو نەبوو؛ تکایە کەمێک دواتر دووبارە هەوڵ بدە.");
        return;
      }
    }
    if (isManagedB2File) {
      try {
        const probe = await fetch(getDownloadPath(file.id), { method: "HEAD" });
        if (!probe.ok) {
          const capReached = probe.headers.get("X-CHYAKO-Download-Status") === "b2-cap";
          if (capReached) {
            setBackblazeCapReached(true);
            if (hasNonB2BackupLink(file) && file.directDownloadUrl) {
              if (isIosStandaloneDownloadMode()) setIosDownloadHandoff({ fileName: file.name, url: file.directDownloadUrl });
              else triggerBrowserDownload(file.directDownloadUrl, file.name);
              toast.message(language === "en" ? "Backblaze is unavailable. The backup link was opened." : "Backblaze بەردەست نییە؛ لینکی پاشبنەمای داونلۆد کرایەوە.");
              return;
            }
            toast.error(language === "en" ? "This B2 file has reached its temporary download limit. Ask the owner to add a backup link or republish it to another storage pool." : "ئەم فایلەی B2 کاتاً گەیشتووە بە سنووری داونلۆد. لە خاوەن داوا بکە لینکی پاشبنەما زیاد بکات یان فایلەکە بۆ کۆگایەکی تر بڵاو بکاتەوە.");
            return;
          }
          toast.error(language === "en" ? "This B2 file is temporarily unavailable. Please try again shortly." : "ئەم فایلەی B2 کاتاً بەردەست نییە؛ تکایە کەمێک دواتر دووبارە هەوڵ بدە.");
          return;
        }
      } catch {
        toast.error(language === "en" ? "The file could not be checked. Please try again shortly." : "پشکنینی فایل سەرکەوتوو نەبوو؛ تکایە کەمێک دواتر دووبارە هەوڵ بدە.");
        return;
      }
    }
    if (isIosStandaloneDownloadMode()) {
      await prepareIosFileSave(file);
      return;
    }
    if (file.isExternalSource && file.directDownloadUrl && isRemoteDownloadTarget(getDirectDownloadTarget(file.id, file.directDownloadUrl))) {
      startBackgroundDownload(file);
      return;
    }
    const startedAt = performance.now();
    const hasFileSystemAccess = "showSaveFilePicker" in window;
    const hasActiveAppDownload = Boolean(download && (download.status === "preparing" || download.status === "downloading"));
    if (!hasActiveAppDownload) {
      downloadCancelRequestedRef.current = false;
      setDownload({ fileName: file.name, receivedBytes: 0, totalBytes: file.fileSize, elapsedSeconds: 0, remainingSeconds: null, status: "preparing" });
    }
    try {
      const details = await requestDownload.mutateAsync({ id: file.id });
      if (!shouldContinueManagedDownload(downloadCancelRequestedRef.current)) return;
      if (chooseDownloadStrategy(details.fileSize, hasFileSystemAccess, hasActiveAppDownload) === "browser") {
        triggerBrowserDownload(details.url, details.fileName);
        setDownload(current => current ? { ...current, status: "fallback" } : current);
        toast.message(`${t("independentDownload")}: ${details.fileName}`);
        return;
      }
      const abortController = new AbortController();
      downloadAbortRef.current = abortController;
      const response = await fetch(details.url, { signal: abortController.signal });
      if (!response.ok) throw new Error(getStorageDownloadErrorMessage(response.status, await response.text().catch(() => ""), language));
      if (!response.body) throw new Error(language === "en" ? "The browser did not receive a downloadable file stream." : "وێبگەڕ جریانێکی دابەزاندنی فایل وەرنەگرت.");
      const headerSize = Number(response.headers.get("content-length"));
      const totalBytes = Number.isFinite(headerSize) && headerSize > 0 ? headerSize : details.fileSize;
      let writer: FileSystemWritableFileStream | null = null;
      const chunks: Blob[] = [];
      if (hasFileSystemAccess) {
        const pickerWindow = window as unknown as Window & { showSaveFilePicker: (options: { suggestedName: string }) => Promise<FileSystemFileHandle> };
        writer = await (await pickerWindow.showSaveFilePicker({ suggestedName: details.fileName })).createWritable();
      }
      const reader = response.body.getReader();
      let receivedBytes = 0;
      setDownload(current => current ? { ...current, totalBytes, status: "downloading" } : null);
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        const chunk = new Uint8Array(value.byteLength);
        chunk.set(value);
        const piece = new Blob([chunk.buffer as ArrayBuffer], { type: details.mimeType });
        receivedBytes += chunk.byteLength;
        if (writer) await writer.write(piece); else chunks.push(piece);
        const metrics = getDownloadStreamMetrics(receivedBytes, totalBytes, startedAt, performance.now());
        setDownload({ fileName: details.fileName, ...metrics, status: "downloading" });
      }
      if (writer) await writer.close();
      else {
        const objectUrl = URL.createObjectURL(new Blob(chunks, { type: details.mimeType }));
        triggerBrowserDownload(objectUrl, details.fileName);
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      }
      downloadAbortRef.current = null;
      setDownload(current => current ? { ...current, receivedBytes: totalBytes ?? current.receivedBytes, remainingSeconds: 0, status: "complete" } : null);
      toast.success(`دابەزاندنی «${details.fileName}» تەواو بوو.`);
      void showDownloadCompletionNotification(details.fileName, language).catch(() => undefined);
      window.setTimeout(() => setDownload(current => current?.status === "complete" ? null : current), 6_000);
    } catch (error) {
      downloadAbortRef.current = null;
      if (error instanceof Error && error.name === "AbortError") {
        setDownload(null);
        toast.message("دابەزاندن ڕاگیرا.");
        return;
      }
      setDownload(null);
      const message = error instanceof Error ? error.message : "";
      if (isBackblazeDownloadCapError(message)) {
        setBackblazeCapReached(true);
        if (hasNonB2BackupLink(file) && file.directDownloadUrl) {
          triggerBrowserDownload(file.directDownloadUrl, file.name);
          toast.message(language === "en" ? "Backblaze is unavailable. The backup download link was opened." : "Backblaze بەردەست نییە؛ لینکی پاشبنەمای داونلۆد کرایەوە.");
          return;
        }
      }
      toast.error(message || (language === "en" ? "This file could not be downloaded." : "ئەم فایلە نەتوانرا دابەزێت."));
    }
  };

  const updateCardTilt = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse" && event.buttons === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    event.currentTarget.style.setProperty("--tilt-x", `${(0.5 - y) * 5.4}deg`);
    event.currentTarget.style.setProperty("--tilt-y", `${(x - 0.5) * 6.2}deg`);
    event.currentTarget.style.setProperty("--tilt-glow-x", `${x * 100}%`);
    event.currentTarget.style.setProperty("--tilt-glow-y", `${y * 100}%`);
    event.currentTarget.style.setProperty("--tilt-angle", `${Math.round(x * 360)}deg`);
  };

  const resetCardTilt = (event: PointerEvent<HTMLElement>) => {
    event.currentTarget.style.setProperty("--tilt-x", "0deg");
    event.currentTarget.style.setProperty("--tilt-y", "0deg");
    event.currentTarget.style.setProperty("--tilt-glow-x", "50%");
    event.currentTarget.style.setProperty("--tilt-glow-y", "50%");
    event.currentTarget.style.setProperty("--tilt-angle", "180deg");
  };

  const closeOrCancelDownload = () => {
    if (download && isCancellableDownload(download.status)) {
      downloadCancelRequestedRef.current = true;
      downloadAbortRef.current?.abort();
      setDownload(null);
      toast.message("دابەزاندن ڕاگیرا.");
      return;
    }
    setDownload(null);
  };

  const progress = download?.totalBytes ? Math.min(100, Math.round((download.receivedBytes / download.totalBytes) * 100)) : 0;
  const downloadSpeed = download?.bytesPerSecond ?? (download && download.elapsedSeconds > 0 && download.receivedBytes > 0 ? download.receivedBytes / download.elapsedSeconds : null);
  const holdSecondsRemaining = Math.max(0, Math.ceil((HOLD_DURATION_MS * (1 - holdProgress / 100)) / 1000));
  const unreadNotificationCount = getUnreadNotificationCount(siteNotifications, notificationsReadAt);
  const filters: Array<{ value: MediaKind | "all"; label: string }> = [
    { value: "all", label: t("all") }, { value: "file", label: t("file") }, { value: "image", label: t("image") }, { value: "video", label: t("video") },
  ];
  const layoutOptions: Array<{ value: GalleryLayout; label: string; shortLabel: string }> = [
    { value: "list", label: language === "en" ? "Vertical list" : "لەژێر یەکەوە", shortLabel: "list" },
    { value: "grid-2", label: language === "en" ? "Two files per row" : "٢ فایل لە هەر ڕیزێک", shortLabel: "2" },
    { value: "grid-3", label: language === "en" ? "Three files per row" : "٣ فایل لە هەر ڕیزێک", shortLabel: "3" },
    { value: "grid-4", label: language === "en" ? "Four files per row" : "٤ فایل لە هەر ڕیزێک", shortLabel: "4" },
  ];

  return (
    <main className={`app-shell site-bg-${siteSettings.backgroundMode} site-density-${siteSettings.cardDensity} glow-${siteSettings.glowMode} relative min-h-screen px-4 pb-10 pt-4 sm:px-8 sm:pt-7`} style={{ "--owner-accent": siteSettings.accentColor, "--visual-page-width": `${siteSettings.pageMaxWidth}px`, "--visual-card-height": `${siteSettings.cardVisualHeight}px`, "--visual-card-gap": `${siteSettings.cardGap}px`, "--visual-card-radius": `${siteSettings.cardRadius}px`, "--visual-card-border-opacity": `${siteSettings.cardBorderOpacity / 100}`, "--visual-bg-opacity": `${siteSettings.publicBackgroundOpacity / 100}`, "--visual-bg-blur": `${siteSettings.publicBackgroundBlur}px`, "--visual-glow-color": siteSettings.glowColor, "--visual-glow-strength": `${siteSettings.glowStrength / 100}`, "--visual-glow-spread": `${siteSettings.glowSpread}px`, "--visual-toolbar-scale": `${siteSettings.toolbarScale / 100}` } as CSSProperties} onPointerDown={handleSitePointerDown} onPointerUp={finishHoldGesture} onPointerCancel={clearHoldGesture} onPointerLeave={clearHoldGesture}>
      <style>{`
        .toolbar-bottom-row { display:grid; min-width:0; gap:.7rem; }
        .toolbar-filter-group,.toolbar-view-group { display:flex; min-width:0; align-items:center; gap:.5rem; }
        .toolbar-filter-group { overflow:hidden; }.toolbar-filter-group > span,.toolbar-view-group > span { flex:none; color:var(--ink-soft); font-size:.58rem; font-weight:900; letter-spacing:.08em; text-transform:uppercase; }
        .toolbar-filter-group .filter-row { min-width:0; }.toolbar-view-group { justify-content:space-between; }.toolbar-view-actions { display:flex; min-width:0; align-items:center; gap:.45rem; }
        .gallery-layout-picker { display:inline-flex; flex:none; gap:.2rem; border:1px solid var(--border); border-radius:.7rem; background:var(--surface-strong); padding:.2rem; }
        .gallery-layout-button { display:grid; width:1.85rem; height:1.85rem; place-items:center; border-radius:.48rem; color:var(--ink-soft); font-size:.68rem; font-weight:900; transition:transform 160ms cubic-bezier(.23,1,.32,1),background 160ms ease,color 160ms ease; }
        .gallery-layout-button:hover,.gallery-layout-button:focus-visible { background:var(--secondary); outline:none; }
        .gallery-layout-button.active { background:var(--primary); color:var(--primary-foreground); box-shadow:0 2px 8px color-mix(in srgb,var(--primary) 26%,transparent); }
        .gallery-layout-button:active { transform:scale(.94); }
        .gallery-sort-picker { display:flex; flex:none; min-width:0; align-items:center; gap:.35rem; border:1px solid var(--border); border-radius:.7rem; background:var(--surface-strong); padding:.2rem .3rem .2rem .5rem; color:var(--ink-soft); }
        .notification-center { position:relative; }.notification-trigger { position:relative; }.notification-dot { position:absolute; inset:.1rem .1rem auto auto; width:.38rem; height:.38rem; border-radius:50%; background:#f87171; box-shadow:0 0 0 2px var(--surface-strong); }.notification-popover { position:absolute; top:calc(100% + .55rem); inset-inline-end:0; z-index:70; width:min(19rem,calc(100vw - 2rem)); overflow:hidden; border:1px solid color-mix(in srgb,var(--owner-accent) 35%,var(--border)); border-radius:.8rem; background:color-mix(in srgb,var(--surface-strong) 94%,#071018); box-shadow:0 18px 48px rgba(0,0,0,.34); }.notification-popover header { display:flex; align-items:center; justify-content:space-between; gap:.5rem; padding:.7rem .75rem; border-bottom:1px solid var(--border); font-size:.74rem; font-weight:800; }.notification-popover ul { max-height:15rem; overflow:auto; }.notification-popover li { padding:.65rem .75rem; border-bottom:1px solid color-mix(in srgb,var(--border) 70%,transparent); }.notification-popover li:last-child { border-bottom:0; }.notification-popover li strong,.notification-popover li span { display:block; }.notification-popover li span { margin-top:.18rem; color:var(--ink-soft); font-size:.68rem; overflow-wrap:anywhere; }.notification-popover footer { padding:.55rem .75rem; color:var(--ink-soft); font-size:.62rem; }
        .gallery-sort-picker select { min-width:0; max-width:8.4rem; border:0; outline:0; background:transparent; color:var(--foreground); font-size:.65rem; font-weight:800; }
        .media-grid.gallery-layout-grid-2 { grid-template-columns:repeat(2,minmax(0,1fr)); }.media-grid.gallery-layout-grid-3 { grid-template-columns:repeat(3,minmax(0,1fr)); }
        .media-grid.gallery-layout-grid-4 { grid-template-columns:repeat(4,minmax(0,1fr)); }
        .media-grid.gallery-layout-list { grid-template-columns:1fr; }
        .gallery-layout .media-card { animation:gallery-reflow 220ms cubic-bezier(.23,1,.32,1) both; }
        .public-site-header { position:sticky; top:max(.45rem,env(safe-area-inset-top)); z-index:45; max-width:100%; }.media-grid { isolation:isolate; padding:2px; }.media-card { min-width:0; overflow:clip; contain:paint; clip-path:inset(0 round var(--visual-card-radius)); }.media-visual { max-width:100%; overflow:clip; contain:paint; border-radius:inherit; }.media-image,.video-preview { display:block; max-width:100%; transform-origin:center; }.media-badge { max-width:calc(100% - 1rem); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .media-grid.gallery-layout-list .media-card { display:grid; grid-template-columns:minmax(10rem,15rem) minmax(0,1fr); }
        .media-grid.gallery-layout-list .media-content { display:flex; min-width:0; flex-direction:column; justify-content:center; }
        .media-grid.gallery-layout-list .media-visual { height:100%; min-height:12rem; }
        .media-grid.gallery-layout-grid-3 .card-action-row { display:grid; grid-template-columns:minmax(0,1fr) 2rem; gap:.35rem; }.media-grid.gallery-layout-grid-3 .card-action-row .action-button,.media-grid.gallery-layout-grid-3 .card-action-row .direct-download-button { grid-column:1; min-height:2rem; padding-inline:.45rem; font-size:.66rem; white-space:nowrap; }.media-grid.gallery-layout-grid-3 .card-action-row .icon-action { display:grid; grid-column:2; grid-row:1 / span 2; width:2rem; height:auto; }
        .site-content { max-width:min(100%,var(--visual-page-width)); }.media-grid { gap:var(--visual-card-gap); }.media-card { border-radius:var(--visual-card-radius); border-color:color-mix(in srgb,var(--owner-accent) calc(var(--visual-card-border-opacity) * 100%),var(--border)); }.media-visual { height:var(--visual-card-height); }.media-toolbar { gap:calc(.7rem * var(--visual-toolbar-scale)); padding:calc(.7rem * var(--visual-toolbar-scale)); }.media-toolbar .search-field { min-height:calc(2.5rem * var(--visual-toolbar-scale)); }.media-toolbar .filter-pill { font-size:calc(.72rem * var(--visual-toolbar-scale)); padding:calc(.42rem * var(--visual-toolbar-scale)) calc(.68rem * var(--visual-toolbar-scale)); }.video-background,.custom-background-media { opacity:var(--visual-bg-opacity); filter:blur(var(--visual-bg-blur)) brightness(1.04) saturate(.9); transform:scale(calc(1 + var(--visual-bg-blur) / 140)); }.custom-background-media { position:fixed; inset:0; z-index:0; background-position:center; background-size:cover; background-repeat:no-repeat; }.site-bg-dim .video-background { filter:blur(var(--visual-bg-blur)) brightness(.32) saturate(.54); }.site-bg-plain { background:radial-gradient(circle at 50% 0%,color-mix(in srgb,var(--owner-accent) 12%,transparent),transparent 36%),#071018; }.site-bg-plain .video-background { display:none; }.site-density-comfortable .media-grid { gap:max(1.25rem,var(--visual-card-gap)); }.site-density-comfortable .media-visual { height:max(15.5rem,var(--visual-card-height)); }
        .media-card.tilt-card { --tilt-x:0deg; --tilt-y:0deg; --tilt-glow-x:50%; --tilt-glow-y:50%; --tilt-angle:180deg; position:relative; isolation:isolate; transform:perspective(960px) rotateX(var(--tilt-x)) rotateY(var(--tilt-y)); transform-style:preserve-3d; transition:transform 170ms cubic-bezier(.23,1,.32,1),box-shadow 180ms ease; will-change:transform; }
        .media-card.tilt-card::before { content:""; position:absolute; inset:-2px; z-index:-1; border-radius:inherit; padding:2px; opacity:var(--visual-glow-strength); background:conic-gradient(from var(--tilt-angle),#ff4d7a,#ffbd4a,#d8ff62,#4de0a2,#54c8ff,#a879ff,#ff5ec8,#ff4d7a); -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0); -webkit-mask-composite:xor; mask-composite:exclude; filter:blur(calc(var(--visual-glow-spread) / 28)); transition:background 80ms linear,opacity 180ms ease; }.glow-rainbow .media-card.tilt-card::before { animation:card-border-spin 4.8s linear infinite; }.glow-single .media-card.tilt-card::before { background:var(--visual-glow-color); animation:card-border-pulse 2.4s ease-in-out infinite; }.glow-off .media-card.tilt-card::before { display:none; }
        .media-card.tilt-card::after { content:""; position:absolute; inset:0; z-index:3; pointer-events:none; border-radius:inherit; opacity:calc(var(--visual-glow-strength) * .7); background:radial-gradient(var(--visual-glow-spread) circle at var(--tilt-glow-x) var(--tilt-glow-y),color-mix(in srgb,var(--visual-glow-color) 44%,transparent),transparent 68%); mix-blend-mode:screen; transition:background 80ms linear,opacity 180ms ease; }.glow-rainbow .media-card.tilt-card::after { background:radial-gradient(var(--visual-glow-spread) circle at var(--tilt-glow-x) var(--tilt-glow-y),hsla(190,95%,72%,.42),hsla(292,93%,66%,.16) 35%,transparent 68%); }.glow-off .media-card.tilt-card::after { display:none; }
        .media-card.tilt-card:hover,.media-card.tilt-card:active { box-shadow:0 19px 42px rgba(4,15,25,.34),0 0 var(--visual-glow-spread) color-mix(in srgb,var(--visual-glow-color) 38%,transparent); }
        .file-key-info { display:flex; align-items:center; justify-content:space-between; gap:.5rem; margin-top:.55rem; border:1px solid color-mix(in srgb,var(--owner-accent) 35%,var(--border)); border-radius:.68rem; background:color-mix(in srgb,var(--owner-accent) 10%,var(--surface-strong)); padding:.38rem .45rem .38rem .6rem; color:var(--ink-soft); font-size:.68rem; }
        .file-key-info code { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--foreground); font-family:ui-monospace,SFMono-Regular,Menlo,monospace; }
        .file-key-copy { display:grid; flex:none; width:1.75rem; height:1.75rem; place-items:center; border-radius:.48rem; color:var(--foreground); transition:background 160ms ease,transform 160ms ease; }
        .file-key-copy:hover,.file-key-copy:focus-visible { background:color-mix(in srgb,var(--owner-accent) 30%,transparent); outline:none; }.file-key-copy:active { transform:scale(.94); }.file-expiration { margin-top:.4rem; color:color-mix(in srgb,var(--owner-accent) 78%,#d9faff); font-size:.67rem; line-height:1.4; }.file-expiration strong { color:var(--foreground); font-weight:800; }.file-expiration span { color:var(--ink-soft); font-size:.61rem; }.push-permission-overlay { position:fixed; inset:0; z-index:100; display:grid; place-items:center; padding:1rem; background:rgba(1,8,12,.54); backdrop-filter:blur(8px); }.push-permission-card { width:min(100%,25rem); border:1px solid color-mix(in srgb,var(--owner-accent) 45%,var(--border)); border-radius:1rem; background:color-mix(in srgb,var(--surface-strong) 96%,#071018); box-shadow:0 24px 70px rgba(0,0,0,.45); padding:1rem; text-align:start; }.push-permission-card h2 { margin:0; font-size:1.05rem; font-weight:900; }.push-permission-card p { margin:.5rem 0 1rem; color:var(--ink-soft); font-size:.78rem; line-height:1.6; }.push-permission-actions { display:flex; justify-content:flex-end; gap:.55rem; }.ios-download-card { width:min(100%,26rem); border:1px solid color-mix(in srgb,var(--owner-accent) 45%,var(--border)); border-radius:1rem; background:#071018; box-shadow:0 24px 70px rgba(0,0,0,.52); padding:1rem; text-align:start; }.ios-download-card strong,.ios-download-card span { display:block; }.ios-download-card span { margin-top:.4rem; color:var(--ink-soft); font-size:.78rem; line-height:1.55; }.ios-download-actions { display:flex; justify-content:flex-end; gap:.55rem; margin-top:1rem; }.ios-open-safari { display:inline-flex; height:2.25rem; align-items:center; justify-content:center; border-radius:.5rem; background:var(--owner-accent); padding:0 .8rem; color:#071018; font-size:.83rem; font-weight:800; }
        .preview-modal { position:fixed; inset:0; z-index:70; display:grid; place-items:center; padding:1rem; background:rgba(1,8,12,.7); backdrop-filter:blur(10px); }.preview-modal-panel { width:min(100%,46rem); overflow:hidden; border:1px solid color-mix(in srgb,var(--owner-accent) 38%,var(--border)); border-radius:1rem; background:#071119; box-shadow:0 28px 80px rgba(0,0,0,.5); }.preview-modal-title { display:flex; align-items:center; justify-content:space-between; gap:.75rem; padding:.7rem .8rem; color:#f7fcff; font-size:.76rem; font-weight:800; }.preview-modal-title span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }.preview-modal-close { display:grid; width:2rem; height:2rem; flex:none; place-items:center; border:1px solid rgba(255,255,255,.22); border-radius:.55rem; color:#fff; }
        @keyframes gallery-reflow { from { opacity:0; transform:translateY(.5rem) scale(.98); } to { opacity:1; transform:translateY(0) scale(1); } } @keyframes card-border-spin { to { transform:rotate(1turn); } } @keyframes card-border-pulse { 50% { opacity:calc(var(--visual-glow-strength) * .42); } }
        @media (max-width:639px) {
          .toolbar-bottom-row { gap:.55rem; }
          .toolbar-filter-group,.toolbar-view-group { gap:.38rem; }
          .toolbar-filter-group > span,.toolbar-view-group > span { font-size:.5rem; }
          .gallery-layout-picker { gap:.1rem; padding:.15rem; }
          .gallery-layout-button { width:1.62rem; height:1.62rem; font-size:.6rem; }
          .gallery-sort-picker { margin-inline-start:auto; min-height:1.92rem; padding-inline:.42rem; }
          .gallery-sort-picker select { max-width:7.7rem; font-size:.58rem; }
          .media-grid.gallery-layout-grid-3 { grid-template-columns:repeat(3,minmax(0,1fr)); gap:.35rem; }
          .media-grid.gallery-layout-grid-4 { grid-template-columns:repeat(4,minmax(0,1fr)); gap:.25rem; }
          .media-visual { height:min(var(--visual-card-height),18rem); }.site-density-comfortable .media-visual { height:min(max(6.7rem,var(--visual-card-height)),20rem); }
          .media-grid.gallery-layout-list { grid-template-columns:1fr; gap:.55rem; }
          .media-grid.gallery-layout-list .media-card { grid-template-columns:6.4rem minmax(0,1fr); }
          .media-grid.gallery-layout-list .media-visual { min-height:7.4rem; }
          .site-content,.media-grid,.media-card { min-width:0!important; max-width:100%!important; }
          .media-grid { width:100%; overflow:clip; }
          .media-grid.gallery-layout-grid-2 { grid-template-columns:repeat(2,minmax(0,1fr)); gap:.5rem; }
          .media-grid.gallery-layout-grid-3 { grid-template-columns:repeat(3,minmax(0,1fr)); }
          .media-grid.gallery-layout-grid-4 { grid-template-columns:repeat(4,minmax(0,1fr)); }
          .media-card.tilt-card { transform:none!important; transform-style:flat; will-change:auto; }
          .media-card.tilt-card::before { inset:0; padding:1px; filter:none; }
          .media-card.tilt-card::after { display:none; }
          .gallery-layout-grid-3 .media-visual { height:min(var(--visual-card-height),9rem); }
          .gallery-layout-grid-3 .media-content { padding:.4rem; }
          .gallery-layout-grid-3 .media-content h2 { font-size:.56rem; }
          .gallery-layout-grid-3 .media-content p { font-size:.49rem; }
          .gallery-layout-grid-3 .media-content .file-timestamp { display:none; }
          .gallery-layout-grid-3 .card-action-row { margin-top:.35rem; }
          .gallery-layout-grid-3 .card-action-row .action-button,.gallery-layout-grid-3 .direct-download-button { font-size:.52rem; }
          .gallery-layout-grid-4 .media-visual { height:auto; aspect-ratio:1; }
          .gallery-layout-grid-4 .media-content { display:grid; min-width:0; gap:.25rem; padding:.32rem; }
          .gallery-layout-grid-4 .media-content h2 { min-width:0; overflow-wrap:anywhere; font-size:.52rem; line-height:1.25; }
          .gallery-layout-grid-4 .media-content p { overflow-wrap:anywhere; font-size:.45rem; line-height:1.25; }
          .gallery-layout-grid-4 .file-preview { margin-top:0; }.gallery-layout-grid-4 .file-preview-toggle { min-width:0; min-height:1.45rem; padding:.22rem .28rem; font-size:.42rem; white-space:normal; line-height:1.2; }.gallery-layout-grid-4 .file-preview-toggle span { margin-inline-start:auto; }
          .gallery-layout-grid-4 .file-key-info { min-width:0; margin-top:0; padding:.24rem; gap:.12rem .2rem; font-size:.4rem; }.gallery-layout-grid-4 .file-key-label { font-size:.37rem; line-height:1.2; }.gallery-layout-grid-4 .file-key-info code { overflow:visible; overflow-wrap:anywhere; white-space:normal; line-height:1.25; }.gallery-layout-grid-4 .file-key-copy { width:1.25rem; height:1.25rem; }
          .gallery-layout-grid-4 .file-timestamp { display:block; overflow-wrap:anywhere; font-size:.38rem; line-height:1.25; }
          .gallery-layout-grid-4 .file-note { display:block; overflow-wrap:anywhere; font-size:.42rem; line-height:1.25; }
          .gallery-layout-grid-4 .card-action-row { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:.22rem; margin-top:0; }.gallery-layout-grid-4 .card-action-row .action-button,.gallery-layout-grid-4 .card-action-row .direct-download-button { min-width:0; min-height:1.65rem; justify-content:center; gap:.15rem; padding:.2rem; font-size:.4rem; white-space:normal; overflow-wrap:anywhere; line-height:1.15; }.gallery-layout-grid-4 .card-action-row .icon-action { display:grid; grid-column:1/-1; width:100%; height:1.45rem; justify-self:stretch; }
          .gallery-layout-grid-4 .file-order { left:.25rem; top:.25rem; min-width:1.1rem; height:1.1rem; font-size:.46rem; }
        }
        @media (pointer:coarse) {
          .media-card.tilt-card { transform:none!important; transform-style:flat; will-change:auto; }.media-card.tilt-card::before { inset:0; padding:1px; filter:none; }.media-card.tilt-card::after { display:none; }.media-card:hover { transform:none; }
          .media-grid.gallery-layout-grid-4 { grid-template-columns:repeat(4,minmax(0,1fr)); gap:clamp(.22rem,.7vw,.45rem); }
          .gallery-layout-grid-4 .media-card { min-width:0; max-width:100%; overflow:clip; }
          .gallery-layout-grid-4 .media-visual { height:auto; min-height:0; aspect-ratio:1; }
          .gallery-layout-grid-4 .media-content { display:grid; min-width:0; gap:clamp(.16rem,.4vw,.28rem); padding:clamp(.24rem,.65vw,.4rem); }
          .gallery-layout-grid-4 .media-content h2 { display:block; width:100%; overflow-wrap:anywhere; font-size:clamp(.45rem,1vw,.62rem); line-height:1.25; }
          .gallery-layout-grid-4 .media-content p { overflow-wrap:anywhere; margin-top:0; font-size:clamp(.4rem,.9vw,.54rem); line-height:1.2; }
          .gallery-layout-grid-4 .file-preview { display:block; margin:0; }.gallery-layout-grid-4 .file-preview-toggle { min-height:clamp(1.4rem,3vw,1.8rem); padding:clamp(.15rem,.4vw,.3rem); font-size:clamp(.36rem,.8vw,.5rem); white-space:normal; }
          .gallery-layout-grid-4 .file-key-info { display:grid; grid-template-columns:minmax(0,1fr) auto; min-width:0; margin:0; padding:clamp(.16rem,.4vw,.28rem); gap:clamp(.1rem,.25vw,.16rem) clamp(.14rem,.35vw,.22rem); font-size:clamp(.35rem,.75vw,.48rem); }.gallery-layout-grid-4 .file-key-label { font-size:clamp(.32rem,.65vw,.44rem); }.gallery-layout-grid-4 .file-key-info code { overflow:visible; overflow-wrap:anywhere; white-space:normal; }
          .gallery-layout-grid-4 .file-timestamp,.gallery-layout-grid-4 .file-note { display:block; font-size:clamp(.34rem,.7vw,.46rem); }
          .gallery-layout-grid-4 .card-action-row { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:clamp(.14rem,.35vw,.25rem); }.gallery-layout-grid-4 .card-action-row .action-button,.gallery-layout-grid-4 .card-action-row .direct-download-button { display:flex; min-width:0; min-height:clamp(1.45rem,3.3vw,1.9rem); padding:clamp(.12rem,.3vw,.25rem); font-size:clamp(.34rem,.75vw,.5rem); white-space:normal; line-height:1.1; }.gallery-layout-grid-4 .card-action-label { display:inline; overflow:visible; text-overflow:clip; white-space:normal; }.gallery-layout-grid-4 .card-action-row .icon-action { display:grid; grid-column:1/-1; width:100%; height:clamp(1.25rem,3vw,1.65rem); }
        }
      `}</style>
      <style>{`
        .file-expiration { display:flex; align-items:flex-start; gap:.45rem; margin-top:.6rem; border:1px solid color-mix(in srgb,var(--owner-accent) 55%,#f4cf63); border-radius:.75rem; background:linear-gradient(135deg,color-mix(in srgb,var(--owner-accent) 20%,rgba(4,18,27,.9)),rgba(9,19,30,.92)); padding:.52rem .6rem; color:#dffaff; box-shadow:inset 0 1px 0 rgba(255,255,255,.08),0 6px 20px rgba(0,0,0,.16); }
        .file-expiration > svg { flex:none; margin-top:.08rem; color:#ffe49b; }
        .file-expiration div { display:grid; min-width:0; gap:.1rem; }
        .file-expiration strong { color:#f7fcff; font-size:.66rem; font-weight:900; letter-spacing:.01em; }
        .file-expiration b { color:#fff0bc; font-size:.82rem; font-weight:950; line-height:1.2; }
        .file-expiration span { color:#c5d8e6; font-size:.6rem; line-height:1.3; overflow-wrap:anywhere; }
        .gallery-layout-grid-4 .file-expiration { gap:.18rem; margin-top:0; border-radius:.35rem; padding:.2rem; }.gallery-layout-grid-4 .file-expiration > svg { width:.65rem; height:.65rem; }.gallery-layout-grid-4 .file-expiration strong { font-size:.38rem; }.gallery-layout-grid-4 .file-expiration b { font-size:.46rem; }.gallery-layout-grid-4 .file-expiration span { font-size:.35rem; }
      `}</style>
      {siteSettings.publicBackgroundCss ? <div className="custom-background-media" style={{ background: siteSettings.publicBackgroundCss }} aria-hidden="true" /> : <video className="video-background" autoPlay loop muted playsInline aria-hidden="true"><source src={siteSettings.publicBackgroundVideoUrl || "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260314_131748_f2ca2a28-fed7-44c8-b9a9-bd9acdd5ec31.mp4"} type="video/mp4" /></video>}
      <audio ref={interactionMusicRef} src="/manus-storage/chyako-user-reference-loop_29d78fd9.mp3" onTimeUpdate={stopMusicSegmentAtTarget} onEnded={() => { musicPlaybackRef.current = createContinuousMusicState(); }} preload="auto" />
      {signalRun > 0 && <div key={getMotionLayerKey("cyber", signalRun)} className={`cyber-signal signal-phase-${signalPhase}`} style={{ "--signal-x": `${signalOrigin.x}px`, "--signal-y": `${signalOrigin.y}px` } as CSSProperties} aria-hidden="true"><span className="signal-lane" /><span className="signal-pulse signal-pulse-one" /><span className="signal-pulse signal-pulse-two" /><span className="signal-core"><i>›_</i></span><span className="signal-spark signal-spark-one" /><span className="signal-spark signal-spark-two" /><span className="signal-spark signal-spark-three" /></div>}
      {holdRun > 0 && <div key={getMotionLayerKey("hold", holdRun)} className="hold-completion" style={{ "--hold-x": `${holdOriginRef.current.x}px`, "--hold-y": `${holdOriginRef.current.y}px` } as CSSProperties} aria-hidden="true"><span /><span /><span /></div>}
      {isHolding && <div className="hold-indicator" style={{ "--hold-x": `${holdOriginRef.current.x}px`, "--hold-y": `${holdOriginRef.current.y}px`, "--hold-progress": `${holdProgress}%` } as CSSProperties} aria-live="polite"><span className="hold-ring"><i>{holdSecondsRemaining}</i></span></div>}
      {notificationPromptOpen && <div className="push-permission-overlay" role="dialog" aria-modal="true" aria-label={language === "en" ? "Enable notifications" : "چالاککردنی ئاگادارکردنەوە"} onPointerDown={event => event.stopPropagation()}><section className="push-permission-card"><h2>{language === "en" ? "Stay informed" : "لە ئاگاداری بە"}</h2><p>{language === "en" ? "Allow notifications for new files and file expirations, even after you leave this website." : "ڕێگە بدە بە ئاگادارکردنەوە بۆ فایلە نوێکان و کاتی بەسەرچوونیان، تەنانەت دوای دەرچوونت لە وێبسایت."}</p><div className="push-permission-actions"><Button type="button" variant="ghost" onClick={dismissNotificationPrompt}>{language === "en" ? "Not now" : "ئێستا نا"}</Button><Button type="button" onClick={() => void enableNotifications()}>{language === "en" ? "Allow" : "چالاککردن"}</Button></div></section></div>}
      {iosDownloadHandoff && <div className="push-permission-overlay" role="dialog" aria-modal="true" aria-label={language === "en" ? "Save file to iPhone Files" : "پاشەکوتکردن لە Files ـی ئایفۆن"} onPointerDown={event => event.stopPropagation()}><section className="ios-download-card"><strong>{iosDownloadHandoff.fileName}</strong><span>{iosDownloadHandoff.file ? (language === "en" ? "Your file is ready. Tap Save to Files, then choose a folder in the iPhone share sheet." : "فایلەکەت ئامادەیە. Save to Files بکە، پاشان فولدەرێک لە شیتەی ئایفۆن هەڵبژێرە.") : (language === "en" ? "Google Drive and other external files open safely through the iPhone share sheet. Choose Open in Safari, then download the file there." : "فایلەکانی Google Drive و دەرەکی بە پارێزراوی لە شیتەی هاوبەشکردنی ئایفۆن دەکرێنەوە. «Open in Safari» هەڵبژێرە، پاشان لەوێ فایلەکە دابەزێنە.")}</span><div className="ios-download-actions"><Button type="button" variant="ghost" onClick={() => { setIosDownloadHandoff(null); setDownload(null); }}>{language === "en" ? "Cancel" : "پاشگەزبوونەوە"}</Button>{iosDownloadHandoff.file ? <Button type="button" onClick={() => void sharePreparedIosFile()}>{language === "en" ? "Save to Files" : "پاشەکوتکردن لە Files"}</Button> : <Button type="button" className="ios-open-safari" onClick={() => void shareIosExternalDownload()}>{language === "en" ? "Open in Safari" : "کردنەوە لە Safari"}</Button>}</div></section></div>}
      <div className="site-content relative z-10 mx-auto">
        <header className="glass-panel shell-header public-site-header">
          <div className="brand"><span className="logo-mark static-logo" role="img" aria-label="CHYAKO"><img src="/manus-storage/chyako-static-header-logo_459806be.webp" alt="" /></span><Link href="/" className="brand-name">{siteSettings.siteTitle}</Link></div>
          <div className="header-actions">
            <button type="button" data-sound-control onClick={toggleSound} className="sound-toggle" aria-pressed={soundEnabled} aria-label={soundEnabled ? t("mute") : t("unmute")}>{soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}</button>
            <div className="theme-toggle"><Sun className="h-3.5 w-3.5" /><Switch checked={theme === "light"} onCheckedChange={() => toggleTheme?.()} aria-label={t("changeTheme")} /><Moon className="h-3.5 w-3.5" /></div>
            <button type="button" onClick={toggleLanguage} className="language-toggle" aria-label={t("language")}>{t("language")}</button>
            <div className="notification-center" data-sound-control onPointerDown={event => event.stopPropagation()}><button type="button" className="sound-toggle notification-trigger" onClick={toggleNotificationPanel} aria-expanded={notificationsOpen} aria-label={language === "en" ? "Notifications" : "ئاگادارکردنەوە"}>{notificationsEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}{unreadNotificationCount > 0 && <i className="notification-dot" />}</button>{notificationsOpen && <aside className="notification-popover"><header><span>{language === "en" ? "Notifications" : "ئاگادارکردنەوەکان"}</span><Button type="button" variant="ghost" size="sm" onClick={() => void toggleNotifications()}>{notificationsEnabled ? (language === "en" ? "Turn off" : "خامۆشکردن") : (language === "en" ? "Enable" : "چالاککردن")}</Button></header><ul>{siteNotifications.length ? siteNotifications.map(item => <li key={item.id}><strong>{item.title}</strong><span>{item.body}</span></li>) : <li><span>{language === "en" ? "No notifications yet." : "هێشتا هیچ ئاگادارکردنەوەیەک نییە."}</span></li>}</ul><footer>{language === "en" ? "Opening this panel marks notifications as read." : "کردنەوەی ئەم بەشە ئاگادارکردنەوەکان وەک خوێندراو نیشان دەدات."}</footer></aside>}</div>
          </div>
        </header>

        {backblazeCapReached && <aside className="glass-panel border-amber-300/35 bg-amber-300/10 px-4 py-3 text-sm text-amber-50" role="alert"><strong>{language === "en" ? "Backblaze download limit reached." : "سنووری داونلۆدی Backblaze پڕبووە."}</strong><span className="mt-1 block text-xs text-amber-100/85">{language === "en" ? "The website cannot bypass this storage limit. Try a file with a Google Drive backup link, or ask the owner to raise the B2 cap." : "وێبسایت ناتوانێت ئەم سنوورەی کۆگا تێپەڕێنێت. فایلێک بە لینکی پاشبنەمای Google Drive تاقی بکەوە، یان لە خاوەن داوا بکە سنووری B2 زیاد بکات."}</span></aside>}

        <section className="gallery-heading">
          <div>{siteSettings.siteSubtitle && <p className="mt-1 text-sm text-white/70">{siteSettings.siteSubtitle}</p>}</div>
          <span className="count-pill">{visibleFiles.length.toLocaleString("ku")}</span>
        </section>

        <section className="glass-panel media-toolbar">
          <InputGroup className="search-field"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput value={query} onChange={event => setQuery(event.target.value)} placeholder={t("search")} aria-label={t("search")} />{query && <InputGroupAddon align="inline-end"><InputGroupButton aria-label={t("clearSearch")} onClick={() => setQuery("")}><X /></InputGroupButton></InputGroupAddon>}</InputGroup>
          <div className="toolbar-bottom-row"><div className="toolbar-filter-group"><span>{language === "en" ? "Type" : "جۆر"}</span><div className="filter-row">{filters.map(filter => <button key={filter.value} onClick={() => setKind(filter.value)} aria-pressed={kind === filter.value} className={`filter-pill ${kind === filter.value ? "active" : ""}`}>{filter.label}</button>)}</div></div><div className="toolbar-view-group"><span>{language === "en" ? "View" : "پیشاندان"}</span><div className="toolbar-view-actions"><div className="gallery-layout-picker" data-sound-control onPointerDown={event => event.stopPropagation()} role="group" aria-label={language === "en" ? "Gallery layout" : "شێوازی پیشاندانی فایلەکان"}>{layoutOptions.map(option => <button key={option.value} type="button" onClick={() => setGalleryLayout(option.value)} aria-pressed={galleryLayout === option.value} className={`gallery-layout-button ${galleryLayout === option.value ? "active" : ""}`} title={option.label} aria-label={option.label}>{option.value === "list" ? <List className="h-3.5 w-3.5" /> : option.shortLabel}</button>)}</div><label className="gallery-sort-picker" data-sound-control onPointerDown={event => event.stopPropagation()}><span className="sr-only">{language === "en" ? "Sort files" : "ڕێکخستن"}</span><select value={gallerySort} onChange={event => setGallerySort(normalizeGallerySort(event.target.value))} aria-label={language === "en" ? "Sort files" : "ڕێکخستنی فایلەکان"}><option value="newest">{language === "en" ? "Newest" : "نوێترین"}</option><option value="oldest">{language === "en" ? "Oldest" : "کۆنترین"}</option></select></label></div></div></div>
        </section>

        <section className="mt-5">
          {filesQuery.isLoading ? <div className="glass-panel empty-state"><Loader2 className="h-6 w-6 animate-spin" /></div>
          : filesQuery.isError ? <div className="glass-panel empty-state">بارکردن سەرکەوتوو نەبوو.</div>
          : visibleFiles.length === 0 ? <div className="glass-panel empty-state"><FolderOpen className="h-9 w-9" /><strong>{files.length ? "هیچ ئەنجامێک نەدۆزرایەوە" : "هێشتا هیچ فایلێک نییە"}</strong></div>
          : <div key={galleryLayout} className={`media-grid gallery-layout ${getGalleryLayoutClass(galleryLayout)}`}>{visibleFiles.map((file, index) => {
            const mediaKind = getMediaKind(file.mimeType);
            const mediaPath = getMediaPreviewPath(file.id);
            const coverPath = file.coverImageUrl ? getMediaPreviewPath(file.id, "cover") : null;
            const previewPath = file.previewVideoUrl ? getMediaPreviewPath(file.id, "preview") : null;
            const expiration = getExpirationCardText(file.expiresAt, nowMs, language);
            const { showPrimaryDownload: showIpaAction, showDirectDownload: showDirectAction } = getDownloadActionVisibility(file.downloadActionMode, file.isExternalSource, Boolean(file.directDownloadUrl));
            const showCopyAction = shouldShowCopyAction(file.showCopyLink, siteSettings.showCopyLinksByDefault);
            const primaryActionLabel = mediaKind === "file" ? "دابەزاندن iPA" : (language === "en" ? "Download file" : "دابەزاندنی فایل");
            const visualIsInert = mediaKind === "image" && file.downloadActionMode === "none";
            return <article key={file.id} className="media-card tilt-card" onPointerMove={updateCardTilt} onPointerLeave={resetCardTilt} onPointerUp={resetCardTilt}><span className="file-order" aria-label={`${t("fileNumber")} ${index + 1}`}>{(index + 1).toLocaleString(language === "en" ? "en-US" : "ckb-IQ-u-nu-arab")}</span>
              <button type="button" disabled={visualIsInert} onClick={() => { if (mediaKind === "video") setMediaModalFile(file); else if (file.downloadActionMode !== "none") void startProgressDownload(file); }} className="media-visual" aria-label={mediaKind === "video" ? (language === "en" ? `View ${file.name}` : `${file.name} پیشان بدە`) : visualIsInert ? file.name : t("downloadFile").replace("{name}", file.name)}>
                {mediaKind === "image" ? <img src={mediaPath} alt={file.name} className="media-image" /> : mediaKind === "video" ? <><video src={mediaPath} poster={coverPath ?? undefined} muted playsInline preload="metadata" className="video-preview" /><span className="play-mark"><Play className="h-5 w-5" /></span></> : coverPath ? <img src={coverPath} alt={`${t("coverFor")} ${file.name}`} className="media-image" /> : <span className="missing-cover"><FileArchive className="h-8 w-8" /></span>}
                <span className="media-badge">{mediaKind === "image" ? <ImageIcon className="h-3.5 w-3.5" /> : mediaKind === "video" ? <Video className="h-3.5 w-3.5" /> : <FileArchive className="h-3.5 w-3.5" />}{kindLabel(mediaKind, language)}</span>
              </button>
              <div className="media-content"><h2 title={file.name}>{file.name}</h2><p>{formatBytes(file.fileSize, language)}</p>{file.previewVideoUrl && <section className="file-preview" aria-label={t("previewVideo")} onPointerDown={event => event.stopPropagation()}><button type="button" className="file-preview-toggle" onClick={() => setPreviewModalFile(file)} aria-haspopup="dialog"><Video className="h-3.5 w-3.5" />{language === "en" ? "Video information" : "زانیاری ڤیدیۆ"}<span>+</span></button></section>}{file.note && <p className="file-note">{file.note}</p>}{file.keyInfo && <div className="file-key-info" onPointerDown={event => event.stopPropagation()}>{file.keyInfoLabel && <div className="file-key-heading"><span className="file-key-label">{file.keyInfoLabel}</span></div>}<div className="file-key-value"><code title={file.keyInfo} dir="ltr">{file.keyInfo}</code><button type="button" className="file-key-copy" onClick={() => void copyKeyInfo(file)} aria-label={language === "en" ? "Copy key information" : "کۆپی‌کردنی زانیاری کلیل"}>{copiedKeyId === file.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}</button></div></div>}<p className="file-timestamp">{t("published")}: {formatFullDateTime(file.uploadedAt, language)}</p>{expiration && <div className="file-expiration"><Clock3 className="h-4 w-4" /><div><strong>{file.expirationLabel || (language === "en" ? "Expires in" : "کاتی ماوە بۆ بەسەرچوون")}</strong><b>{expiration.remaining}</b><span>{expiration.exact}</span></div></div>}<div className="card-action-row">{showIpaAction && <Button className="action-button" size="sm" onClick={() => void startProgressDownload(file)}><Download className="h-4 w-4" /><span className="card-action-label">{primaryActionLabel}</span></Button>}{showDirectAction && <Button variant="outline" size="sm" className="direct-download-button" onClick={() => startDirectDownload(file)}><HardDriveDownload className="h-4 w-4" /><span className="card-action-label">{t("directDownload")}</span></Button>}{showCopyAction && <Button variant="ghost" size="icon" className="icon-action" onClick={() => copyShareLink(file)} aria-label={t("copyLink")}>{copiedId === file.id ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}</Button>}</div></div>
            </article>;
          })}</div>}
        </section>
      </div>

      {previewModalFile?.previewVideoUrl && <div className="preview-modal" role="dialog" aria-modal="true" aria-label={t("previewVideo")} onPointerDown={() => setPreviewModalFile(null)}><div className="preview-modal-panel" onPointerDown={event => event.stopPropagation()}><div className="preview-modal-title"><span>{previewModalFile.name}</span><button type="button" className="preview-modal-close" onClick={() => setPreviewModalFile(null)} aria-label={t("close")}><X className="h-4 w-4" /></button></div><PreviewVideoPlayer src={getMediaPreviewPath(previewModalFile.id, "preview")} poster={previewModalFile.coverImageUrl ? getMediaPreviewPath(previewModalFile.id, "cover") : undefined} label={t("previewVideo")} language={language} /></div></div>}
      {mediaModalFile && <div className="preview-modal" role="dialog" aria-modal="true" aria-label={language === "en" ? "View video" : "پیشاندانی ڤیدیۆ"} onPointerDown={() => setMediaModalFile(null)}><div className="preview-modal-panel" onPointerDown={event => event.stopPropagation()}><div className="preview-modal-title"><span>{mediaModalFile.name}</span><button type="button" className="preview-modal-close" onClick={() => setMediaModalFile(null)} aria-label={t("close")}><X className="h-4 w-4" /></button></div><PreviewVideoPlayer src={getMediaPreviewPath(mediaModalFile.id)} poster={mediaModalFile.coverImageUrl ? getMediaPreviewPath(mediaModalFile.id, "cover") : undefined} label={language === "en" ? "Video" : "ڤیدیۆ"} language={language} /></div></div>}

      {download && <aside className="download-top-status" aria-live="polite"><div className="download-top-copy"><strong>{download.status === "complete" ? t("downloadCompleted") : download.status === "fallback" ? (language === "en" ? "System download is in progress" : "داونلۆدی سیستەم بەردەوامە") : t("downloading")}</strong><span>{download.fileName}</span></div><button onClick={closeOrCancelDownload} className="icon-action" aria-label={isCancellableDownload(download.status) ? "ڕاگرتنی دابەزاندن" : t("close")}><X className="h-4 w-4" /></button><div className="download-top-meter">{download.status === "fallback" ? <div className="browser-download-state"><span>{language === "en" ? "Your iPhone is saving this large file through the secure website route." : "ئایفۆنەکەت ئەم فایلە گەورەیە لە ڕێڕەوی پارێزراوی وێبسایتەکەوە پاشەکەوت دەکات."}</span><div className="browser-progress-rail" aria-label={language === "en" ? "Device-managed download continues" : "داونلۆدی بەڕێوەبردراوی ئامێر بەردەوامە"}><i /></div></div> : <><Progress value={progress} className="h-1.5 flex-1" /><b>{download.status === "preparing" && download.receivedBytes === 0 ? "—" : `${progress}%`}</b></>}</div>{isCancellableDownload(download.status) && <button type="button" className="download-cancel-action" onClick={closeOrCancelDownload}>ڕاگرتنی دابەزاندن</button>}<div className="download-top-details">{download.status === "fallback" ? <><span>{language === "en" ? "File size" : "قەبارەی فایل"}: {download.totalBytes ? formatBytes(download.totalBytes, language) : "—"}</span><span>{language === "en" ? "Elapsed" : "کاتی بەسەرچوو"}: {formatDuration(download.elapsedSeconds, language)}</span><strong>{language === "en" ? "iPhone controls this large transfer" : "ئایفۆن ئەم گواستنەوە گەورەیە بەڕێوەدەبات"}</strong><span>{language === "en" ? "iOS does not expose live percentage or speed to an Add-to-Home-Screen app." : "iOS لە Add to Home Screen سەدا و خێراییی ڕاستەقینە بە ئەپەکە نیشان نادات."}</span></> : <><span>{language === "en" ? "This file is downloading" : "ئەم فایلە ئێستا دادەبەزێت"}: {download.fileName}</span><span>{formatBytes(download.receivedBytes, language)} / {download.totalBytes ? formatBytes(download.totalBytes, language) : "—"}</span><strong>{t("speed")}: {downloadSpeed ? `${formatBytes(downloadSpeed, language)}/${language === "en" ? "s" : "چرکە"}` : "—"}</strong><span>{t("elapsed")}: {formatDuration(download.elapsedSeconds, language)}</span><span>{t("remaining")}: {formatDuration(download.remainingSeconds, language)}</span></>}</div></aside>}
    </main>
  );
}
