import { create } from "zustand";
import { devtools, persist } from "zustand/middleware";
import type {
  TimelineClip,
  BeatAnalysis,
  Template,
  RenderConfig,
  TransitionConfig,
  EffectConfig,
  CameraMotionConfig,
} from "@/types";

export type EditorStep = "media" | "analyzing" | "template" | "editing" | "done";

export interface LocalAudio {
  id: string;
  remoteMediaId?: string;
  name: string;
  objectUrl: string;
  duration: number;
  file?: File;
  trimStart?: number;
  trimEnd?: number;
  bpm?: number;
  genre?: string;
}

export interface LocalClip {
  id: string;
  remoteMediaId?: string;
  name: string;
  objectUrl: string;
  type: "video" | "image";
  duration?: number;
  thumbnailUrl?: string;
}

export interface EditorState {
  // ── Local media (client-side, no backend) ───────────────────────────────────
  editorStep: EditorStep;
  localAudio: LocalAudio | null;
  localClips: LocalClip[];
  exportedVideoUrl: string | null;

  // ── Timeline ────────────────────────────────────────────────────────────────
  clips: TimelineClip[];
  selectedClipId: string | null;
  playheadTime: number;
  zoomLevel: number; // px per second
  isPlaying: boolean;

  // ── Audio ────────────────────────────────────────────────────────────────────
  audioFileId: string | null;
  audioDuration: number;
  beatAnalysis: BeatAnalysis | null;
  snapToBeats: boolean;

  // ── Template ─────────────────────────────────────────────────────────────────
  activeTemplate: Template | null;

  // ── Render ───────────────────────────────────────────────────────────────────
  renderConfig: RenderConfig;
  isExportModalOpen: boolean;

  // ── Actions ──────────────────────────────────────────────────────────────────
  setClips: (clips: TimelineClip[]) => void;
  addClip: (clip: TimelineClip) => void;
  removeClip: (clipId: string) => void;
  updateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  reorderClips: (clips: TimelineClip[]) => void;
  selectClip: (clipId: string | null) => void;

  setPlayheadTime: (time: number) => void;
  setZoomLevel: (zoom: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;

  setAudioFile: (fileId: string, duration: number) => void;
  setBeatAnalysis: (analysis: BeatAnalysis) => void;
  toggleSnapToBeats: () => void;

  setActiveTemplate: (template: Template | null) => void;
  applyTemplateToClips: (template: Template, beats: number[]) => void;

  updateClipTransition: (clipId: string, position: "in" | "out", config: TransitionConfig | null) => void;
  updateClipEffects: (clipId: string, effects: EffectConfig[]) => void;
  updateClipCameraMotion: (clipId: string, motion: CameraMotionConfig | null) => void;
  updateClipSpeed: (clipId: string, speed: number) => void;

  setRenderConfig: (config: Partial<RenderConfig>) => void;
  openExportModal: () => void;
  closeExportModal: () => void;

  // ── Local media actions ───────────────────────────────────────────────────
  setEditorStep: (step: EditorStep) => void;
  setLocalAudio: (audio: LocalAudio | null) => void;
  setLocalClips: (clips: LocalClip[]) => void;
  addLocalClip: (clip: LocalClip) => void;
  removeLocalClip: (id: string) => void;
  replaceLocalClip: (id: string, clip: LocalClip) => void;
  setExportedVideoUrl: (url: string | null) => void;

  reset: () => void;
}

const DEFAULT_RENDER_CONFIG: RenderConfig = {
  width: 1080,
  height: 1920,
  fps: 30,
  format: "mp4",
  quality: "standard",
  platform: "tiktok",
};

export const useEditorStore = create<EditorState>()(
  devtools(
    persist(
      (set, get) => ({
        // ── Initial state ──────────────────────────────────────────────────────
        editorStep: "media",
        localAudio: null,
        localClips: [],
        exportedVideoUrl: null,
        clips: [],
        selectedClipId: null,
        playheadTime: 0,
        zoomLevel: 100,
        isPlaying: false,
        audioFileId: null,
        audioDuration: 0,
        beatAnalysis: null,
        snapToBeats: true,
        activeTemplate: null,
        renderConfig: DEFAULT_RENDER_CONFIG,
        isExportModalOpen: false,

        // ── Clip actions ───────────────────────────────────────────────────────
        setClips: (clips) => set({ clips }),
        addClip: (clip) => set((s) => ({ clips: [...s.clips, clip] })),
        removeClip: (clipId) =>
          set((s) => ({
            clips: s.clips.filter((c) => c.id !== clipId),
            selectedClipId: s.selectedClipId === clipId ? null : s.selectedClipId,
          })),
        updateClip: (clipId, patch) =>
          set((s) => ({
            clips: s.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
          })),
        reorderClips: (clips) => set({ clips }),
        selectClip: (clipId) => set({ selectedClipId: clipId }),

        // ── Playback ───────────────────────────────────────────────────────────
        setPlayheadTime: (time) => set({ playheadTime: time }),
        setZoomLevel: (zoomLevel) => set({ zoomLevel: Math.max(20, Math.min(500, zoomLevel)) }),
        setIsPlaying: (isPlaying) => set({ isPlaying }),
        togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),

        // ── Audio ──────────────────────────────────────────────────────────────
        setAudioFile: (fileId, duration) =>
          set({ audioFileId: fileId, audioDuration: duration }),
        setBeatAnalysis: (beatAnalysis) => set({ beatAnalysis }),
        toggleSnapToBeats: () => set((s) => ({ snapToBeats: !s.snapToBeats })),

        // ── Template ───────────────────────────────────────────────────────────
        setActiveTemplate: (template) => set({ activeTemplate: template }),
        applyTemplateToClips: (template, beats) => {
          const { clips } = get();
          const interval = template.config.clipDurationMode;

          let beatStep: number;
          if (interval === "half_beat") {
            beatStep = 0.5;
          } else if (interval === "double_beat") {
            beatStep = 2;
          } else {
            beatStep = 1;
          }

          const updatedClips = clips.map((clip, i) => {
            const beatStart = beats[Math.floor(i * beatStep)] ?? clip.startTime;
            const beatEnd = beats[Math.floor((i + 1) * beatStep)] ?? clip.endTime;
            return {
              ...clip,
              startTime: beatStart,
              endTime: beatEnd,
              transitionIn: { type: template.config.defaultTransition, durationSeconds: template.config.transitionDuration, intensity: 0.8 },
              effects: template.config.defaultEffects,
              cameraMotion: template.config.cameraMotion ?? null,
            } satisfies TimelineClip;
          });
          set({ clips: updatedClips });
        },

        // ── Clip property updates ──────────────────────────────────────────────
        updateClipTransition: (clipId, position, config) =>
          set((s) => ({
            clips: s.clips.map((c) => {
              if (c.id !== clipId) return c;
              const key = position === "in" ? "transitionIn" : "transitionOut";
              return { ...c, [key]: config };
            }),
          })),
        updateClipEffects: (clipId, effects) =>
          set((s) => ({
            clips: s.clips.map((c) => (c.id === clipId ? { ...c, effects } : c)),
          })),
        updateClipCameraMotion: (clipId, cameraMotion) =>
          set((s) => ({
            clips: s.clips.map((c) => (c.id === clipId ? { ...c, cameraMotion } : c)),
          })),
        updateClipSpeed: (clipId, speed) =>
          set((s) => ({
            clips: s.clips.map((c) => (c.id === clipId ? { ...c, speed } : c)),
          })),

        // ── Render ─────────────────────────────────────────────────────────────
        setRenderConfig: (config) =>
          set((s) => ({ renderConfig: { ...s.renderConfig, ...config } })),
        openExportModal: () => set({ isExportModalOpen: true }),
        closeExportModal: () => set({ isExportModalOpen: false }),

        // ── Local media ────────────────────────────────────────────────────────
        setEditorStep: (editorStep) => set({ editorStep }),
        setLocalAudio: (localAudio) => set({ localAudio }),
        setLocalClips: (localClips) => set({ localClips }),
        addLocalClip: (clip) => set((s) => ({ localClips: [...s.localClips, clip] })),
        removeLocalClip: (id) =>
          set((s) => ({ localClips: s.localClips.filter((c) => c.id !== id) })),
        replaceLocalClip: (id, clip) =>
          set((s) => ({ localClips: s.localClips.map((c) => (c.id === id ? clip : c)) })),
        setExportedVideoUrl: (exportedVideoUrl) => set({ exportedVideoUrl }),

        // ── Reset ──────────────────────────────────────────────────────────────
        reset: () =>
          set({
            editorStep: "media",
            localAudio: null,
            localClips: [],
            exportedVideoUrl: null,
            clips: [],
            selectedClipId: null,
            playheadTime: 0,
            audioFileId: null,
            audioDuration: 0,
            beatAnalysis: null,
            activeTemplate: null,
            renderConfig: DEFAULT_RENDER_CONFIG,
            isExportModalOpen: false,
          }),
      }),
      {
        name: "autojj-editor",
        partialize: (state) => ({
          zoomLevel: state.zoomLevel,
          snapToBeats: state.snapToBeats,
          renderConfig: state.renderConfig,
          // NOTE: localAudio/localClips are NOT persisted (File/objectURL are ephemeral)
        }),
      },
    ),
    { name: "EditorStore" },
  ),
);
