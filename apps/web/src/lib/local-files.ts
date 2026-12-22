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

const store = new Map<string, LocalMediaEntry>();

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
  const id = crypto.randomUUID();
  const objectUrl = URL.createObjectURL(file);

  const type = file.type.startsWith("audio/")
    ? "audio"
    : file.type.startsWith("image/")
      ? "image"
      : "video";

  const entry: LocalMediaEntry = {
    id,
    file,
    objectUrl,
    type,
    name: file.name,
    sizeMb: file.size / 1_048_576,
  };

  // Get duration for audio/video
  await new Promise<void>((resolve) => {
    const el = document.createElement(type === "audio" ? "audio" : "video");
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      entry.duration = el.duration;
      resolve();
    };
    el.onerror = () => resolve();
    el.src = objectUrl;
  });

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
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.preload = "metadata";
    video.src = url;
    video.addEventListener("loadedmetadata", () => {
      video.currentTime = Math.min(1, video.duration * 0.1);
    });
    video.addEventListener("seeked", () => {
      const canvas = document.createElement("canvas");
      canvas.width = 160;
      canvas.height = 90;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(undefined);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.7));
    });
    video.onerror = () => resolve(undefined);
  });
}
