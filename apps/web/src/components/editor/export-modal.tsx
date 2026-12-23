"use client";

import { useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { Download, Loader2, CheckCircle, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Progress } from "@/components/ui/card";
import { useEditorStore } from "@/store/editor-store";
import { apiClient } from "@/lib/api-client";
import { projectsApi } from "@/lib/api/projects";
import { getLocalFile } from "@/lib/local-files";
import { cn } from "@/lib/utils";
import type { LocalAudio, LocalClip } from "@/store/editor-store";

const PLATFORMS = [
  { id: "tiktok", label: "TikTok", desc: "1080×1920 · 30 fps", emoji: "🎵", width: 1080, height: 1920, fps: 30 },
  { id: "reels", label: "Reels", desc: "1080×1920 · 30 fps", emoji: "📱", width: 1080, height: 1920, fps: 30 },
  { id: "shorts", label: "Shorts", desc: "1080×1920 · 60 fps", emoji: "▶️", width: 1080, height: 1920, fps: 60 },
  { id: "custom", label: "Custom", desc: "1920×1080 · 30 fps", emoji: "🎬", width: 1920, height: 1080, fps: 30 },
] as const;

const QUALITY_OPTIONS = [
  { id: "draft", label: "Draft", desc: "Fast preview — lower quality" },
  { id: "standard", label: "Standard", desc: "Best for publishing" },
  { id: "high", label: "High", desc: "Maximum quality — slower" },
] as const;

const SHARE_PLATFORMS = [
  { id: "tiktok", label: "TikTok", emoji: "🎵", color: "from-pink-600 to-red-500", url: "https://www.tiktok.com/upload" },
  { id: "instagram", label: "Instagram", emoji: "📸", color: "from-purple-600 to-pink-500", url: "https://www.instagram.com/" },
  { id: "youtube", label: "YouTube Shorts", emoji: "▶️", color: "from-red-600 to-red-700", url: "https://studio.youtube.com/" },
  { id: "twitter", label: "X / Twitter", emoji: "🐦", color: "from-sky-500 to-blue-600", url: "https://twitter.com/compose/tweet" },
] as const;

interface ExportModalProps {
  projectId: string;
  isOpen: boolean;
  onClose: () => void;
  localAudio?: LocalAudio | null;
  localClips?: LocalClip[];
  onExportDone?: (url: string) => void;
}

async function resolveFile(id: string, name: string, objectUrl: string, fallbackType: string): Promise<File> {
  const cached = getLocalFile(id);
  if (cached?.file) return cached.file;
  const blob = await fetch(objectUrl).then((r) => r.blob());
  return new File([blob], name, { type: blob.type || fallbackType });
}

export function ExportModal({ projectId, isOpen, onClose, localAudio, localClips, onExportDone }: ExportModalProps) {
  const { renderConfig, setRenderConfig, activeTemplate } = useEditorStore();
  const [stage, setStage] = useState<"config" | "rendering" | "done">("config");
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState("Preparing render…");
  const [exportedUrl, setExportedUrl] = useState<string | null>(null);
  const cancelledRef = useRef(false);

  // Reset when opened / stop polling on close
  useEffect(() => {
    if (isOpen) {
      cancelledRef.current = false;
      setStage("config");
      setProgress(0);
      setStatusLabel("Preparing render…");
      setExportedUrl(null);
    } else {
      cancelledRef.current = true;
    }
  }, [isOpen]);

  const startExport = async () => {
    if (!localClips || localClips.length === 0) {
      toast.error("Add at least one video or image clip before exporting.");
      return;
    }

    cancelledRef.current = false;
    setStage("rendering");
    setProgress(5);
    setStatusLabel("Checking project media…");

    try {
      // Save active template if selected
      if (activeTemplate) {
        await projectsApi.update(projectId, { templateId: activeTemplate.id }).catch(() => {});
      }

      // Upload only clips/audio that have not yet been uploaded to the backend
      const pendingClips = localClips.filter((clip) => !clip.remoteMediaId);
      const needsAudioUpload = Boolean(localAudio && !localAudio.remoteMediaId);
      const totalUploads = pendingClips.length + (needsAudioUpload ? 1 : 0);
      let uploaded = 0;

      if (totalUploads > 0) {
        setStatusLabel("Uploading media to Rust render server…");
      }

      for (const clip of pendingClips) {
        if (cancelledRef.current) return;
        const file = await resolveFile(
          clip.id,
          clip.name,
          clip.objectUrl,
          clip.type === "image" ? "image/jpeg" : "video/mp4",
        );
        await projectsApi.uploadMedia(projectId, file, clip.type);
        uploaded += 1;
        setProgress(5 + Math.round((uploaded / totalUploads) * 20));
      }

      // Upload audio if present and not yet persisted
      if (localAudio && needsAudioUpload && !cancelledRef.current) {
        const audioFile = localAudio.file
          ? localAudio.file
          : await resolveFile(localAudio.id, localAudio.name, localAudio.objectUrl, "audio/mpeg");
        await projectsApi.uploadMedia(projectId, audioFile, "audio");
        uploaded += 1;
        setProgress(5 + Math.round((uploaded / totalUploads) * 20));
      }

      if (totalUploads === 0) {
        setProgress(25);
      }

      if (cancelledRef.current) return;
      setStatusLabel("Queueing FFmpeg render job…");

      const job = await projectsApi.enqueueRender(projectId, renderConfig);
      let current = job;
      const maxAttempts = 180; // up to ~3 minutes

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (cancelledRef.current) return;
        await new Promise((resolve) => setTimeout(resolve, 1000));
        current = await projectsApi.getRenderJob(job.id);
        setProgress(Math.max(25, current.progress));
        setStatusLabel(
          current.status === "compositing"
            ? "Compositing clips with FFmpeg…"
            : current.status === "encoding"
              ? "Encoding H.264 MP4…"
              : current.status === "queued"
                ? "Waiting in render queue…"
                : current.status === "completed"
                  ? "Render complete!"
                  : current.status === "failed"
                    ? current.errorMessage ?? "Render failed"
                    : `Processing (${current.status})…`,
        );

        if (current.status === "completed") {
          if (!current.outputUrl) {
            throw new Error("Render completed without output URL.");
          }
          const downloadUrl = projectsApi.getDownloadUrl(current.outputUrl);
          setProgress(100);
          setExportedUrl(downloadUrl);
          setStage("done");
          onExportDone?.(downloadUrl);
          toast.success("Export complete! Ready to download MP4.");
          return;
        }

        if (current.status === "failed") {
          throw new Error(current.errorMessage ?? "FFmpeg render failed.");
        }
      }

      throw new Error("Render timed out waiting for completion.");
    } catch (err) {
      const message =
        (err as { response?: { data?: { message?: string } }; message?: string })?.response?.data
          ?.message ??
        (err instanceof Error ? err.message : "Export failed.");
      toast.error(message);
      setStage("config");
      setProgress(0);
    }
  };

  const handleDownload = async () => {
    if (!exportedUrl) return;
    try {
      const response = await apiClient.get<Blob>(exportedUrl, { responseType: "blob" });
      const objectUrl = URL.createObjectURL(response.data);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = `autojj-export-${projectId}.mp4`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      toast.success("Download started!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Download failed.");
    }
  };

  const handleShare = (shareUrl: string, label: string) => {
    window.open(shareUrl, "_blank", "noopener,noreferrer");
    toast.success(`Opening ${label}… upload your downloaded video there.`);
  };

  const selectedPlatform = renderConfig.platform as string;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Export & Share" size="md">
      {stage === "config" && (
        <div className="flex flex-col gap-6">
          {/* Platform */}
          <div>
            <p className="mb-3 text-sm font-semibold text-white/60">Platform</p>
            <div className="grid grid-cols-2 gap-2">
              {PLATFORMS.map((p) => (
                <button
                  key={p.id}
                  onClick={() =>
                    setRenderConfig({
                      platform: p.id,
                      width: p.width,
                      height: p.height,
                      fps: p.fps,
                    })
                  }
                  className={cn(
                    "flex items-center gap-3 rounded-xl border p-3 text-left transition-all",
                    selectedPlatform === p.id
                      ? "border-purple-500 bg-purple-500/10"
                      : "border-white/5 bg-white/[0.02] hover:border-white/10",
                  )}
                >
                  <span className="text-xl">{p.emoji}</span>
                  <div>
                    <p className="text-sm font-medium text-white">{p.label}</p>
                    <p className="text-xs text-white/30">{p.desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Quality */}
          <div>
            <p className="mb-3 text-sm font-semibold text-white/60">Quality</p>
            <div className="flex flex-col gap-2">
              {QUALITY_OPTIONS.map((q) => (
                <button
                  key={q.id}
                  onClick={() => setRenderConfig({ quality: q.id })}
                  className={cn(
                    "flex items-center justify-between rounded-xl border p-3 text-left transition-all",
                    renderConfig.quality === q.id
                      ? "border-purple-500 bg-purple-500/10"
                      : "border-white/5 bg-white/[0.02] hover:border-white/10",
                  )}
                >
                  <div>
                    <p className="text-sm font-medium text-white">{q.label}</p>
                    <p className="text-xs text-white/30">{q.desc}</p>
                  </div>
                  <div
                    className={cn(
                      "h-4 w-4 rounded-full border-2",
                      renderConfig.quality === q.id
                        ? "border-purple-500 bg-purple-500"
                        : "border-white/20",
                    )}
                  />
                </button>
              ))}
            </div>
          </div>

          <Button size="lg" onClick={startExport} className="w-full">
            <Download className="h-4 w-4" /> Export &amp; Render MP4
          </Button>
        </div>
      )}

      {stage === "rendering" && (
        <div className="flex flex-col items-center gap-6 py-8">
          <div className="relative flex h-20 w-20 items-center justify-center">
            <motion.div
              className="absolute inset-0 rounded-full border-2 border-purple-500/20"
              animate={{ rotate: 360 }}
              transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
            />
            <Loader2 className="h-8 w-8 animate-spin text-purple-400" />
          </div>
          <div className="w-full text-center">
            <p className="text-lg font-semibold text-white">{statusLabel}</p>
            <p className="mt-1 text-sm text-white/40">
              {renderConfig.width}×{renderConfig.height} · {renderConfig.fps} fps · {renderConfig.quality}
            </p>
            <div className="mt-4">
              <Progress value={progress} />
              <p className="mt-2 text-xs text-white/30">{progress}%</p>
            </div>
          </div>
        </div>
      )}

      {stage === "done" && (
        <div className="flex flex-col items-center gap-6 py-4">
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 200 }}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-green-500/15"
          >
            <CheckCircle className="h-8 w-8 text-green-400" />
          </motion.div>
          <div className="text-center">
            <p className="text-xl font-bold text-white">Your edit is ready!</p>
            <p className="mt-1 text-sm text-white/40">
              Rendered MP4 ready for download.
            </p>
          </div>

          <Button size="lg" onClick={handleDownload} className="w-full">
            <Download className="h-4 w-4" /> Download MP4
          </Button>

          <div className="w-full">
            <div className="mb-3 flex items-center gap-2">
              <Share2 className="h-3.5 w-3.5 text-white/40" />
              <p className="text-xs font-semibold uppercase tracking-wider text-white/40">
                Share directly to
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {SHARE_PLATFORMS.map((sp) => (
                <button
                  key={sp.id}
                  onClick={() => handleShare(sp.url, sp.label)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl bg-gradient-to-r px-3 py-2.5 text-left text-xs font-semibold text-white transition-all hover:opacity-90 active:scale-[0.98]",
                    sp.color,
                  )}
                >
                  <span className="text-base">{sp.emoji}</span>
                  <span>{sp.label}</span>
                </button>
              ))}
            </div>
          </div>

          <Button variant="ghost" size="sm" onClick={onClose} className="w-full">
            Close
          </Button>
        </div>
      )}
    </Modal>
  );
}
