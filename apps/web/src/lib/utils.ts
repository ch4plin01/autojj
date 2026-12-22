import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 100);
  return `${mins}:${secs.toString().padStart(2, "0")}.${ms.toString().padStart(2, "0")}`;
}

export function formatFileSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }
  return `${size.toFixed(1)} ${units[unitIndex]}`;
}

export function beatsToTimestamps(beats: number[]): number[] {
  return beats;
}

/** Given BPM, compute beat interval in seconds */
export function bpmToInterval(bpm: number): number {
  return 60 / bpm;
}

/** Snap a time value to the nearest beat */
export function snapToBeat(time: number, beats: number[]): number {
  if (beats.length === 0) return time;
  return beats.reduce((prev, curr) =>
    Math.abs(curr - time) < Math.abs(prev - time) ? curr : prev,
  );
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Generate a platform-specific render config */
export function getPlatformConfig(platform: "tiktok" | "reels" | "shorts" | "custom") {
  const configs = {
    tiktok: { width: 1080, height: 1920, fps: 30 },
    reels: { width: 1080, height: 1920, fps: 30 },
    shorts: { width: 1080, height: 1920, fps: 60 },
    custom: { width: 1920, height: 1080, fps: 30 },
  };
  return configs[platform];
}
