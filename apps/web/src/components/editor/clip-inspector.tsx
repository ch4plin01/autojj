"use client";

import { useEditorStore } from "@/store/editor-store";
import { cn } from "@/lib/utils";
import { Sliders, Zap, Camera, Sparkles } from "lucide-react";
import type { CameraMotionConfig, EffectType, TransitionType } from "@/types";

const TRANSITIONS: { id: TransitionType; label: string }[] = [
  { id: "none", label: "None" },
  { id: "flash", label: "Flash" },
  { id: "blur", label: "Blur" },
  { id: "zoom", label: "Zoom" },
  { id: "shake", label: "Shake" },
  { id: "rgb_split", label: "RGB Split" },
];

const EFFECTS: { id: EffectType | "none"; label: string }[] = [
  { id: "none", label: "None" },
  { id: "vignette", label: "Vignette" },
  { id: "film_grain", label: "Grain" },
  { id: "chromatic_aberration", label: "Chromatic" },
  { id: "glow", label: "Glow" },
  { id: "contrast_boost", label: "Contrast" },
];

const CAMERA_MOTIONS: { id: CameraMotionConfig["type"] | "none"; label: string }[] = [
  { id: "none", label: "None" },
  { id: "zoom_in", label: "Zoom In" },
  { id: "zoom_out", label: "Zoom Out" },
  { id: "pan_left", label: "Pan Left" },
  { id: "pan_right", label: "Pan Right" },
  { id: "handheld", label: "Handheld" },
];

export function ClipInspectorPanel() {
  const { clips, selectedClipId, updateClip } = useEditorStore();
  const clip = clips.find((c) => c.id === selectedClipId);

  if (!clip) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
        <Sliders className="h-8 w-8 text-white/20" />
        <p className="text-sm text-white/30">Select a clip to edit its properties</p>
      </div>
    );
  }

  const activeTransitionIn: TransitionType = clip.transitionIn?.type ?? "none";
  const activeTransitionOut: TransitionType = clip.transitionOut?.type ?? "none";
  const activeEffect: EffectType | "none" = clip.effects[0]?.type ?? "none";
  const activeMotion: CameraMotionConfig["type"] | "none" = clip.cameraMotion?.type ?? "none";

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-4">
      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-white/30">
          Clip
        </p>
        <p className="truncate text-sm font-medium text-white">{clip.mediaFileId}</p>
        <p className="text-xs text-white/30">
          {(clip.endTime - clip.startTime).toFixed(2)}s on timeline
        </p>
      </div>

      {/* Speed */}
      <Section icon={<Zap className="h-4 w-4" />} title="Speed">
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={0.25}
            max={4}
            step={0.05}
            value={clip.speed}
            onChange={(e) => updateClip(clip.id, { speed: parseFloat(e.target.value) })}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-purple-500"
          />
          <span className="w-12 text-right text-sm font-mono text-purple-300">
            {clip.speed.toFixed(2)}x
          </span>
        </div>
        <div className="mt-2 flex gap-2">
          {[0.5, 1, 1.5, 2, 3].map((s) => (
            <button
              key={s}
              onClick={() => updateClip(clip.id, { speed: s })}
              className={cn(
                "rounded-md px-2 py-1 text-xs transition-all",
                clip.speed === s
                  ? "bg-purple-500 text-white"
                  : "bg-white/5 text-white/40 hover:bg-white/10",
              )}
            >
              {s}x
            </button>
          ))}
        </div>
      </Section>

      {/* Transition in */}
      <Section icon={<Sparkles className="h-4 w-4" />} title="Transition in">
        <div className="grid grid-cols-3 gap-1">
          {TRANSITIONS.map((t) => (
            <button
              key={t.id}
              onClick={() =>
                updateClip(clip.id, {
                  transitionIn:
                    t.id === "none" ? null : { type: t.id, durationSeconds: 0.15, intensity: 0.8 },
                })
              }
              className={cn(
                "rounded-lg py-1.5 text-xs transition-all",
                activeTransitionIn === t.id
                  ? "bg-purple-500 text-white"
                  : "bg-white/5 text-white/40 hover:bg-white/10",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Section>

      {/* Transition out */}
      <Section icon={<Sparkles className="h-4 w-4" />} title="Transition out">
        <div className="grid grid-cols-3 gap-1">
          {TRANSITIONS.map((t) => (
            <button
              key={t.id}
              onClick={() =>
                updateClip(clip.id, {
                  transitionOut:
                    t.id === "none" ? null : { type: t.id, durationSeconds: 0.15, intensity: 0.8 },
                })
              }
              className={cn(
                "rounded-lg py-1.5 text-xs transition-all",
                activeTransitionOut === t.id
                  ? "bg-purple-500 text-white"
                  : "bg-white/5 text-white/40 hover:bg-white/10",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Section>

      {/* Effect */}
      <Section icon={<Sparkles className="h-4 w-4" />} title="Effect">
        <div className="grid grid-cols-3 gap-1">
          {EFFECTS.map((ef) => (
            <button
              key={ef.id}
              onClick={() =>
                updateClip(clip.id, {
                  effects: ef.id === "none" ? [] : [{ type: ef.id, params: { strength: 0.6 } }],
                })
              }
              className={cn(
                "rounded-lg py-1.5 text-xs transition-all",
                activeEffect === ef.id
                  ? "bg-pink-500 text-white"
                  : "bg-white/5 text-white/40 hover:bg-white/10",
              )}
            >
              {ef.label}
            </button>
          ))}
        </div>
      </Section>

      {/* Camera motion */}
      <Section icon={<Camera className="h-4 w-4" />} title="Camera motion">
        <div className="grid grid-cols-2 gap-1">
          {CAMERA_MOTIONS.map((m) => (
            <button
              key={m.id}
              onClick={() =>
                updateClip(clip.id, {
                  cameraMotion: m.id === "none" ? null : { type: m.id, intensity: 0.35 },
                })
              }
              className={cn(
                "rounded-lg py-1.5 text-xs transition-all",
                activeMotion === m.id
                  ? "bg-cyan-500 text-white"
                  : "bg-white/5 text-white/40 hover:bg-white/10",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      </Section>

      {/* Volume */}
      <Section icon={<Sliders className="h-4 w-4" />} title="Volume">
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={2}
            step={0.05}
            value={clip.volume ?? 1}
            onChange={(e) => updateClip(clip.id, { volume: parseFloat(e.target.value) })}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-cyan-500"
          />
          <span className="w-12 text-right text-sm font-mono text-cyan-300">
            {Math.round((clip.volume ?? 1) * 100)}%
          </span>
        </div>
      </Section>
    </div>
  );
}

function Section({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <span className="text-white/30">{icon}</span>
        <p className="text-xs font-semibold uppercase tracking-wider text-white/30">{title}</p>
      </div>
      {children}
    </div>
  );
}
