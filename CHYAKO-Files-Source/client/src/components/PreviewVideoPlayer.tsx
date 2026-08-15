import { Maximize2, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from "lucide-react";
import { useRef, useState } from "react";
import { attemptVideoPlayback, chooseFullscreenStrategy, clampVideoTime } from "@/lib/video-controls";

type PreviewVideoPlayerProps = { src: string; poster?: string; label: string; language: "ckb" | "en" };

export function PreviewVideoPlayer({ src, poster, label, language }: PreviewVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const copy = language === "en" ? { play: "Play", pause: "Pause", mute: "Mute", unmute: "Unmute", back: "Back 10 seconds", forward: "Forward 10 seconds", fullscreen: "Fullscreen" } : { play: "لێدان", pause: "وەستاندن", mute: "بێدەنگکردن", unmute: "کردنەوەی دەنگ", back: "١٠ چرکە دواوە", forward: "١٠ چرکە پێشەوە", fullscreen: "گەورەکردنەوە" };
  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void attemptVideoPlayback(video).then(didStart => {
        if (!didStart) setIsPlaying(false);
      });
    } else video.pause();
  };
  const seek = (delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = clampVideoTime(video.currentTime, video.duration, delta);
  };
  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
  };
  const fullscreen = () => {
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!video) return;
    const strategy = chooseFullscreenStrategy(typeof video.webkitEnterFullscreen === "function", Boolean(video.requestFullscreen || wrapperRef.current?.requestFullscreen));
    if (strategy === "webkit") {
      video.webkitEnterFullscreen?.();
      return;
    }
    if (strategy === "standard") void (video.requestFullscreen?.() ?? wrapperRef.current?.requestFullscreen?.());
  };
  return <div className="preview-player" ref={wrapperRef}>
    <video ref={videoRef} playsInline preload="metadata" poster={poster} src={src} onClick={togglePlayback} onPlay={() => setIsPlaying(true)} onPause={() => setIsPlaying(false)} onEnded={() => setIsPlaying(false)} />
    <div className="preview-player-controls" role="group" aria-label={label}>
      <button type="button" onClick={() => seek(-10)} aria-label={copy.back}><RotateCcw /></button>
      <button type="button" onClick={togglePlayback} aria-label={isPlaying ? copy.pause : copy.play}>{isPlaying ? <Pause /> : <Play />}</button>
      <button type="button" onClick={() => seek(10)} aria-label={copy.forward}><RotateCw /></button>
      <button type="button" onClick={toggleMute} aria-label={isMuted ? copy.unmute : copy.mute}>{isMuted ? <VolumeX /> : <Volume2 />}</button>
      <button type="button" onClick={fullscreen} aria-label={copy.fullscreen}><Maximize2 /></button>
    </div>
  </div>;
}
