"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import {
  Play, Pause, ZoomIn, ZoomOut, Magnet, Music, Upload, Layers, Sliders,
  Download, Save, ArrowLeft, Loader2, Film, Image as ImageIcon, Scissors,
  Trash2, RefreshCw, CheckCircle, Wand2, ChevronRight, X,
} from "lucide-react";
import { toast } from "sonner";
import { useDropzone } from "react-dropzone";
import { Button } from "@/components/ui/button";
import { Waveform } from "@/components/editor/waveform";
import { Timeline } from "@/components/editor/timeline";
import { TemplatePanel } from "@/components/editor/template-panel";
import { ClipInspectorPanel } from "@/components/editor/clip-inspector";
import { ExportModal } from "@/components/editor/export-modal";
import { AudioTrimModal } from "@/components/editor/audio-trim-modal";
import { useEditorStore, type LocalAudio, type LocalClip } from "@/store/editor-store";
import { projectsApi } from "@/lib/api/projects";
import { cn } from "@/lib/utils";
import { analyzeBeat } from "@/lib/beat-analyzer";
import { createLocalEntry, getLocalFile } from "@/lib/local-files";
import type { BeatAnalysis, Template } from "@/types";

// ── Inline Sparkles icon ────────────────────────────────────────────────────
function Sparkles({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round"
        d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
    </svg>
  );
}

const SIDEBAR_TABS = [
  { id: "upload", label: "Upload", icon: Upload },
  { id: "media", label: "Media", icon: Layers },
  { id: "templates", label: "Templates", icon: Sparkles },
] as const;
type SidebarTab = (typeof SIDEBAR_TABS)[number]["id"];

// ══════════════════════════════════════════════════════════════════════════════
// Main Editor Page
// ══════════════════════════════════════════════════════════════════════════════
export default function EditorPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;

  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("upload");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isUploadingAudio, setIsUploadingAudio] = useState(false);
  const [isUploadingClips, setIsUploadingClips] = useState(false);
  const [trimModal, setTrimModal] = useState<{
    url: string;
    name: string;
    entry: Awaited<ReturnType<typeof createLocalEntry>>;
    remoteMediaId?: string;
  } | null>(null);
  const playerRef = useRef<HTMLDivElement>(null);

  const {
    beatAnalysis, zoomLevel: zoom, setZoomLevel: setZoom, snapToBeats,
    toggleSnapToBeats: toggleSnap,
    editorStep, localAudio, localClips, setBeatAnalysis,
    setEditorStep, setLocalAudio, setLocalClips, addLocalClip, removeLocalClip,
    replaceLocalClip, activeTemplate, setExportedVideoUrl,
  } = useEditorStore();

  // Map localClips → TimelineClip shape for the Timeline component
  const timelineClips = useMemo(() =>
    localClips.map((c, i) => ({
      id: c.id,
      mediaFileId: c.id,
      mediaFile: {
        id: c.id, projectId, type: (c.type === "video" ? "video" : "image") as "video" | "image",
        fileName: c.name, fileSize: 0, mimeType: c.type === "video" ? "video/mp4" : "image/jpeg",
        storageKey: "", publicUrl: c.objectUrl,
        durationSeconds: c.duration ?? null, width: null, height: null,
        fps: null, thumbnailUrl: c.thumbnailUrl ?? null, sceneScore: null,
        uploadedAt: new Date().toISOString(),
      },
      trackIndex: 0,
      startTime: localClips.slice(0, i).reduce((s, x) => s + (x.duration ?? 3), 0),
      endTime: localClips.slice(0, i + 1).reduce((s, x) => s + (x.duration ?? 3), 0),
      clipInPoint: 0, clipOutPoint: c.duration ?? 3,
      speed: 1, transitionIn: null, transitionOut: null, effects: [], cameraMotion: null,
    })),
  [localClips, projectId]);

  const { data: project, isLoading, error } = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => projectsApi.get(projectId),
    enabled: !!projectId,
    retry: false,
  });

  const { data: templates = [] } = useQuery<Template[]>({
    queryKey: ["templates"],
    queryFn: () => projectsApi.listTemplates(),
  });

  // Reset editor media when projectId changes and hydrate persisted media from Rust API
  useEffect(() => {
    let active = true;
    setEditorStep("media");
    setLocalAudio(null);
    setLocalClips([]);

    if (!projectId) return;
    projectsApi
      .listMedia(projectId)
      .then(async (items) => {
        if (!active || !Array.isArray(items) || items.length === 0) return;

        const hydratedClips: LocalClip[] = [];
        let hydratedAudio: LocalAudio | null = null;

        for (const item of items) {
          let objectUrl = "";
          try {
            objectUrl = await projectsApi.fetchMediaBlobUrl(item.id);
          } catch {
            objectUrl = "";
          }
          if (!active) return;

          if (item.type === "audio" && !hydratedAudio) {
            hydratedAudio = {
              id: item.id,
              remoteMediaId: item.id,
              name: item.fileName,
              objectUrl,
              duration: item.durationSeconds ?? 0,
            };
          } else if (item.type === "video" || item.type === "image") {
            hydratedClips.push({
              id: item.id,
              remoteMediaId: item.id,
              name: item.fileName,
              objectUrl,
              type: item.type === "image" ? "image" : "video",
              duration: item.durationSeconds ?? undefined,
              thumbnailUrl: item.type === "image" && objectUrl ? objectUrl : undefined,
            });
          }
        }

        if (!active) return;
        if (hydratedAudio) setLocalAudio(hydratedAudio);
        if (hydratedClips.length > 0) setLocalClips(hydratedClips);
      })
      .catch(() => {
        // Ignore hydration errors on initial load (e.g. unauthenticated / 404 handled by project query)
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Hydrate persisted beat analysis when project loads
  useEffect(() => {
    if (project?.beatAnalysis) {
      setBeatAnalysis(project.beatAnalysis);
    }
  }, [project?.beatAnalysis, setBeatAnalysis]);

  // ── File drop handlers (persist immediately to Rust API) ────────────────
  const handleAudioDrop = useCallback(async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setIsUploadingAudio(true);
    try {
      const entry = await createLocalEntry(file);
      const uploaded = await projectsApi.uploadMedia(projectId, file, "audio");
      const duration = entry.duration ?? uploaded.durationSeconds ?? 0;
      const entryWithDur = { ...entry, duration };
      setTrimModal({
        url: entry.objectUrl,
        name: entry.name,
        entry: entryWithDur,
        remoteMediaId: uploaded.id,
      });
      toast.success("Audio uploaded!");
    } catch (err) {
      const message =
        (err as { response?: { data?: { message?: string } }; message?: string })?.response?.data
          ?.message ??
        (err instanceof Error ? err.message : "Audio upload failed.");
      toast.error(message);
    } finally {
      setIsUploadingAudio(false);
    }
  }, [projectId]);

  const handleClipsDrop = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    setIsUploadingClips(true);
    let successCount = 0;
    try {
      for (const file of files) {
        const entry = await createLocalEntry(file);
        const mediaType = entry.type === "image" ? "image" : "video";
        const uploaded = await projectsApi.uploadMedia(projectId, file, mediaType);
        addLocalClip({
          id: entry.id,
          remoteMediaId: uploaded.id,
          name: entry.name,
          objectUrl: entry.objectUrl,
          type: mediaType,
          duration: entry.duration ?? uploaded.durationSeconds ?? undefined,
          thumbnailUrl: entry.thumbnailUrl,
        });
        successCount += 1;
      }
      if (successCount > 0) {
        toast.success(`Uploaded ${successCount} clip${successCount > 1 ? "s" : ""}`);
      }
    } catch (err) {
      const message =
        (err as { response?: { data?: { message?: string } }; message?: string })?.response?.data
          ?.message ??
        (err instanceof Error ? err.message : "Clip upload failed.");
      toast.error(message);
    } finally {
      setIsUploadingClips(false);
    }
  }, [projectId, addLocalClip]);

  // ── Beat Analysis (Rust DSP first, browser Web Audio fallback) ───────────
  const runAnalysis = useCallback(async () => {
    if (!localAudio) return;
    setEditorStep("analyzing");
    try {
      const cached = getLocalFile(localAudio.id);
      const audioFile =
        localAudio.file ??
        cached?.file ??
        (localAudio.objectUrl
          ? await fetch(localAudio.objectUrl)
              .then((r) => r.blob())
              .then((b) => new File([b], localAudio.name, { type: b.type || "audio/wav" }))
          : null);

      if (!audioFile) {
        throw new Error("Audio file unavailable for analysis");
      }

      let analysis: BeatAnalysis;
      try {
        analysis = await projectsApi.analyzeBeat(projectId, audioFile);
      } catch {
        const result = await analyzeBeat(audioFile, {
          trimStart: localAudio.trimStart,
          trimEnd: localAudio.trimEnd,
        });
        analysis = {
          bpm: result.bpm,
          beats: result.beats,
          chorus: result.chorus,
          bassDrops: result.bassDrops,
          intensity: [],
          genre: result.genre,
          durationSeconds: result.durationSeconds,
        };
      }

      setBeatAnalysis(analysis);
      setLocalAudio({ ...localAudio, bpm: analysis.bpm, genre: analysis.genre });
      setEditorStep("template");
    } catch {
      toast.error("Beat analysis failed — using default BPM");
      setEditorStep("template");
    }
  }, [projectId, localAudio, setEditorStep, setBeatAnalysis, setLocalAudio]);

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0a0a0f]">
        <Loader2 className="h-8 w-8 animate-spin text-purple-400" />
      </div>
    );
  }

  if (!project) {
    const status = (error as { response?: { status?: number } })?.response?.status;
    const hasToken = typeof window !== "undefined" && !!localStorage.getItem("autojj_access_token");
    // A 404 while the user appears to be logged in usually means a stale token (userId mismatch)
    const likelyAuthIssue = status === 401 || (status === 404 && hasToken);

    const handleReLogin = () => {
      localStorage.removeItem("autojj_access_token");
      localStorage.removeItem("autojj_refresh_token");
      router.push("/login");
    };

    return (
      <div className="flex h-screen items-center justify-center bg-[#0a0a0f]">
        <div className="text-center max-w-sm px-6">
          <Film className="mx-auto mb-4 h-12 w-12 text-white/10" />
          <p className="text-lg font-semibold text-white">
            {likelyAuthIssue ? "Session expired" : "Project not found"}
          </p>
          <p className="mt-1 text-sm text-white/30">
            {likelyAuthIssue
              ? "Your session may be outdated. Please log in again to continue."
              : "This project doesn't exist or was deleted."}
          </p>
          <div className="mt-4 flex flex-col gap-2 items-center">
            <Button onClick={handleReLogin}>
              Log in again
            </Button>
            <Button variant="ghost" onClick={() => router.push("/dashboard")}>
              Go to dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ── Step-based wizard overlay ──────────────────────────────────────────
  const showWizard = editorStep !== "editing";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0a0a0f] text-white">
      {/* Top Navbar */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/5 px-4">
        <Button variant="ghost" size="icon" onClick={() => router.push("/dashboard")} className="mr-1">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-sm font-semibold text-white">{project.title}</h1>
          {beatAnalysis && (
            <p className="text-xs text-white/30">
              {beatAnalysis.bpm.toFixed(1)} BPM · {beatAnalysis.beats.length} beats · {beatAnalysis.genre}
            </p>
          )}
        </div>
        {editorStep === "editing" && (
          <>
            <Button variant="ghost" size="sm" onClick={() => toast.success("Project saved!")}>
              <Save className="h-4 w-4" /> Save
            </Button>
            <Button size="sm" onClick={() => setIsExportOpen(true)}>
              <Download className="h-4 w-4" /> Export
            </Button>
          </>
        )}
        {showWizard && (
          <button
            onClick={() => setEditorStep("editing")}
            className="text-xs text-white/20 hover:text-white/50 transition-colors"
          >
            Skip setup →
          </button>
        )}
      </header>

      {/* ── Wizard Overlay ───────────────────────────────────────────────── */}
      <AnimatePresence mode="wait">
        {showWizard && (
          <motion.div
            key={editorStep}
            className="absolute inset-x-0 bottom-0 top-14 z-20 flex items-center justify-center bg-[#0a0a0f]/95 backdrop-blur-sm"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.3 }}
          >
            {editorStep === "media" && (
              <MediaSetupStep
                localAudio={localAudio}
                localClips={localClips}
                isUploadingAudio={isUploadingAudio}
                isUploadingClips={isUploadingClips}
                onAudioDrop={handleAudioDrop}
                onClipsDrop={handleClipsDrop}
                onRemoveClip={removeLocalClip}
                onReplaceAudio={() => setLocalAudio(null)}
                onTrimAudio={() => {
                  if (!localAudio) return;
                  const cached = getLocalFile(localAudio.id);
                  const entry = cached ?? {
                    id: localAudio.id,
                    file: localAudio.file ?? new File([], localAudio.name, { type: "audio/mpeg" }),
                    name: localAudio.name,
                    objectUrl: localAudio.objectUrl,
                    duration: localAudio.duration,
                    type: "audio" as const,
                    sizeMb: 0,
                    thumbnailUrl: undefined,
                  };
                  setTrimModal({
                    url: localAudio.objectUrl,
                    name: localAudio.name,
                    entry,
                    remoteMediaId: localAudio.remoteMediaId,
                  });
                }}
                onNext={localAudio ? runAnalysis : undefined}
              />
            )}
            {editorStep === "analyzing" && <AnalyzingStep />}
            {editorStep === "template" && (
              <TemplateStep
                templates={templates}
                beatAnalysis={beatAnalysis}
                onNext={() => setEditorStep("editing")}
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Main Editor (visible behind wizard, interactive when step=editing) */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left sidebar */}
        <aside className="flex w-64 shrink-0 flex-col border-r border-white/5">
          <div className="flex border-b border-white/5">
            {SIDEBAR_TABS.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setSidebarTab(tab.id)}
                  className={cn(
                    "flex flex-1 flex-col items-center gap-1 py-3 text-[10px] font-medium transition-colors",
                    sidebarTab === tab.id
                      ? "border-b-2 border-purple-500 text-purple-400"
                      : "text-white/30 hover:text-white/60",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto">
            {sidebarTab === "upload" && (
              <UploadSidebarTab
                onAudioDrop={handleAudioDrop}
                onClipsDrop={handleClipsDrop}
              />
            )}
            {sidebarTab === "media" && (
              <MediaLibraryTab
                projectId={projectId}
                localAudio={localAudio}
                localClips={localClips}
                onRemoveClip={removeLocalClip}
                onReplaceClip={replaceLocalClip}
              />
            )}
            {sidebarTab === "templates" && <TemplatePanel templates={templates} />}
          </div>
        </aside>

        {/* Center */}
        <main className="flex flex-1 flex-col overflow-hidden">
          {/* Preview area */}
          <div className="relative flex flex-1 items-center justify-center bg-[#070709] overflow-hidden">
            <div
              ref={playerRef}
              className="relative overflow-hidden rounded-xl bg-black shadow-2xl"
              style={{ aspectRatio: "9/16", height: "min(100%, calc(100vh - 280px))", maxHeight: "520px" }}
            >
              {/* Video preview — show clips if available, else audio-only player */}
              {localClips.length > 0 ? (
                <VideoPreview
                  clips={localClips}
                  audioUrl={localAudio?.objectUrl}
                  isPlaying={isPlaying}
                  onToggle={() => setIsPlaying((v) => !v)}
                  activeTemplate={activeTemplate}
                  beatAnalysis={beatAnalysis}
                />
              ) : localAudio ? (
                <div className="flex flex-col items-center gap-4 text-center p-6">
                  <motion.button
                    title={isPlaying ? "Pause" : "Play"}
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => setIsPlaying((v) => !v)}
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-purple-600/80 shadow-lg shadow-purple-500/30"
                  >
                    {isPlaying ? <Pause className="h-7 w-7 fill-white text-white" /> : <Play className="h-7 w-7 fill-white text-white" />}
                  </motion.button>
                  <p className="text-xs text-purple-300 font-medium">{localAudio.name}</p>
                  <p className="text-xs text-white/20">Add video clips to see preview</p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 text-center p-6">
                  <Film className="h-10 w-10 text-white/10" />
                  <p className="text-sm text-white/20">Add music & clips to preview</p>
                </div>
              )}
            </div>
          </div>

          {/* Waveform */}
          {localAudio && (
            <div className="h-20 shrink-0 border-t border-white/5">
              <Waveform audioUrl={localAudio.objectUrl} beatAnalysis={beatAnalysis} height={80} isPlaying={isPlaying} />
            </div>
          )}

          {/* Timeline toolbar */}
          <TimelineToolbar
            isPlaying={isPlaying}
            onTogglePlay={() => setIsPlaying((v) => !v)}
            zoom={zoom}
            onZoom={setZoom}
            snapToBeats={snapToBeats}
            onToggleSnap={toggleSnap}
            bpm={beatAnalysis?.bpm}
          />

          {/* Timeline */}
          <div className="h-48 shrink-0 border-t border-white/5">
            <Timeline
              projectId={projectId}
              clips={timelineClips}
              duration={beatAnalysis?.durationSeconds ?? 0}
              beatAnalysis={beatAnalysis}
            />
          </div>
        </main>

        {/* Right inspector */}
        <aside className="flex w-60 shrink-0 flex-col border-l border-white/5">
          <div className="flex h-10 items-center gap-2 border-b border-white/5 px-4">
            <Sliders className="h-4 w-4 text-white/30" />
            <p className="text-xs font-semibold uppercase tracking-wider text-white/30">Inspector</p>
          </div>
          <ClipInspectorPanel />
        </aside>
      </div>

      <AudioTrimModal
        isOpen={!!trimModal}
        audioUrl={trimModal?.url ?? ""}
        audioName={trimModal?.name ?? ""}
        onClose={() => setTrimModal(null)}
        onConfirm={(trimStart, trimEnd) => {
          if (!trimModal) return;
          const { entry, remoteMediaId } = trimModal;
          setLocalAudio({
            id: entry.id,
            remoteMediaId,
            name: entry.name,
            objectUrl: entry.objectUrl,
            duration: entry.duration ?? 0,
            file: entry.file,
            trimStart,
            trimEnd,
          });
          setTrimModal(null);
          toast.success(`🎵 Audio trimmed: ${fmt(trimStart)} → ${fmt(trimEnd)}`);
        }}
      />
      <ExportModal
        projectId={projectId}
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        localAudio={localAudio}
        localClips={localClips}
        onExportDone={(url) => {
          setExportedVideoUrl(url);
        }}
      />
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Step 1 — Media Setup
// ══════════════════════════════════════════════════════════════════════════════
function MediaSetupStep({
  localAudio,
  localClips,
  isUploadingAudio,
  isUploadingClips,
  onAudioDrop,
  onClipsDrop,
  onRemoveClip,
  onReplaceAudio,
  onTrimAudio,
  onNext,
}: {
  localAudio: LocalAudio | null;
  localClips: LocalClip[];
  isUploadingAudio: boolean;
  isUploadingClips: boolean;
  onAudioDrop: (files: File[]) => void;
  onClipsDrop: (files: File[]) => void;
  onRemoveClip: (id: string) => void;
  onReplaceAudio: () => void;
  onTrimAudio: () => void;
  onNext?: () => void;
}) {
  const audioDropzone = useDropzone({
    onDrop: onAudioDrop,
    accept: { "audio/*": [".mp3", ".wav", ".aac", ".flac", ".m4a", ".ogg"] },
    maxFiles: 1,
  });

  const clipsDropzone = useDropzone({
    onDrop: onClipsDrop,
    accept: {
      "video/*": [".mp4", ".mov", ".avi", ".webm", ".mkv"],
      "image/*": [".jpg", ".jpeg", ".png", ".webp"],
    },
    multiple: true,
  });

  return (
    <div className="w-full max-w-3xl px-6">
      {/* Step indicator */}
      <div className="mb-8 flex items-center gap-3 text-xs text-white/30">
        <StepDot active>1</StepDot>
        <div className="h-px flex-1 bg-white/10" />
        <StepDot>2</StepDot>
        <div className="h-px flex-1 bg-white/10" />
        <StepDot>3</StepDot>
      </div>

      <h2 className="mb-1 text-2xl font-black tracking-tight text-white">Add your media</h2>
      <p className="mb-8 text-sm text-white/35">Upload a music track and your video clips / photos</p>

      <div className="grid gap-6 md:grid-cols-2">
        {/* ── Audio drop zone ── */}
        <div>
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-white/60">
            <Music className="h-4 w-4 text-purple-400" /> Music track
            <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-bold text-purple-300">Required</span>
          </p>
          {localAudio ? (
            <div className="rounded-2xl border border-purple-500/30 bg-purple-500/10 p-4 space-y-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-500/20">
                  <Music className="h-5 w-5 text-purple-400" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">{localAudio.name}</p>
                  <p className="text-xs text-white/30">
                    {localAudio.trimStart !== undefined && localAudio.trimEnd !== undefined
                      ? `${formatDuration(localAudio.trimStart)} → ${formatDuration(localAudio.trimEnd)} (${formatDuration(localAudio.trimEnd - localAudio.trimStart)} selected)`
                      : formatDuration(localAudio.duration)}
                  </p>
                </div>
                <button title="Replace audio" onClick={onReplaceAudio} className="shrink-0 text-white/30 hover:text-white/60 transition-colors">
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
              <button
                onClick={onTrimAudio}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-purple-500/30 bg-purple-500/10 py-2 text-xs font-semibold text-purple-300 transition-colors hover:bg-purple-500/20"
              >
                <Scissors className="h-3.5 w-3.5" /> Trim / Cut audio
              </button>
            </div>
          ) : (
            <div
              {...audioDropzone.getRootProps()}
              className={cn(
                "cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition-all",
                audioDropzone.isDragActive
                  ? "border-purple-500 bg-purple-500/10"
                  : "border-white/10 hover:border-purple-500/40 hover:bg-white/3",
              )}
            >
              <input {...audioDropzone.getInputProps()} />
              {isUploadingAudio ? (
                <>
                  <Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin text-purple-400" />
                  <p className="text-sm font-medium text-purple-300">Uploading audio…</p>
                </>
              ) : (
                <>
                  <Music className="mx-auto mb-3 h-8 w-8 text-white/20" />
                  <p className="text-sm font-medium text-white/50">Drop audio here</p>
                  <p className="mt-1 text-xs text-white/25">MP3, WAV, AAC, FLAC</p>
                </>
              )}
            </div>
          )}
        </div>

        {/* ── Clips drop zone ── */}
        <div>
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-white/60">
            <Film className="h-4 w-4 text-pink-400" /> Video clips / Photos
            <span className="ml-auto text-[10px] text-white/20">{localClips.length} added</span>
          </p>

          <div
            {...clipsDropzone.getRootProps()}
            className={cn(
              "cursor-pointer rounded-2xl border-2 border-dashed p-4 transition-all",
              clipsDropzone.isDragActive
                ? "border-pink-500 bg-pink-500/10"
                : "border-white/10 hover:border-pink-500/40 hover:bg-white/3",
            )}
          >
            <input {...clipsDropzone.getInputProps()} />
            {isUploadingClips && localClips.length === 0 ? (
              <div className="py-4 text-center">
                <Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin text-pink-400" />
                <p className="text-sm font-medium text-pink-300">Uploading clips…</p>
              </div>
            ) : localClips.length === 0 ? (
              <div className="py-4 text-center">
                <Film className="mx-auto mb-3 h-8 w-8 text-white/20" />
                <p className="text-sm font-medium text-white/50">Drop clips here</p>
                <p className="mt-1 text-xs text-white/25">MP4, MOV, JPG, PNG</p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {localClips.map((clip) => (
                  <div key={clip.id} className="group relative aspect-video overflow-hidden rounded-lg bg-white/5">
                    {clip.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={clip.thumbnailUrl} alt={clip.name} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center">
                        {clip.type === "video" ? <Film className="h-5 w-5 text-white/20" /> : <ImageIcon className="h-5 w-5 text-white/20" />}
                      </div>
                    )}
                    <div className="absolute top-0.5 left-0.5 rounded bg-black/60 px-0.5 text-[7px] font-bold uppercase text-white/40">
                      {clip.type === "video" ? "VID" : "IMG"}
                    </div>
                    <button
                      title="Remove clip"
                      onClick={(e) => { e.stopPropagation(); onRemoveClip(clip.id); }}
                      className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 opacity-0 transition-opacity group-hover:opacity-100"
                    >
                      <X className="h-3 w-3 text-white" />
                    </button>
                  </div>
                ))}
                {/* Inside the dropzone — clicking opens file picker */}
                <div className="flex aspect-video cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-white/10 text-white/20 text-xs hover:border-pink-500/40 hover:text-white/40 transition-colors">
                  <Upload className="h-3.5 w-3.5" />
                  Add
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-8 flex justify-end">
        <Button size="lg" disabled={!onNext} onClick={onNext} className="gap-2 px-8">
          {localAudio ? (
            <>Analyze Beat <ChevronRight className="h-4 w-4" /></>
          ) : (
            "Add music first"
          )}
        </Button>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Step 2 — Analyzing
// ══════════════════════════════════════════════════════════════════════════════
function AnalyzingStep() {
  const [label, setLabel] = useState("Loading audio...");

  useEffect(() => {
    const labels = [
      "Loading audio...",
      "Detecting beat peaks...",
      "Calculating BPM...",
      "Finding chorus sections...",
      "Detecting bass drops...",
      "Finalizing analysis...",
    ];
    let i = 0;
    const iv = setInterval(() => {
      i++;
      if (i < labels.length) setLabel(labels[i] ?? "");
    }, 700);
    return () => clearInterval(iv);
  }, []);

  return (
    <div className="flex flex-col items-center gap-6 text-center">
      <div className="relative flex h-24 w-24 items-center justify-center">
        <div className="absolute inset-0 animate-ping rounded-full bg-purple-500/20" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-purple-500/20">
          <Wand2 className="h-8 w-8 text-purple-400" />
        </div>
      </div>
      <div>
        <h2 className="text-2xl font-black text-white">AI Beat Analysis</h2>
        <p className="mt-2 text-sm text-white/40 transition-all">{label}</p>
      </div>
      <div className="flex gap-1.5">
        {[0, 1, 2, 3, 4].map((i) => (
          <motion.div
            key={i}
            className="h-1.5 w-1.5 rounded-full bg-purple-500"
            animate={{ opacity: [0.2, 1, 0.2] }}
            transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.2 }}
          />
        ))}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Step 3 — Template / JJ Mode
// ══════════════════════════════════════════════════════════════════════════════

const BUILTIN_TEMPLATES = [
  { id: "sigma", emoji: "🗿", name: "Sigma Edit", desc: "Slow zooms, deep bass cuts, cinematic grade", bpm: "80–110", gradient: "from-gray-600 to-gray-900" },
  { id: "phonk", emoji: "🔴", name: "Phonk Drift", desc: "Hard cuts on every beat, red tint, reverb", bpm: "130–160", gradient: "from-red-700 to-pink-900" },
  { id: "anime", emoji: "⚡", name: "Anime Impact", desc: "Flash transitions, speed ramps, vibrant color", bpm: "120–150", gradient: "from-violet-500 to-blue-600" },
  { id: "cinematic", emoji: "🎬", name: "Cinematic", desc: "Smooth cuts, warm grade, slow motion drops", bpm: "70–100", gradient: "from-amber-700 to-stone-900" },
  { id: "tiktok_hype", emoji: "🔥", name: "TikTok Hype", desc: "Ultra-fast cuts, zoom punches, hype colors", bpm: "140–170", gradient: "from-pink-500 to-orange-500" },
  { id: "velocity", emoji: "💨", name: "Velocity", desc: "Speed ramps on every beat, motion blur", bpm: "120–160", gradient: "from-purple-600 to-indigo-800" },
  { id: "gaming", emoji: "🎮", name: "Gaming", desc: "RGB effects, neon overlays, quick cuts", bpm: "130–160", gradient: "from-green-600 to-teal-800" },
  { id: "sad_edit", emoji: "🌧️", name: "Sad Edit", desc: "Slow fades, desaturate, vignette, rain overlay", bpm: "60–90", gradient: "from-blue-700 to-slate-900" },
  { id: "neon_flash", emoji: "🌈", name: "Neon Flash", desc: "Chromatic aberration, neon color, fast flash", bpm: "140–180", gradient: "from-cyan-400 to-purple-600" },
  { id: "dark_edit", emoji: "🌑", name: "Dark Edit", desc: "Black & white, heavy grain, moody transitions", bpm: "80–120", gradient: "from-zinc-800 to-black" },
];

function TemplateStep({
  templates, beatAnalysis, onNext,
}: {
  templates: Template[];
  beatAnalysis: BeatAnalysis | null;
  onNext: () => void;
}) {
  const { setActiveTemplate } = useEditorStore();
  const [selected, setSelected] = useState<string | null>(null);

  const handleSelect = (id: string) => {
    setSelected(id);
    const tpl = templates.find((t) => t.id === id);
    if (tpl) setActiveTemplate(tpl);
  };

  return (
    <div className="w-full max-w-3xl px-6">
      {/* Step indicator */}
      <div className="mb-8 flex items-center gap-3 text-xs text-white/30">
        <StepDot done>1</StepDot>
        <div className="h-px flex-1 bg-purple-500/40" />
        <StepDot done>2</StepDot>
        <div className="h-px flex-1 bg-white/10" />
        <StepDot active>3</StepDot>
      </div>

      <div className="mb-6 flex items-end justify-between">
        <div>
          <h2 className="text-2xl font-black tracking-tight text-white">Choose your JJ mode</h2>
          {beatAnalysis && (
            <p className="mt-1 text-sm text-white/40">
              Detected: <span className="font-semibold text-purple-300">{beatAnalysis.genre}</span> · {beatAnalysis.bpm.toFixed(0)} BPM
            </p>
          )}
        </div>
        <Button size="sm" variant="ghost" onClick={onNext}>Skip</Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 max-h-[55vh] overflow-y-auto pr-1">
        {BUILTIN_TEMPLATES.map((t) => {
          const isActive = selected === t.id;
          return (
            <motion.button
              key={t.id}
              onClick={() => handleSelect(t.id)}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              className={cn(
                "relative flex flex-col overflow-hidden rounded-2xl border p-4 text-left transition-all",
                isActive
                  ? "border-purple-500 shadow-lg shadow-purple-500/20"
                  : "border-white/8 hover:border-white/20",
              )}
            >
              <div className={cn("absolute inset-0 bg-gradient-to-br opacity-15", t.gradient, isActive && "opacity-25")} />
              {isActive && (
                <div className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-purple-500">
                  <CheckCircle className="h-3 w-3 text-white" />
                </div>
              )}
              <div className="relative">
                <span className="text-2xl">{t.emoji}</span>
                <p className="mt-1 text-sm font-bold text-white">{t.name}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-white/40">{t.desc}</p>
                <p className="mt-2 text-[10px] text-white/20">{t.bpm} BPM</p>
              </div>
            </motion.button>
          );
        })}
      </div>

      <div className="mt-6 flex justify-end">
        <Button size="lg" onClick={onNext} className="gap-2 px-8">
          {selected ? "Start Editing" : "Skip to Editor"} <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Sub-components
// ══════════════════════════════════════════════════════════════════════════════
function StepDot({ children, active, done }: { children: React.ReactNode; active?: boolean; done?: boolean }) {
  return (
    <div className={cn(
      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-all",
      done ? "bg-purple-500 text-white" : active ? "bg-purple-500/20 text-purple-300 ring-1 ring-purple-500" : "bg-white/5 text-white/20",
    )}>
      {done ? <CheckCircle className="h-3.5 w-3.5" /> : children}
    </div>
  );
}

function VideoPreview({
  clips, audioUrl, isPlaying, onToggle, activeTemplate, beatAnalysis,
}: {
  clips: LocalClip[];
  audioUrl?: string;
  isPlaying: boolean;
  onToggle: () => void;
  activeTemplate: Template | null;
  beatAnalysis: BeatAnalysis | null;
}) {
  const { localAudio } = useEditorStore();
  const audioRef = useRef<HTMLAudioElement>(null);
  const animFrameRef = useRef<number | null>(null);
  const [clipIdx, setClipIdx] = useState(0);
  const [audioTime, setAudioTime] = useState(0);

  const videoRef = useRef<HTMLVideoElement>(null);

  const trimStart = localAudio?.trimStart ?? 0;
  const trimEnd = localAudio?.trimEnd ?? (beatAnalysis?.durationSeconds ?? 0);
  const clipTotalDur = clips.reduce((s, c) => s + (c.duration ?? 3), 0);
  const totalDur = Math.max(1, trimEnd > trimStart ? trimEnd - trimStart : clipTotalDur);
  const hasAudio = !!audioUrl;

  // Build cut schedule.
  // With beat analysis: create one segment per beat-interval, cycling through clips.
  // Each segment stores which clip to show AND a videoSeekTime to seek to within that clip.
  const schedule = useMemo(() => {
    if (clips.length === 0) return [];

    if (beatAnalysis) {
      const beats = beatAnalysis.beats
        .filter(b => b >= trimStart && b <= trimEnd)
        .map(b => b - trimStart);
      if (beats.length > 1) {
        // One segment per beat interval
        const segs = beats.slice(0, -1).map((beatTime, i) => {
          const clip = clips[i % clips.length]!;
          const clipDur = clip.duration ?? 10;
          // Seek position within clip: spread seeks across the clip duration
          const seekTime = clipDur > 0 ? (i * 2.5) % clipDur : 0;
          return {
            clip,
            start: beatTime,
            end: beats[i + 1] ?? totalDur,
            seekTime,
          };
        });
        return segs;
      }
    }

    // No beats: use each clip's natural duration
    let cursor = 0;
    return clips.map((clip) => {
      const dur = clip.duration ?? 3;
      const seg = { clip, start: cursor, end: cursor + dur, seekTime: 0 };
      cursor += dur;
      return seg;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clips, beatAnalysis, trimStart, trimEnd, totalDur]);

  // Seek video to the correct timestamp when clip segment changes
  const lastSegIdxRef = useRef(-1);
  useEffect(() => {
    if (lastSegIdxRef.current === clipIdx) return;
    lastSegIdxRef.current = clipIdx;
    const seg = schedule[clipIdx];
    if (!seg || !videoRef.current) return;
    // Only seek if the video element is showing this clip
    try { videoRef.current.currentTime = seg.seekTime ?? 0; } catch { /* noop */ }
  }, [clipIdx, schedule]);

  // rAF loop: read audio time → update current clip index (audio-driven)
  useEffect(() => {
    if (!isPlaying || !hasAudio) {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      return;
    }
    const tick = () => {
      const audio = audioRef.current;
      if (audio) {
        const t = audio.currentTime - trimStart;
        setAudioTime(Math.max(0, t));
        const idx = schedule.reduce((found, seg, i) => t >= seg.start ? i : found, 0);
        setClipIdx(idx);
      }
      animFrameRef.current = requestAnimationFrame(tick);
    };
    animFrameRef.current = requestAnimationFrame(tick);
    return () => { if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current); };
  }, [isPlaying, schedule, trimStart, hasAudio]);

  // Interval-based clip switching when no audio (timer-driven)
  useEffect(() => {
    if (!isPlaying || hasAudio || schedule.length < 1) return;
    let elapsed = 0;
    const FPS = 30;
    const iv = setInterval(() => {
      elapsed += 1 / FPS;
      setAudioTime(elapsed % totalDur);
      const idx = schedule.reduce((found, seg, i) => elapsed % totalDur >= seg.start ? i : found, 0);
      setClipIdx(idx);
    }, 1000 / FPS);
    return () => clearInterval(iv);
  }, [isPlaying, hasAudio, schedule, totalDur]);

  // Play / pause audio
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      if (audio.currentTime < trimStart) audio.currentTime = trimStart;
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [isPlaying, trimStart]);

  // Stop at trimEnd
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !trimEnd) return;
    const check = () => {
      if (audio.currentTime >= trimEnd) {
        audio.pause();
        audio.currentTime = trimStart;
        setAudioTime(0);
        setClipIdx(0);
      }
    };
    audio.addEventListener("timeupdate", check);
    return () => audio.removeEventListener("timeupdate", check);
  }, [trimStart, trimEnd]);

  // Reset on stop
  useEffect(() => {
    if (!isPlaying) {
      setClipIdx(0);
      setAudioTime(0);
      const audio = audioRef.current;
      if (audio) audio.currentTime = trimStart;
    }
  }, [isPlaying, trimStart]);

  const currentClip = schedule[clipIdx]?.clip ?? clips[0];
  const progress = Math.min(1, audioTime / totalDur);

  if (!currentClip) return null;

  return (
    <div className="flex h-full w-full flex-col bg-black">
      {/* Video / image fills remaining height */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {currentClip.type === "video" ? (
          <video
            key={currentClip.id}
            ref={videoRef}
            src={currentClip.objectUrl}
            className="h-full w-full object-cover"
            autoPlay={isPlaying}
            loop
            muted
            playsInline
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={currentClip.objectUrl} alt={currentClip.name} className="h-full w-full object-cover" />
        )}

        {audioUrl && <audio ref={audioRef} src={audioUrl} preload="auto" />}

        {/* Template badge */}
        {activeTemplate && (
          <div className="absolute top-2 left-2 rounded-lg bg-black/60 px-2 py-0.5 text-[10px] font-bold text-purple-300 backdrop-blur-sm">
            {activeTemplate.name}
          </div>
        )}

        {/* Clip index */}
        {clips.length > 1 && (
          <div className="absolute top-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold text-white/70">
            {clipIdx + 1}/{clips.length}
          </div>
        )}

        {/* Play/Pause overlay */}
        <button
          title={isPlaying ? "Pause" : "Play"}
          onClick={onToggle}
          className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 hover:opacity-100 transition-opacity"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-black/60 backdrop-blur-sm">
            {isPlaying ? <Pause className="h-6 w-6 fill-white text-white" /> : <Play className="h-6 w-6 fill-white text-white" />}
          </div>
        </button>
      </div>

      {/* ── Cut timeline strip ─────────────────────────────── */}
      {schedule.length > 0 && (
        <div className="shrink-0 bg-black/90 px-2 pb-2 pt-1">
          {/* Progress bar */}
          <div className="relative mb-1 h-0.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="absolute left-0 top-0 h-full rounded-full bg-purple-500"
              style={{ width: `${progress * 100}%`, transition: "width 0.1s linear" }}
            />
          </div>
          {/* Clip tiles */}
          <div className="flex h-9 w-full gap-px overflow-hidden rounded-md">
            {schedule.map((seg, i) => {
              const pct = ((seg.end - seg.start) / totalDur) * 100;
              const isActive = i === clipIdx;
              return (
                <button
                  key={seg.clip.id + i}
                  title={`Clip ${i + 1}: ${formatDuration(seg.start)} → ${formatDuration(seg.end)}`}
                  className={cn(
                    "relative shrink-0 overflow-hidden transition-all",
                    isActive ? "ring-1 ring-inset ring-purple-400 opacity-100" : "opacity-40 hover:opacity-70",
                  )}
                  style={{ width: `${pct}%` }}
                  onClick={() => {
                    if (audioRef.current) audioRef.current.currentTime = trimStart + seg.start;
                    setClipIdx(i);
                    setAudioTime(seg.start);
                  }}
                >
                  {seg.clip.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={seg.clip.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className={cn("h-full w-full", i % 2 === 0 ? "bg-purple-900/50" : "bg-indigo-900/50")} />
                  )}
                  <span className="absolute inset-0 flex items-center justify-center text-[8px] font-bold text-white drop-shadow">
                    {i + 1}
                  </span>
                </button>
              );
            })}
          </div>
          {/* Time labels */}
          <div className="mt-0.5 flex justify-between text-[8px] text-white/20">
            <span>{formatDuration(trimStart)}</span>
            <span>{formatDuration(trimEnd)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function UploadSidebarTab({
  onAudioDrop, onClipsDrop,
}: {
  onAudioDrop: (files: File[]) => void;
  onClipsDrop: (files: File[]) => void;
}) {
  const audio = useDropzone({ onDrop: onAudioDrop, accept: { "audio/*": [] }, maxFiles: 1 });
  const clips = useDropzone({ onDrop: onClipsDrop, accept: { "video/*": [], "image/*": [] }, multiple: true });
  return (
    <div className="flex flex-col gap-3 p-3">
      <div {...audio.getRootProps()} className={cn("cursor-pointer rounded-xl border-2 border-dashed p-4 text-center text-xs transition-all", audio.isDragActive ? "border-purple-500 bg-purple-500/10" : "border-white/10 hover:border-white/20")}>
        <input {...audio.getInputProps()} />
        <Music className="mx-auto mb-2 h-5 w-5 text-purple-400/60" />
        <p className="text-white/40">Drop music</p>
      </div>
      <div {...clips.getRootProps()} className={cn("cursor-pointer rounded-xl border-2 border-dashed p-4 text-center text-xs transition-all", clips.isDragActive ? "border-pink-500 bg-pink-500/10" : "border-white/10 hover:border-white/20")}>
        <input {...clips.getInputProps()} />
        <Film className="mx-auto mb-2 h-5 w-5 text-pink-400/60" />
        <p className="text-white/40">Drop clips / photos</p>
      </div>
    </div>
  );
}

function MediaLibraryTab({
  projectId, localAudio, localClips, onRemoveClip, onReplaceClip,
}: {
  projectId: string;
  localAudio: LocalAudio | null;
  localClips: LocalClip[];
  onRemoveClip: (id: string) => void;
  onReplaceClip: (id: string, clip: LocalClip) => void;
}) {
  const { addLocalClip } = useEditorStore();

  const handleReplace = useCallback(async (id: string) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "video/*,image/*";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const entry = await createLocalEntry(file);
        const mediaType = entry.type === "image" ? "image" : "video";
        const uploaded = await projectsApi.uploadMedia(projectId, file, mediaType);
        onReplaceClip(id, {
          id: entry.id,
          remoteMediaId: uploaded.id,
          name: entry.name,
          objectUrl: entry.objectUrl,
          type: mediaType,
          duration: entry.duration ?? uploaded.durationSeconds ?? undefined,
          thumbnailUrl: entry.thumbnailUrl,
        });
        toast.success("Clip replaced and uploaded");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Clip replacement failed.");
      }
    };
    input.click();
  }, [projectId, onReplaceClip]);

  const handleAddMore = useCallback(async () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "video/*,image/*";
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) return;
      try {
        for (const file of files) {
          const entry = await createLocalEntry(file);
          const mediaType = entry.type === "image" ? "image" : "video";
          const uploaded = await projectsApi.uploadMedia(projectId, file, mediaType);
          addLocalClip({
            id: entry.id,
            remoteMediaId: uploaded.id,
            name: entry.name,
            objectUrl: entry.objectUrl,
            type: mediaType,
            duration: entry.duration ?? uploaded.durationSeconds ?? undefined,
            thumbnailUrl: entry.thumbnailUrl,
          });
        }
        toast.success(`Uploaded ${files.length} clip${files.length > 1 ? "s" : ""}`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Clip upload failed.");
      }
    };
    input.click();
  }, [projectId, addLocalClip]);

  return (
    <div className="p-3">
      {localAudio && (
        <div className="mb-4">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-white/25">Audio</p>
          <div className="flex items-center gap-2 rounded-lg bg-purple-500/10 p-2">
            <Music className="h-4 w-4 shrink-0 text-purple-400" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-white/70">{localAudio.name}</p>
              {(localAudio.trimStart !== undefined && localAudio.trimEnd !== undefined) && (
                <p className="text-[10px] text-purple-400">
                  Trimmed {formatDuration(localAudio.trimStart)} → {formatDuration(localAudio.trimEnd)}
                </p>
              )}
            </div>
            {localAudio.bpm && <span className="shrink-0 text-[10px] text-purple-300">{localAudio.bpm.toFixed(0)} BPM</span>}
          </div>
        </div>
      )}

      <div className="mb-2 flex items-center justify-between">
        <p className="text-[10px] font-bold uppercase tracking-wider text-white/25">
          Clips {localClips.length > 0 && `(${localClips.length})`}
        </p>
        <button
          onClick={handleAddMore}
          className="flex items-center gap-1 rounded-md bg-white/5 px-2 py-0.5 text-[10px] text-white/40 hover:bg-white/10 hover:text-white/60 transition-colors"
        >
          <Upload className="h-2.5 w-2.5" /> Add
        </button>
      </div>

      {localClips.length > 0 ? (
        <div className="grid grid-cols-2 gap-2">
          {localClips.map((clip, i) => (
            <div key={clip.id} className="group relative aspect-video overflow-hidden rounded-lg bg-white/5">
              {clip.thumbnailUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={clip.thumbnailUrl} alt={clip.name} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center">
                  {clip.type === "video" ? <Film className="h-5 w-5 text-white/20" /> : <ImageIcon className="h-5 w-5 text-white/20" />}
                </div>
              )}
              {/* Index badge */}
              <div className="absolute top-1 left-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-[9px] font-bold text-white/60">
                {i + 1}
              </div>
              {/* Type badge */}
              <div className="absolute top-1 right-1 rounded bg-black/60 px-1 text-[8px] font-bold uppercase text-white/50">
                {clip.type === "video" ? "VID" : "IMG"}
              </div>
              <div className="absolute inset-x-0 bottom-0 flex gap-1 p-1 opacity-0 transition-opacity group-hover:opacity-100">
                <button onClick={() => handleReplace(clip.id)} className="flex flex-1 items-center justify-center rounded bg-black/70 py-0.5 text-[9px] text-white/70">
                  <RefreshCw className="mr-1 h-2.5 w-2.5" /> Replace
                </button>
                <button title="Remove clip" onClick={() => onRemoveClip(clip.id)} className="flex items-center justify-center rounded bg-red-900/70 px-1.5 py-0.5">
                  <Trash2 className="h-2.5 w-2.5 text-red-300" />
                </button>
              </div>
            </div>
          ))}
          {/* Add more tile */}
          <button
            onClick={handleAddMore}
            className="flex aspect-video items-center justify-center rounded-lg border border-dashed border-white/10 text-white/20 hover:border-white/25 hover:text-white/40 transition-colors flex-col gap-1"
          >
            <Upload className="h-4 w-4" />
            <span className="text-[9px]">Add more</span>
          </button>
        </div>
      ) : (
        <button
          onClick={handleAddMore}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-white/10 py-8 text-white/20 hover:border-white/20 hover:text-white/40 transition-colors"
        >
          <Upload className="h-6 w-6" />
          <span className="text-xs">Add video clips or photos</span>
        </button>
      )}
    </div>
  );
}

function TimelineToolbar({
  isPlaying, onTogglePlay, zoom, onZoom, snapToBeats, onToggleSnap, bpm,
}: {
  isPlaying: boolean;
  onTogglePlay: () => void;
  zoom: number;
  onZoom: (v: number) => void;
  snapToBeats: boolean;
  onToggleSnap: () => void;
  bpm?: number;
}) {
  return (
    <div className="flex h-10 shrink-0 items-center gap-3 border-t border-white/5 px-4">
      <button onClick={onTogglePlay} className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 hover:bg-white/10">
        {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      </button>
      <div className="h-4 w-px bg-white/10" />
      <button title="Zoom out" onClick={() => onZoom(Math.max(0.5, zoom - 0.25))} className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 hover:bg-white/10">
        <ZoomOut className="h-3.5 w-3.5" />
      </button>
      <input aria-label="Zoom level" type="range" min={0.5} max={4} step={0.25} value={zoom} onChange={(e) => onZoom(parseFloat(e.target.value))} className="h-1 w-24 cursor-pointer appearance-none rounded-full bg-white/10 accent-purple-500" />
      <button title="Zoom in" onClick={() => onZoom(Math.min(4, zoom + 0.25))} className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 hover:bg-white/10">
        <ZoomIn className="h-3.5 w-3.5" />
      </button>
      <div className="h-4 w-px bg-white/10" />
      <button
        onClick={onToggleSnap}
        className={cn("flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-all", snapToBeats ? "bg-purple-500/20 text-purple-300 ring-1 ring-purple-500/50" : "bg-white/5 text-white/30 hover:bg-white/10")}
      >
        <Magnet className="h-3.5 w-3.5" /> Snap
      </button>
      {bpm && <span className="ml-auto text-xs text-white/30">{bpm.toFixed(0)} BPM</span>}
    </div>
  );
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function fmt(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}
