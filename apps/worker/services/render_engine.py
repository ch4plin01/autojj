"""
Render Engine
=============
Orchestrates the full FFmpeg render pipeline:
1. Load timeline JSON from API
2. For each clip: trim, apply speed, apply camera motion
3. Apply transitions between clips
4. Composite with audio (volume, music sync)
5. Apply global color grade + effects
6. Encode to H.264/MP4
7. Upload output to R2
"""
from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path
from typing import Any

import boto3
import httpx

from config import settings

logger = logging.getLogger(__name__)


class RenderEngine:
    def __init__(self) -> None:
        self.s3 = boto3.client(
            "s3",
            endpoint_url=settings.storage_endpoint,
            aws_access_key_id=settings.storage_access_key,
            aws_secret_access_key=settings.storage_secret_key,
        )

    async def render(self, render_job_id: str) -> str:
        """
        Full render pipeline. Returns the storage key of the output file.
        """
        work_dir = Path(tempfile.mkdtemp(prefix=f"render_{render_job_id}_"))
        try:
            await self._report_progress(render_job_id, "compositing", 5)

            # 1. Fetch render job details from API
            job = await self._fetch_render_job(render_job_id)
            project_id = job["projectId"]
            config = job["renderConfig"]
            timeline = job["timeline"]

            # 2. Download all required media
            await self._report_progress(render_job_id, "compositing", 15)
            clip_paths = await self._download_clips(timeline["clips"], work_dir)

            # 3. Build per-clip FFmpeg segments
            await self._report_progress(render_job_id, "compositing", 30)
            segment_paths = await self._process_clips(timeline["clips"], clip_paths, work_dir, config)

            # 4. Concatenate with transitions
            await self._report_progress(render_job_id, "encoding", 55)
            concat_path = await self._concat_with_transitions(
                timeline["clips"], segment_paths, work_dir, config
            )

            # 5. Mix audio
            await self._report_progress(render_job_id, "encoding", 70)
            audio_key = job.get("audioStorageKey")
            output_path = await self._mix_audio(concat_path, audio_key, work_dir, config)

            # 6. Apply global color grade
            await self._report_progress(render_job_id, "encoding", 85)
            final_path = await self._apply_color_grade(output_path, work_dir, config)

            # 7. Upload to storage
            await self._report_progress(render_job_id, "uploading", 92)
            output_key = f"projects/{project_id}/renders/{render_job_id}.mp4"
            self.s3.upload_file(str(final_path), settings.storage_bucket, output_key)

            await self._report_progress(render_job_id, "completed", 100, output_key=output_key)
            return output_key

        except Exception as exc:
            logger.error(f"Render failed for job {render_job_id}: {exc}", exc_info=True)
            await self._report_failure(render_job_id, str(exc))
            raise
        finally:
            shutil.rmtree(work_dir, ignore_errors=True)

    # ── Pipeline steps ─────────────────────────────────────────────────────────

    async def _download_clips(
        self, clips: list[dict], work_dir: Path
    ) -> dict[str, Path]:
        paths: dict[str, Path] = {}
        for clip in clips:
            key = clip["mediaFileStorageKey"]
            if key not in paths:
                local = work_dir / f"source_{uuid.uuid4().hex}{Path(key).suffix}"
                self.s3.download_file(settings.storage_bucket, key, str(local))
                paths[key] = local
        return paths

    async def _process_clips(
        self,
        clips: list[dict],
        clip_paths: dict[str, Path],
        work_dir: Path,
        config: dict,
    ) -> list[Path]:
        """Trim, speed-adjust, and apply camera motion per clip."""
        segments: list[Path] = []
        w, h = config["width"], config["height"]

        for i, clip in enumerate(clips):
            src = clip_paths[clip["mediaFileStorageKey"]]
            out = work_dir / f"seg_{i:04d}.mp4"
            in_point = clip.get("clipInPoint", 0)
            duration = clip["clipOutPoint"] - in_point
            speed = clip.get("speed", 1.0)

            vf_filters = [
                f"scale={w}:{h}:force_original_aspect_ratio=increase",
                f"crop={w}:{h}",
            ]

            # Camera motion
            motion = clip.get("cameraMotion")
            if motion:
                vf_filters.append(self._camera_motion_filter(motion, w, h))

            # Speed
            if speed != 1.0:
                vf_filters.append(f"setpts={1/speed:.4f}*PTS")

            vf = ",".join(vf_filters)
            cmd = [
                "ffmpeg", "-y",
                "-ss", str(in_point),
                "-t", str(duration / speed),
                "-i", str(src),
                "-vf", vf,
                "-r", str(config["fps"]),
                "-c:v", "libx264",
                "-preset", settings.ffmpeg_preset,
                "-crf", "18",
                "-an",
                str(out),
            ]
            self._run(cmd)
            segments.append(out)

        return segments

    async def _concat_with_transitions(
        self,
        clips: list[dict],
        segments: list[Path],
        work_dir: Path,
        config: dict,
    ) -> Path:
        """Concatenate segments with xfade transitions."""
        if len(segments) == 1:
            return segments[0]

        current = segments[0]
        for i in range(1, len(segments)):
            out = work_dir / f"joined_{i:04d}.mp4"
            clip_meta = clips[i - 1]
            transition = clip_meta.get("transitionOut") or {"type": "none"}
            t_type = transition.get("type", "none")
            t_dur = float(transition.get("durationSeconds", 0.1))
            xfade_filter = self._transition_to_xfade(t_type)

            prev_duration = self._get_duration(current) - t_dur
            cmd = [
                "ffmpeg", "-y",
                "-i", str(current),
                "-i", str(segments[i]),
                "-filter_complex",
                f"[0][1]xfade=transition={xfade_filter}:duration={t_dur}:offset={prev_duration}",
                "-c:v", "libx264",
                "-preset", settings.ffmpeg_preset,
                "-crf", "18",
                str(out),
            ]
            self._run(cmd)
            current = out

        return current

    async def _mix_audio(
        self, video_path: Path, audio_key: str | None, work_dir: Path, config: dict
    ) -> Path:
        if not audio_key:
            return video_path

        audio_local = work_dir / f"audio{Path(audio_key).suffix}"
        self.s3.download_file(settings.storage_bucket, audio_key, str(audio_local))

        out = work_dir / "with_audio.mp4"
        video_dur = self._get_duration(video_path)
        cmd = [
            "ffmpeg", "-y",
            "-i", str(video_path),
            "-i", str(audio_local),
            "-t", str(video_dur),
            "-map", "0:v",
            "-map", "1:a",
            "-shortest",
            "-c:v", "copy",
            "-c:a", "aac",
            "-b:a", "192k",
            str(out),
        ]
        self._run(cmd)
        return out

    async def _apply_color_grade(
        self, video_path: Path, work_dir: Path, config: dict
    ) -> Path:
        """Apply global contrast/saturation based on template config."""
        out = work_dir / "graded.mp4"
        # Basic: eq filter; in production use LUT files
        cmd = [
            "ffmpeg", "-y",
            "-i", str(video_path),
            "-vf", "eq=contrast=1.1:saturation=1.2:brightness=0.02",
            "-c:v", "libx264",
            "-preset", settings.ffmpeg_preset,
            "-crf", "18",
            "-c:a", "copy",
            str(out),
        ]
        self._run(cmd)
        return out

    # ── Utilities ──────────────────────────────────────────────────────────────

    @staticmethod
    def _camera_motion_filter(motion: dict, w: int, h: int) -> str:
        motion_type = motion.get("type", "")
        intensity = float(motion.get("intensity", 0.3))
        zoom = 1 + intensity * 0.15
        if motion_type == "zoom_in":
            return f"zoompan=z='min(zoom+{intensity*0.001:.4f},{zoom})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s={w}x{h}"
        if motion_type == "zoom_out":
            return f"zoompan=z='max(zoom-{intensity*0.001:.4f},1.0)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s={w}x{h}"
        if motion_type == "pan_left":
            return f"crop=iw/{zoom}:ih,scale={w}:{h}"
        if motion_type == "handheld":
            return f"crop=iw*0.95:ih*0.95,scale={w}:{h},vidstabdetect"
        return f"scale={w}:{h}"

    @staticmethod
    def _transition_to_xfade(t_type: str) -> str:
        return {
            "flash": "fade",
            "blur": "blurreveal",
            "zoom": "zoomin",
            "shake": "wipetopleft",
            "rgb_split": "horzopen",
            "directional": "slideleft",
            "anime_impact": "dissolve",
            "motion_blur": "fade",
        }.get(t_type, "fade")

    @staticmethod
    def _get_duration(path: Path) -> float:
        result = subprocess.run(
            ["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", str(path)],
            capture_output=True, text=True, check=True,
        )
        info = json.loads(result.stdout)
        return float(info["format"]["duration"])

    @staticmethod
    def _run(cmd: list[str]) -> None:
        logger.debug(f"FFmpeg: {' '.join(cmd)}")
        result = subprocess.run(cmd, capture_output=True, text=True)
        if result.returncode != 0:
            raise RuntimeError(f"FFmpeg error:\n{result.stderr[-2000:]}")

    async def _fetch_render_job(self, render_job_id: str) -> dict:
        async with httpx.AsyncClient(base_url=settings.api_base_url) as client:
            resp = await client.get(
                f"/api/render-jobs/{render_job_id}",
                headers={"X-Worker-Key": settings.worker_api_key},
            )
            resp.raise_for_status()
            return resp.json()["data"]

    async def _report_progress(
        self,
        render_job_id: str,
        status: str,
        progress: int,
        output_key: str | None = None,
    ) -> None:
        async with httpx.AsyncClient(base_url=settings.api_base_url) as client:
            payload: dict[str, Any] = {"status": status, "progress": progress}
            if output_key:
                payload["outputKey"] = output_key
            await client.patch(
                f"/api/render-jobs/{render_job_id}/progress",
                json=payload,
                headers={"X-Worker-Key": settings.worker_api_key},
            )

    async def _report_failure(self, render_job_id: str, error: str) -> None:
        async with httpx.AsyncClient(base_url=settings.api_base_url) as client:
            await client.patch(
                f"/api/render-jobs/{render_job_id}/fail",
                json={"errorMessage": error},
                headers={"X-Worker-Key": settings.worker_api_key},
            )
