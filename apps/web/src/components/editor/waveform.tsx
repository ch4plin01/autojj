"use client";

import { useEffect, useRef, useState } from "react";
import WaveSurfer from "wavesurfer.js";
import { cn } from "@/lib/utils";

import type { BeatAnalysis } from "@/types";

interface WaveformProps {
  audioUrl: string;
  beats?: number[];
  bassDrops?: number[];
  beatAnalysis?: BeatAnalysis | null;
  isPlaying?: boolean;
  height?: number;
  onSeek?: (time: number) => void;
  onReady?: (duration: number) => void;
  className?: string;
}

export function Waveform({
  audioUrl,
  beats,
  bassDrops,
  beatAnalysis,
  isPlaying = false,
  height = 64,
  onSeek,
  onReady,
  className,
}: WaveformProps) {
  const resolvedBeats = beats ?? beatAnalysis?.beats ?? [];
  const resolvedBassDrops = bassDrops ?? beatAnalysis?.bassDrops ?? [];
  const containerRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [, setProgress] = useState(0);

  useEffect(() => {
    if (!containerRef.current) return;

    let destroyed = false;

    const ws = WaveSurfer.create({
      container: containerRef.current,
      waveColor: "rgba(139, 92, 246, 0.4)",
      progressColor: "rgba(139, 92, 246, 0.9)",
      cursorColor: "#8B5CF6",
      cursorWidth: 2,
      barWidth: 2,
      barGap: 1,
      barRadius: 2,
      height,
      normalize: true,
      interact: true,
    });

    // Fetch the blob ourselves so we control abort — avoids WaveSurfer's
    // internal AbortController causing an unhandled promise rejection.
    fetch(audioUrl)
      .then((r) => r.blob())
      .then((blob) => {
        if (!destroyed) ws.loadBlob(blob);
      })
      .catch(() => {/* component unmounted before fetch completed */});

    ws.on("ready", () => {
      setIsLoading(false);
      onReady?.(ws.getDuration());
    });

    ws.on("timeupdate", (time) => {
      setProgress(time / ws.getDuration());
      onSeek?.(time);
    });

    ws.on("error", () => {/* suppress internal errors on destroy */});

    wsRef.current = ws;

    return () => {
      destroyed = true;
      try { ws.destroy(); } catch { /* noop */ }
      wsRef.current = null;
    };
  }, [audioUrl, onReady, onSeek]);

  // Sync play/pause
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || isLoading) return;
    if (isPlaying) ws.play();
    else ws.pause();
  }, [isPlaying, isLoading]);

  return (
    <div className={cn("relative", className)}>
      {/* Loading */}
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-white/[0.02]">
          <div className="flex gap-1">
            {Array.from({ length: 12 }).map((_, i) => (
              <div
                key={i}
                className="w-1 rounded-full bg-purple-500/40 animate-pulse"
                style={{
                  height: `${16 + Math.sin(i) * 12}px`,
                  animationDelay: `${i * 0.1}s`,
                }}
              />
            ))}
          </div>
        </div>
      )}

      {/* WaveSurfer container */}
      <div ref={containerRef} className="waveform-container rounded-xl" />

      {/* Beat markers overlay */}
      {!isLoading && resolvedBeats.length > 0 && (
        <div className="pointer-events-none absolute inset-0 flex">
          {resolvedBeats.map((beat, i) => {
            const dur = wsRef.current?.getDuration() ?? 1;
            const pct = (beat / dur) * 100;
            return (
              <div
                key={i}
                className="absolute top-0 bottom-0 w-px bg-purple-400/25"
                style={{ left: `${pct}%` }}
              />
            );
          })}
          {resolvedBassDrops.map((bd, i) => {
            const dur = wsRef.current?.getDuration() ?? 1;
            const pct = (bd / dur) * 100;
            return (
              <div
                key={i}
                className="absolute top-0 bottom-0 w-0.5 bg-pink-400/50"
                style={{ left: `${pct}%` }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
