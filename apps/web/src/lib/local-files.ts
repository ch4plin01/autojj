/**
 * local-files.ts
 * In-memory store for local File objects and their object URLs.
 * File objects cannot be serialized into Zustand persist, so we keep them here.
 */

export interface LocalMediaEntry {
  id: string;
  file: File;
  /** Object URL — call revokeAll() when editor unmounts */
  objectUrl: string;
  type: "audio" | "video" | "image";
  name: string;
  sizeMb: number;
  /** Duration in seconds — filled after media element loads */
  duration?: number;
  /** For video/image: a canvas-generated thumbnail data-URL */
  thumbnailUrl?: string;
}

const AUDIO_EXT_RE = /\.(mp3|wav|aac|flac|m4a|ogg|opus)$/i;
const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|gif|bmp)$/i;
const METADATA_TIMEOUT_MS = 4000;

const store = new Map<string, LocalMediaEntry>();

/** Generate a UUID that works in both HTTPS secure contexts and plain HTTP LAN origins. */
export function generateClientId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return cryptoObj.randomUUID();
  }
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  const timeHex = Date.now().toString(16).padStart(12, "0").slice(-12);
  const randHex = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, "0");
  return `${randHex()}${randHex()}-${randHex()}-4${randHex().slice(1)}-8${randHex().slice(1)}-${timeHex}`;
}

/** Infer media type from MIME type first, falling back to file extension. */
export function inferMediaType(file: Pick<File, "type" | "name">): "audio" | "video" | "image" {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (AUDIO_EXT_RE.test(file.name)) return "audio";
  if (IMAGE_EXT_RE.test(file.name)) return "image";
  return "video";
}

export function addLocalFile(entry: LocalMediaEntry): void {
  store.set(entry.id, entry);
}

export function getLocalFile(id: string): LocalMediaEntry | undefined {
  return store.get(id);
}

export function removeLocalFile(id: string): void {
  const entry = store.get(id);
  if (entry) URL.revokeObjectURL(entry.objectUrl);
  store.delete(id);
}

export function getAllLocalFiles(): LocalMediaEntry[] {
  return [...store.values()];
}

export function revokeAll(): void {
  for (const entry of store.values()) {
    URL.revokeObjectURL(entry.objectUrl);
  }
  store.clear();
}

/** Create a LocalMediaEntry from a File, generate objectUrl and thumbnail */
export async function createLocalEntry(file: File): Promise<LocalMediaEntry> {
  const id = generateClientId();
  const objectUrl = URL.createObjectURL(file);
  const type = inferMediaType(file);

  const entry: LocalMediaEntry = {
    id,
    file,
    objectUrl,
    type,
    name: file.name,
    sizeMb: file.size / 1_048_576,
  };

  // Get duration for audio/video only (never probe images with <video>)
  if (type === "audio" || type === "video") {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve();
      };
      const timer = window.setTimeout(done, METADATA_TIMEOUT_MS);
      const el = document.createElement(type);
      el.preload = "metadata";
      el.onloadedmetadata = () => {
        if (Number.isFinite(el.duration) && el.duration > 0) {
          entry.duration = el.duration;
        }
        done();
      };
      el.onerror = done;
      el.src = objectUrl;
    });
  }

  // Generate thumbnail for video; use objectUrl directly for image
  if (type === "video") {
    entry.thumbnailUrl = await captureVideoThumbnail(objectUrl);
  } else if (type === "image") {
    entry.thumbnailUrl = objectUrl;
  }

  addLocalFile(entry);
  return entry;
}

async function captureVideoThumbnail(url: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result: string | undefined) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => done(undefined), METADATA_TIMEOUT_MS);
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.preload = "metadata";
    video.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        try {
          video.currentTime = Math.min(1, video.duration * 0.1);
        } catch {
          done(undefined);
        }
      } else {
        done(undefined);
      }
    });
    video.addEventListener("seeked", () => {
      const canvas = document.createElement("canvas");
      canvas.width = 160;
      canvas.height = 90;
      const ctx = canvas.getContext("2d");
      if (!ctx) return done(undefined);
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        done(canvas.toDataURL("image/jpeg", 0.7));
      } catch {
        done(undefined);
      }
    });
    video.onerror = () => done(undefined);
    video.src = url;
  });
}
