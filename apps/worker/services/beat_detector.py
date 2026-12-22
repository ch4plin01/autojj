"""
Beat Detection Service
======================
Analyses an audio file and extracts:
- BPM (tempo)
- Beat timestamps
- Chorus / section timestamps
- Bass drop timestamps
- Per-frame intensity curve
- Estimated genre

Uses librosa as the primary engine with aubio as fallback.
"""
from __future__ import annotations

import io
import logging
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING

import aubio
import librosa
import numpy as np
import soundfile as sf

logger = logging.getLogger(__name__)


@dataclass
class BeatAnalysisResult:
    bpm: float
    beats: list[float]          # beat timestamps in seconds
    chorus: list[float]         # chorus start times
    bass_drops: list[float]     # bass drop timestamps
    intensity: list[dict]       # [{time, value}] — 0-1 per frame
    genre: str
    duration_seconds: float


class BeatDetector:
    """
    Adaptive beat detector.
    Strategy:
      1. Load audio with librosa
      2. Detect BPM and beat frames
      3. Compute spectral novelty for bass drops
      4. Segment audio into structural sections (chorus detection)
      5. Estimate genre from tempo + spectral profile
    """

    def __init__(
        self,
        hop_length: int = 512,
        sr: int = 22_050,
    ) -> None:
        self.hop_length = hop_length
        self.sr = sr

    def analyse(self, audio_path: str | Path) -> BeatAnalysisResult:
        logger.info(f"Analysing beat: {audio_path}")
        y, sr = librosa.load(str(audio_path), sr=self.sr, mono=True)
        duration = librosa.get_duration(y=y, sr=sr)

        # ── BPM + Beats ────────────────────────────────────────────────────────
        tempo, beat_frames = librosa.beat.beat_track(
            y=y, sr=sr, hop_length=self.hop_length, units="frames"
        )
        bpm = float(tempo[0] if hasattr(tempo, "__len__") else tempo)
        beat_times = librosa.frames_to_time(
            beat_frames, sr=sr, hop_length=self.hop_length
        ).tolist()

        # ── Intensity curve (RMS energy, 1 value per beat interval) ──────────
        rms = librosa.feature.rms(y=y, hop_length=self.hop_length)[0]
        rms_norm = self._normalise(rms)
        times = librosa.frames_to_time(
            np.arange(len(rms_norm)), sr=sr, hop_length=self.hop_length
        )
        # Downsample to ~4 fps
        downsample = max(1, self.sr // (self.hop_length * 4))
        intensity = [
            {"time": float(t), "value": float(v)}
            for t, v in zip(times[::downsample], rms_norm[::downsample])
        ]

        # ── Bass drops (sub-bass energy spikes) ───────────────────────────────
        bass_drops = self._detect_bass_drops(y, sr, beat_times)

        # ── Chorus / section detection ────────────────────────────────────────
        chorus = self._detect_chorus(y, sr)

        # ── Genre estimation ──────────────────────────────────────────────────
        genre = self._estimate_genre(bpm, y, sr)

        logger.info(
            f"Beat analysis complete: {bpm:.1f} BPM, {len(beat_times)} beats, "
            f"genre={genre}, duration={duration:.1f}s"
        )

        return BeatAnalysisResult(
            bpm=round(bpm, 2),
            beats=[round(b, 4) for b in beat_times],
            chorus=[round(c, 4) for c in chorus],
            bass_drops=[round(bd, 4) for bd in bass_drops],
            intensity=intensity,
            genre=genre,
            duration_seconds=round(duration, 3),
        )

    # ── Private helpers ────────────────────────────────────────────────────────

    def _detect_bass_drops(
        self, y: np.ndarray, sr: int, beat_times: list[float]
    ) -> list[float]:
        """
        Detect bass drops by finding frames where sub-bass energy (20-200 Hz)
        spikes significantly above the rolling mean.
        """
        D = np.abs(librosa.stft(y, hop_length=self.hop_length))
        freqs = librosa.fft_frequencies(sr=sr)
        bass_mask = (freqs >= 20) & (freqs <= 200)
        bass_energy = D[bass_mask, :].mean(axis=0)

        rolling_mean = np.convolve(bass_energy, np.ones(43) / 43, mode="same")
        spike = bass_energy / (rolling_mean + 1e-6)
        threshold = np.percentile(spike, 95)

        spike_frames = np.where(spike > threshold)[0]
        spike_times = librosa.frames_to_time(
            spike_frames, sr=sr, hop_length=self.hop_length
        )

        # Keep only spikes near a beat (within 100 ms)
        drops: list[float] = []
        for t in spike_times:
            if any(abs(t - b) < 0.1 for b in beat_times):
                if not drops or t - drops[-1] > 1.0:  # min 1 s between drops
                    drops.append(float(t))

        return drops

    def _detect_chorus(self, y: np.ndarray, sr: int) -> list[float]:
        """
        Use librosa's structural segmentation to find repeated sections
        (likely chorus).  Returns start times of the most prominent section.
        """
        try:
            mfcc = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=13)
            bounds = librosa.segment.agglomerative(mfcc, k=8)
            bound_times = librosa.frames_to_time(bounds, sr=sr).tolist()
            # Heuristic: chorus usually starts after 25% of the track
            total = librosa.get_duration(y=y, sr=sr)
            return [t for t in bound_times if t > total * 0.25][:4]
        except Exception as exc:
            logger.warning(f"Chorus detection failed: {exc}")
            return []

    @staticmethod
    def _normalise(arr: np.ndarray) -> np.ndarray:
        mn, mx = arr.min(), arr.max()
        if mx - mn < 1e-9:
            return np.zeros_like(arr)
        return (arr - mn) / (mx - mn)

    @staticmethod
    def _estimate_genre(bpm: float, y: np.ndarray, sr: int) -> str:
        """Rule-based genre estimation from tempo + spectral centroid."""
        centroid = float(librosa.feature.spectral_centroid(y=y, sr=sr).mean())

        if bpm > 160:
            return "hardstyle"
        if 140 <= bpm <= 160:
            return "edm" if centroid > 3000 else "phonk"
        if 120 <= bpm < 140:
            return "phonk" if centroid < 2500 else "edm"
        if 100 <= bpm < 120:
            return "hiphop"
        if 80 <= bpm < 100:
            return "anime" if centroid > 3500 else "cinematic"
        return "slow_edit"
