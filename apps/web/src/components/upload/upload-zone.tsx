"use client";

import { useCallback, useState } from "react";
import { useDropzone } from "react-dropzone";
import { motion, AnimatePresence } from "framer-motion";
import { Upload, Music, Film, Image, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { uploadMediaFile } from "@/lib/upload";
import type { MediaType, UploadProgress } from "@/types";

interface UploadZoneProps {
  projectId: string;
  accept: "audio" | "video" | "both";
  onUploadComplete?: (mediaFileId: string, type: MediaType) => void;
  className?: string;
}

const ACCEPT_MAP = {
  audio: { "audio/*": [".mp3", ".wav", ".aac", ".flac", ".m4a", ".ogg"] },
  video: { "video/*": [".mp4", ".mov", ".avi", ".webm", ".mkv"] },
  both: {
    "audio/*": [".mp3", ".wav", ".aac", ".flac", ".m4a", ".ogg"],
    "video/*": [".mp4", ".mov", ".avi", ".webm", ".mkv"],
    "image/*": [".jpg", ".jpeg", ".png", ".webp"],
  },
};

function getMediaType(file: File): MediaType {
  if (file.type.startsWith("audio/")) return "audio";
  if (file.type.startsWith("image/")) return "image";
  return "video";
}

export function UploadZone({ projectId, accept, onUploadComplete, className }: UploadZoneProps) {
  const [uploads, setUploads] = useState<UploadProgress[]>([]);

  const updateProgress = useCallback((progress: UploadProgress) => {
    setUploads((prev) => {
      const existing = prev.find((u) => u.fileName === progress.fileName && u.mediaFileId === "");
      if (existing) {
        return prev.map((u) =>
          u.fileName === progress.fileName ? { ...u, ...progress } : u,
        );
      }
      return prev.map((u) =>
        u.mediaFileId === progress.mediaFileId ? { ...u, ...progress } : u,
      );
    });
  }, []);

  const onDrop = useCallback(
    async (acceptedFiles: File[]) => {
      for (const file of acceptedFiles) {
        const mediaType = getMediaType(file);

        // Add placeholder to the upload list
        setUploads((prev) => [
          ...prev,
          { mediaFileId: "", fileName: file.name, progress: 0, status: "getting-url" },
        ]);

        try {
          const mediaFileId = await uploadMediaFile(file, {
            projectId,
            mediaType,
            onProgress: updateProgress,
          });
          onUploadComplete?.(mediaFileId, mediaType);

          // Remove from list after 2s
          setTimeout(() => {
            setUploads((prev) => prev.filter((u) => u.mediaFileId !== mediaFileId));
          }, 2000);
        } catch (err) {
          setUploads((prev) =>
            prev.map((u) =>
              u.fileName === file.name
                ? { ...u, status: "error", error: String(err) }
                : u,
            ),
          );
        }
      }
    },
    [projectId, updateProgress, onUploadComplete],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: ACCEPT_MAP[accept],
    multiple: true,
  });

  return (
    <div className={cn("space-y-3", className)}>
      <div
        {...getRootProps()}
        className={cn(
          "relative cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition-all duration-200",
          isDragActive
            ? "border-purple-500 bg-purple-500/10 shadow-lg shadow-purple-500/20"
            : "border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]",
        )}
      >
        <input {...getInputProps()} />

        <div className="flex flex-col items-center gap-3">
          <div
            className={cn(
              "flex h-14 w-14 items-center justify-center rounded-2xl transition-colors",
              isDragActive ? "bg-purple-500/20 text-purple-400" : "bg-white/5 text-white/40",
            )}
          >
            <Upload className="h-6 w-6" />
          </div>

          <div>
            <p className="font-semibold text-white">
              {isDragActive ? "Drop your files here" : "Upload your media"}
            </p>
            <p className="mt-1 text-sm text-white/40">
              {accept === "audio"
                ? "MP3, WAV, AAC, FLAC — up to 50 MB"
                : accept === "video"
                  ? "MP4, MOV, AVI, WebM — up to 2 GB"
                  : "Videos, audio, or photos"}
            </p>
          </div>

          <div className="flex gap-2">
            {(accept === "both" || accept === "video") && (
              <span className="flex items-center gap-1 rounded-full bg-white/5 px-3 py-1 text-xs text-white/50">
                <Film className="h-3 w-3" /> Video
              </span>
            )}
            {(accept === "both" || accept === "audio") && (
              <span className="flex items-center gap-1 rounded-full bg-white/5 px-3 py-1 text-xs text-white/50">
                <Music className="h-3 w-3" /> Audio
              </span>
            )}
            {accept === "both" && (
              <span className="flex items-center gap-1 rounded-full bg-white/5 px-3 py-1 text-xs text-white/50">
                <Image className="h-3 w-3" /> Photo
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Active uploads */}
      <AnimatePresence>
        {uploads.map((upload) => (
          <motion.div
            key={`${upload.fileName}-${upload.mediaFileId}`}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] p-3"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {upload.status === "uploading" || upload.status === "getting-url" || upload.status === "processing" ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-purple-400" />
                ) : upload.status === "done" ? (
                  <div className="h-4 w-4 shrink-0 rounded-full bg-green-500" />
                ) : (
                  <div className="h-4 w-4 shrink-0 rounded-full bg-red-500" />
                )}
                <span className="truncate text-sm text-white/70">{upload.fileName}</span>
              </div>
              <span className="shrink-0 text-xs text-white/30">
                {upload.status === "done"
                  ? "Done"
                  : upload.status === "error"
                    ? "Failed"
                    : upload.status === "processing"
                      ? "Analyzing…"
                      : `${upload.progress}%`}
              </span>
            </div>
            {upload.status !== "done" && upload.status !== "error" && (
              <div className="h-1 overflow-hidden rounded-full bg-white/10">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-purple-500 to-pink-500"
                  initial={{ width: 0 }}
                  animate={{ width: `${upload.progress}%` }}
                  transition={{ ease: "easeOut" }}
                />
              </div>
            )}
            {upload.error && (
              <p className="mt-1 text-xs text-red-400">{upload.error}</p>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
