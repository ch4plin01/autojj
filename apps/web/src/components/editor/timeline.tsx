"use client";

import { useRef, useEffect, useCallback } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import type { BeatAnalysis, TimelineClip } from "@/types";
import { useEditorStore } from "@/store/editor-store";

interface TimelineProps {
  duration?: number;
  beatAnalysis?: BeatAnalysis | null;
  clips?: TimelineClip[];
  projectId?: string;
  className?: string;
}

const TRACK_HEIGHT = 72; // px per track
const RULER_HEIGHT = 32;

export function Timeline({ duration = 0, beatAnalysis = null, clips = [], className }: TimelineProps) {
  const { zoomLevel, playheadTime, selectedClipId, snapToBeats, selectClip, setPlayheadTime } =
    useEditorStore();

  const containerRef = useRef<HTMLDivElement>(null);
  const timelineWidth = duration * zoomLevel;

  // Determine how many tracks we need
  const trackCount = Math.max(1, ...clips.map((c) => c.trackIndex + 1));

  const handleRulerClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left + (containerRef.current?.scrollLeft ?? 0);
      const time = x / zoomLevel;
      setPlayheadTime(Math.max(0, Math.min(time, duration)));
    },
    [zoomLevel, duration, setPlayheadTime],
  );

  // Scroll playhead into view
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const playheadX = playheadTime * zoomLevel;
    const viewLeft = container.scrollLeft;
    const viewRight = viewLeft + container.clientWidth;
    if (playheadX < viewLeft || playheadX > viewRight - 60) {
      container.scrollLeft = playheadX - 80;
    }
  }, [playheadTime, zoomLevel]);

  return (
    <div className={cn("flex flex-col bg-[#0d0d1a]", className)}>
      {/* Ruler */}
      <div
        className="relative h-8 shrink-0 cursor-pointer select-none overflow-hidden border-b border-white/10"
        style={{ width: "100%" }}
        onClick={handleRulerClick}
      >
        <div className="relative" style={{ width: timelineWidth, height: RULER_HEIGHT }}>
          <RulerMarkers duration={duration} zoomLevel={zoomLevel} />
          {/* Beat markers */}
          {beatAnalysis?.beats.map((beat) => (
            <div
              key={beat}
              className="absolute top-0 h-full w-px bg-purple-500/20"
              style={{ left: beat * zoomLevel }}
            />
          ))}
        </div>
      </div>

      {/* Tracks + Playhead */}
      <div
        ref={containerRef}
        className="relative flex-1 overflow-auto"
        style={{ minHeight: trackCount * TRACK_HEIGHT + 16 }}
      >
        <div className="relative" style={{ width: timelineWidth, minWidth: "100%" }}>
          {/* Track backgrounds */}
          {Array.from({ length: trackCount }).map((_, i) => (
            <div
              key={i}
              className={cn(
                "absolute left-0 right-0 border-b border-white/5",
                i % 2 === 0 ? "bg-white/[0.01]" : "bg-transparent",
              )}
              style={{ top: i * TRACK_HEIGHT, height: TRACK_HEIGHT }}
            />
          ))}

          {/* Beat grid lines */}
          {beatAnalysis?.beats.map((beat) => (
            <div
              key={beat}
              className="absolute top-0 bottom-0 w-px bg-purple-500/10"
              style={{ left: beat * zoomLevel }}
            />
          ))}

          {/* Bass drop markers */}
          {beatAnalysis?.bassDrops.map((bd) => (
            <div
              key={bd}
              className="absolute top-0 bottom-0 w-0.5 bg-pink-500/40"
              style={{ left: bd * zoomLevel }}
            />
          ))}

          {/* Clips */}
          {clips.map((clip) => (
            <ClipBlock
              key={clip.id}
              clip={clip}
              zoomLevel={zoomLevel}
              isSelected={selectedClipId === clip.id}
              onSelect={() => selectClip(clip.id)}
            />
          ))}

          {/* Playhead */}
          <motion.div
            className="pointer-events-none absolute top-0 bottom-0 z-20 flex flex-col items-center"
            style={{ left: playheadTime * zoomLevel }}
            animate={{ left: playheadTime * zoomLevel }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
          >
            <div className="h-3 w-3 -translate-x-1.5 rounded-full bg-white shadow-lg shadow-white/20" />
            <div className="w-px flex-1 bg-white/80 shadow-sm" />
          </motion.div>
        </div>
      </div>

      {/* Bottom info bar */}
      <div className="flex items-center gap-4 border-t border-white/10 bg-[#0a0a0f] px-3 py-1.5 text-xs text-white/30">
        <span>{clips.length} clips</span>
        {beatAnalysis && (
          <>
            <span>•</span>
            <span>{beatAnalysis.bpm.toFixed(1)} BPM</span>
            <span>•</span>
            <span>{beatAnalysis.beats.length} beats</span>
          </>
        )}
        <span className="ml-auto">
          Snap to beats:{" "}
          <span className={snapToBeats ? "text-purple-400" : "text-white/20"}>
            {snapToBeats ? "ON" : "OFF"}
          </span>
        </span>
      </div>
    </div>
  );
}

function RulerMarkers({ duration, zoomLevel }: { duration: number; zoomLevel: number }) {
  let interval: number;
  if (zoomLevel >= 100) {
    interval = 1;
  } else if (zoomLevel >= 40) {
    interval = 5;
  } else {
    interval = 10;
  }
  const markers: number[] = [];
  for (let t = 0; t <= duration; t += interval) markers.push(t);

  return (
    <>
      {markers.map((t) => (
        <div
          key={t}
          className="absolute bottom-0 flex flex-col items-center"
          style={{ left: t * zoomLevel }}
        >
          <div className="h-2 w-px bg-white/20" />
          <span className="mt-0.5 text-[10px] text-white/30">
            {`${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`}
          </span>
        </div>
      ))}
    </>
  );
}

function ClipBlock({
  clip,
  zoomLevel,
  isSelected,
  onSelect,
}: {
  clip: TimelineClip;
  zoomLevel: number;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const width = (clip.endTime - clip.startTime) * zoomLevel;
  const left = clip.startTime * zoomLevel;
  const top = clip.trackIndex * TRACK_HEIGHT + 4;

  return (
    <motion.div
      className={cn(
        "absolute flex cursor-pointer flex-col justify-between overflow-hidden rounded-lg border p-1.5 transition-colors",
        isSelected
          ? "border-purple-500 bg-purple-500/20 shadow-lg shadow-purple-500/20"
          : "border-white/10 bg-white/[0.07] hover:border-white/20",
      )}
      style={{ left, top, width: Math.max(width, 8), height: TRACK_HEIGHT - 8 }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      layout
    >
      {width > 60 && (
        <span className="truncate text-[10px] font-medium text-white/70">
          {clip.mediaFile.fileName}
        </span>
      )}
      {width > 80 && clip.speed !== 1 && (
        <span className="self-end rounded bg-yellow-500/20 px-1 text-[9px] text-yellow-400">
          {clip.speed}×
        </span>
      )}
    </motion.div>
  );
}
