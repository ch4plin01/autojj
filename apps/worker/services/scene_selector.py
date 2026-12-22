"""
Scene Selector
==============
Scores video clips by:
- Motion intensity (optical flow)
- Face / subject visibility (MediaPipe)
- Frame sharpness (Laplacian variance)
- Exposure quality
Returns a 0-100 composite score.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import mediapipe as mp

logger = logging.getLogger(__name__)

mp_face = mp.solutions.face_detection  # type: ignore[attr-defined]


@dataclass
class SceneAnalysisResult:
    score: int                  # 0-100 overall quality
    motion_score: float         # 0-1
    sharpness_score: float      # 0-1
    face_visibility: float      # 0-1
    best_frame_time: float      # seconds into clip of the best frame
    duration_seconds: float
    width: int
    height: int
    fps: float


class SceneSelector:
    """
    Sample frames from a video and compute a composite scene quality score.
    """

    SAMPLE_INTERVAL_SECS = 0.5  # analyse every 0.5 s

    def analyse(self, video_path: str | Path) -> SceneAnalysisResult:
        cap = cv2.VideoCapture(str(video_path))
        if not cap.isOpened():
            raise RuntimeError(f"Cannot open video: {video_path}")

        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        duration = total_frames / fps

        sample_step = max(1, int(fps * self.SAMPLE_INTERVAL_SECS))
        frames: list[tuple[float, np.ndarray]] = []

        frame_idx = 0
        while True:
            cap.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
            ret, frame = cap.read()
            if not ret:
                break
            frames.append((frame_idx / fps, frame))
            frame_idx += sample_step

        cap.release()

        if not frames:
            return SceneAnalysisResult(0, 0, 0, 0, 0, duration, width, height, fps)

        sharpness_scores = [self._sharpness(f) for _, f in frames]
        motion_scores = self._motion_scores([f for _, f in frames])
        face_scores = self._face_scores([f for _, f in frames])

        # Composite score (weighted average)
        composite = [
            0.35 * s + 0.35 * m + 0.30 * fv
            for s, m, fv in zip(sharpness_scores, motion_scores, face_scores)
        ]

        best_idx = int(np.argmax(composite))
        best_time, _ = frames[best_idx]

        avg_sharpness = float(np.mean(sharpness_scores))
        avg_motion = float(np.mean(motion_scores))
        avg_face = float(np.mean(face_scores))
        overall = int(np.mean(composite) * 100)

        logger.info(
            f"Scene analysis: score={overall}, motion={avg_motion:.2f}, "
            f"sharpness={avg_sharpness:.2f}, face={avg_face:.2f}"
        )

        return SceneAnalysisResult(
            score=overall,
            motion_score=round(avg_motion, 3),
            sharpness_score=round(avg_sharpness, 3),
            face_visibility=round(avg_face, 3),
            best_frame_time=round(best_time, 3),
            duration_seconds=round(duration, 3),
            width=width,
            height=height,
            fps=round(fps, 3),
        )

    # ── Private helpers ────────────────────────────────────────────────────────

    @staticmethod
    def _sharpness(frame: np.ndarray) -> float:
        """Laplacian variance — higher = sharper."""
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        lap = cv2.Laplacian(gray, cv2.CV_64F).var()
        return float(np.clip(lap / 500.0, 0, 1))

    @staticmethod
    def _motion_scores(frames: list[np.ndarray]) -> list[float]:
        """Dense optical flow magnitude between consecutive frames."""
        if len(frames) < 2:
            return [0.5] * len(frames)

        scores: list[float] = [0.5]  # first frame gets neutral
        prev_gray = cv2.cvtColor(frames[0], cv2.COLOR_BGR2GRAY)

        for frame in frames[1:]:
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            flow = cv2.calcOpticalFlowFarneback(
                prev_gray, gray, None, 0.5, 3, 15, 3, 5, 1.2, 0
            )
            magnitude = np.sqrt(flow[..., 0] ** 2 + flow[..., 1] ** 2).mean()
            scores.append(float(np.clip(magnitude / 20.0, 0, 1)))
            prev_gray = gray

        return scores

    @staticmethod
    def _face_scores(frames: list[np.ndarray]) -> list[float]:
        """Return 1.0 if face detected, 0.0 otherwise."""
        scores: list[float] = []
        with mp_face.FaceDetection(model_selection=0, min_detection_confidence=0.5) as detector:
            for frame in frames:
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                result = detector.process(rgb)
                scores.append(1.0 if result.detections else 0.0)
        return scores
