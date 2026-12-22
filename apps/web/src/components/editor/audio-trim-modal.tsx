"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Play, Pause, Scissors, Music } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface AudioTrimModalProps {
  isOpen: boolean;
  audioUrl: string;
  audioName: string;
  onClose: () => void;
  /** Called with { trimStart, trimEnd } in seconds */
  onConfirm: (trimStart: number, trimEnd: number) => void;
}

function fmt(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const ms = Math.floor((s % 1) * 10);
  return `${m}:${sec.toString().padStart(2, "0")}.${ms}`;
}

export function AudioTrimModal({ isOpen, audioUrl, audioName, onClose, onConfirm }: AudioTrimModalProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [dragging, setDragging] = useState<"start" | "end" | "playhead" | null>(null);

  // Load audio + decode waveform
  useEffect(() => {
    if (!isOpen || !audioUrl) return;
    const audio = new Audio(audioUrl);
    audioRef.current = audio;

    audio.addEventListener("loadedmetadata", () => {
      setDuration(audio.duration);
      setTrimEnd(audio.duration);
      setTrimStart(0);
      setCurrentTime(0);
    });

    audio.addEventListener("timeupdate", () => {
      setCurrentTime(audio.currentTime);
      // Auto-stop at trim end
      if (audio.currentTime >= (trimEnd || audio.duration)) {
        audio.pause();
        audio.currentTime = trimStart;
        setIsPlaying(false);
      }
    });

    audio.addEventListener("ended", () => {
      setIsPlaying(false);
      audio.currentTime = trimStart;
    });

    // Decode waveform via Web Audio API
    fetch(audioUrl)
      .then((r) => r.arrayBuffer())
      .then((buf) => {
        const ctx = new OfflineAudioContext(1, 1, 44100);
        return ctx.decodeAudioData(buf);
      })
      .then((decoded) => {
        const raw = decoded.getChannelData(0);
        const bars = 200;
        const chunk = Math.floor(raw.length / bars);
        const peaks: number[] = [];
        for (let i = 0; i < bars; i++) {
          let max = 0;
          for (let j = 0; j < chunk; j++) {
            const v = Math.abs(raw[i * chunk + j] ?? 0);
            if (v > max) max = v;
          }
          peaks.push(max);
        }
        setWaveform(peaks);
      })
      .catch(() => {/* ignore decode errors */});

    return () => {
      audio.pause();
      audioRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, audioUrl]);

  // Sync trimEnd ref for timeupdate closure
  const trimEndRef = useRef(trimEnd);
  const trimStartRef = useRef(trimStart);
  useEffect(() => { trimEndRef.current = trimEnd; }, [trimEnd]);
  useEffect(() => { trimStartRef.current = trimStart; }, [trimStart]);

  // Draw waveform on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || waveform.length === 0 || duration === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const startRatio = trimStart / duration;
    const endRatio = trimEnd / duration;
    const playRatio = currentTime / duration;

    waveform.forEach((peak, i) => {
      const x = (i / waveform.length) * W;
      const barW = W / waveform.length - 0.5;
      const barH = peak * H * 0.85;
      const ratio = i / waveform.length;

      const inRange = ratio >= startRatio && ratio <= endRatio;
      const isPast = ratio <= playRatio && inRange;

      ctx.fillStyle = isPast
        ? "rgba(139,92,246,0.95)"
        : inRange
          ? "rgba(139,92,246,0.45)"
          : "rgba(255,255,255,0.08)";

      ctx.beginPath();
      ctx.roundRect(x, (H - barH) / 2, Math.max(barW, 1), barH, 1);
      ctx.fill();
    });
  }, [waveform, trimStart, trimEnd, currentTime, duration]);

  const posToTime = useCallback((clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || duration === 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  }, [duration]);

  const onMouseMove = useCallback((e: MouseEvent) => {
    if (!dragging) return;
    const t = posToTime(e.clientX);
    if (dragging === "start") {
      setTrimStart(Math.min(t, trimEndRef.current - 1));
    } else if (dragging === "end") {
      setTrimEnd(Math.max(t, trimStartRef.current + 1));
    } else if (dragging === "playhead") {
      const clamped = Math.max(trimStartRef.current, Math.min(trimEndRef.current, t));
      if (audioRef.current) audioRef.current.currentTime = clamped;
    }
  }, [dragging, posToTime]);

  const onMouseUp = useCallback(() => setDragging(null), []);

  useEffect(() => {
    if (dragging) {
      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    }
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [dragging, onMouseMove, onMouseUp]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      if (audio.currentTime < trimStart || audio.currentTime >= trimEnd) {
        audio.currentTime = trimStart;
      }
      audio.play().catch(() => {});
      setIsPlaying(true);
    }
  };

  const handleConfirm = () => {
    audioRef.current?.pause();
    onConfirm(trimStart, trimEnd);
  };

  const trimDuration = trimEnd - trimStart;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#0f0f1a] p-6 shadow-2xl"
            initial={{ scale: 0.94, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.94, y: 20 }}
          >
            {/* Header */}
            <div className="mb-5 flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-500/20">
                <Scissors className="h-4 w-4 text-purple-400" />
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="text-base font-bold text-white">Trim Audio</h2>
                <p className="truncate text-xs text-white/40">{audioName}</p>
              </div>
              <button title="Close" onClick={onClose} className="text-white/30 hover:text-white/60 transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Info bar */}
            <div className="mb-4 flex items-center gap-4 rounded-xl bg-white/5 px-4 py-2.5 text-xs text-white/50">
              <span className="flex items-center gap-1.5">
                <Music className="h-3.5 w-3.5 text-purple-400" />
                Total: <span className="text-white font-medium">{fmt(duration)}</span>
              </span>
              <span className="h-3 w-px bg-white/10" />
              <span>
                Start: <span className="font-mono text-purple-300">{fmt(trimStart)}</span>
              </span>
              <span className="h-3 w-px bg-white/10" />
              <span>
                End: <span className="font-mono text-purple-300">{fmt(trimEnd)}</span>
              </span>
              <span className="h-3 w-px bg-white/10" />
              <span>
                Selected: <span className="font-semibold text-white">{fmt(trimDuration)}</span>
              </span>
            </div>

            {/* Waveform + handles */}
            <div
              ref={containerRef}
              className="relative mb-2 h-28 cursor-crosshair select-none rounded-xl bg-[#080810] overflow-hidden"
            >
              <canvas
                ref={canvasRef}
                width={640}
                height={112}
                className="absolute inset-0 h-full w-full"
              />

              {duration > 0 && (
                <>
                  {/* Dimmed zones outside trim */}
                  <div
                    className="absolute top-0 bottom-0 left-0 bg-black/50"
                    style={{ width: `${(trimStart / duration) * 100}%` }}
                  />
                  <div
                    className="absolute top-0 bottom-0 right-0 bg-black/50"
                    style={{ width: `${((duration - trimEnd) / duration) * 100}%` }}
                  />

                  {/* Trim range border */}
                  <div
                    className="absolute top-0 bottom-0 border-t-2 border-b-2 border-purple-500/60 pointer-events-none"
                    style={{
                      left: `${(trimStart / duration) * 100}%`,
                      width: `${((trimEnd - trimStart) / duration) * 100}%`,
                    }}
                  />

                  {/* Start handle */}
                  <div
                    className="absolute top-0 bottom-0 w-3 cursor-ew-resize flex items-center justify-center group"
                    style={{ left: `calc(${(trimStart / duration) * 100}% - 6px)` }}
                    onMouseDown={(e) => { e.preventDefault(); setDragging("start"); }}
                  >
                    <div className="h-full w-1 rounded-full bg-purple-500 group-hover:bg-purple-400 transition-colors" />
                    <div className="absolute top-1/2 -translate-y-1/2 flex h-6 w-5 items-center justify-center rounded bg-purple-500 text-[9px] font-bold text-white shadow-lg">
                      ◀
                    </div>
                  </div>

                  {/* End handle */}
                  <div
                    className="absolute top-0 bottom-0 w-3 cursor-ew-resize flex items-center justify-center group"
                    style={{ left: `calc(${(trimEnd / duration) * 100}% - 6px)` }}
                    onMouseDown={(e) => { e.preventDefault(); setDragging("end"); }}
                  >
                    <div className="h-full w-1 rounded-full bg-purple-500 group-hover:bg-purple-400 transition-colors" />
                    <div className="absolute top-1/2 -translate-y-1/2 flex h-6 w-5 items-center justify-center rounded bg-purple-500 text-[9px] font-bold text-white shadow-lg">
                      ▶
                    </div>
                  </div>

                  {/* Playhead */}
                  <div
                    className="absolute top-0 bottom-0 w-0.5 cursor-col-resize bg-white/80"
                    style={{ left: `${(currentTime / duration) * 100}%` }}
                    onMouseDown={(e) => { e.preventDefault(); setDragging("playhead"); }}
                  >
                    <div className="absolute -top-0 left-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full bg-white shadow" />
                  </div>
                </>
              )}
            </div>

            {/* Seek slider */}
            <input
              aria-label="Seek position"
              title="Seek"
              type="range"
              min={0}
              max={duration || 1}
              step={0.01}
              value={currentTime}
              onChange={(e) => {
                const t = parseFloat(e.target.value);
                if (audioRef.current) audioRef.current.currentTime = t;
                setCurrentTime(t);
              }}
              className="mb-5 w-full accent-purple-500"
            />

            {/* Controls */}
            <div className="flex items-center gap-3">
              <button
                onClick={togglePlay}
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors",
                  isPlaying ? "bg-purple-600 text-white" : "bg-white/10 text-white/70 hover:bg-white/15",
                )}
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>

              <div className="flex-1 text-xs text-white/30">
                Drag the <span className="text-purple-400">◀ ▶ handles</span> to set start & end · Play to preview
              </div>

              <Button variant="ghost" onClick={onClose}>Cancel</Button>
              <Button onClick={handleConfirm} disabled={trimDuration < 0.5} className="gap-2">
                <Scissors className="h-4 w-4" /> Use this section
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
