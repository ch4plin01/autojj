"""
AutoJJ Worker — FastAPI entrypoint
====================================
Exposes HTTP endpoints called by the ASP.NET Core API via Hangfire.
All heavy work is dispatched to async background tasks.
"""
from __future__ import annotations

import asyncio
import logging
import tempfile
from pathlib import Path
from uuid import UUID

import boto3
import structlog
import uvicorn
from fastapi import BackgroundTasks, FastAPI, Header, HTTPException, status
from pydantic import BaseModel

from config import settings
from services.beat_detector import BeatDetector
from services.render_engine import RenderEngine
from services.scene_selector import SceneSelector

structlog.configure(
    processors=[
        structlog.stdlib.add_log_level,
        structlog.stdlib.PositionalArgumentsFormatter(),
        structlog.processors.TimeStamper(fmt="iso"),
        structlog.dev.ConsoleRenderer(),
    ]
)
logger = structlog.get_logger()

app = FastAPI(title="AutoJJ Worker", version="0.1.0")


def verify_worker_key(x_worker_key: str = Header(...)) -> None:
    if x_worker_key != settings.worker_api_key:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid worker key")


# ── Models ────────────────────────────────────────────────────────────────────

class BeatAnalysisRequest(BaseModel):
    project_id: UUID
    audio_storage_key: str


class SceneAnalysisRequest(BaseModel):
    project_id: UUID
    media_file_id: UUID
    video_storage_key: str


class RenderRequest(BaseModel):
    render_job_id: UUID


# ── Endpoints ─────────────────────────────────────────────────────────────────

@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}


@app.post("/analyze/beat", status_code=status.HTTP_202_ACCEPTED)
async def analyze_beat(
    request: BeatAnalysisRequest,
    background_tasks: BackgroundTasks,
    x_worker_key: str = Header(...),
) -> dict:
    verify_worker_key(x_worker_key)
    background_tasks.add_task(
        _run_beat_analysis,
        str(request.project_id),
        request.audio_storage_key,
    )
    return {"message": "Beat analysis queued"}


@app.post("/analyze/scene", status_code=status.HTTP_202_ACCEPTED)
async def analyze_scene(
    request: SceneAnalysisRequest,
    background_tasks: BackgroundTasks,
    x_worker_key: str = Header(...),
) -> dict:
    verify_worker_key(x_worker_key)
    background_tasks.add_task(
        _run_scene_analysis,
        str(request.project_id),
        str(request.media_file_id),
        request.video_storage_key,
    )
    return {"message": "Scene analysis queued"}


@app.post("/render", status_code=status.HTTP_202_ACCEPTED)
async def render(
    request: RenderRequest,
    background_tasks: BackgroundTasks,
    x_worker_key: str = Header(...),
) -> dict:
    verify_worker_key(x_worker_key)
    background_tasks.add_task(_run_render, str(request.render_job_id))
    return {"message": "Render queued"}


# ── Background task implementations ──────────────────────────────────────────

async def _run_beat_analysis(project_id: str, audio_key: str) -> None:
    import httpx

    log = logger.bind(project_id=project_id, audio_key=audio_key)
    log.info("beat_analysis.start")

    s3 = boto3.client(
        "s3",
        endpoint_url=settings.storage_endpoint,
        aws_access_key_id=settings.storage_access_key,
        aws_secret_access_key=settings.storage_secret_key,
    )

    with tempfile.NamedTemporaryFile(suffix=Path(audio_key).suffix, delete=False) as tmp:
        s3.download_file(settings.storage_bucket, audio_key, tmp.name)
        audio_path = tmp.name

    try:
        detector = BeatDetector()
        result = detector.analyse(audio_path)

        payload = {
            "bpm": result.bpm,
            "beats": result.beats,
            "chorus": result.chorus,
            "bassDrops": result.bass_drops,
            "intensity": result.intensity,
            "genre": result.genre,
            "durationSeconds": result.duration_seconds,
        }

        async with httpx.AsyncClient(base_url=settings.api_base_url) as client:
            resp = await client.post(
                f"/api/projects/{project_id}/beat-analysis",
                json=payload,
                headers={"X-Worker-Key": settings.worker_api_key},
            )
            resp.raise_for_status()

        log.info("beat_analysis.complete", bpm=result.bpm, beats=len(result.beats))

    except Exception as exc:
        log.error("beat_analysis.failed", error=str(exc))
    finally:
        Path(audio_path).unlink(missing_ok=True)


async def _run_scene_analysis(
    project_id: str, media_file_id: str, video_key: str
) -> None:
    import httpx

    log = logger.bind(project_id=project_id, media_file_id=media_file_id)
    log.info("scene_analysis.start")

    s3 = boto3.client(
        "s3",
        endpoint_url=settings.storage_endpoint,
        aws_access_key_id=settings.storage_access_key,
        aws_secret_access_key=settings.storage_secret_key,
    )

    with tempfile.NamedTemporaryFile(suffix=Path(video_key).suffix, delete=False) as tmp:
        s3.download_file(settings.storage_bucket, video_key, tmp.name)
        video_path = tmp.name

    try:
        selector = SceneSelector()
        result = selector.analyse(video_path)

        payload = {
            "sceneScore": result.score,
            "durationSeconds": result.duration_seconds,
            "width": result.width,
            "height": result.height,
            "fps": result.fps,
        }

        async with httpx.AsyncClient(base_url=settings.api_base_url) as client:
            resp = await client.patch(
                f"/api/projects/{project_id}/media/{media_file_id}/metadata",
                json=payload,
                headers={"X-Worker-Key": settings.worker_api_key},
            )
            resp.raise_for_status()

        log.info("scene_analysis.complete", score=result.score)

    except Exception as exc:
        log.error("scene_analysis.failed", error=str(exc))
    finally:
        Path(video_path).unlink(missing_ok=True)


async def _run_render(render_job_id: str) -> None:
    log = logger.bind(render_job_id=render_job_id)
    log.info("render.start")
    try:
        engine = RenderEngine()
        output_key = await engine.render(render_job_id)
        log.info("render.complete", output_key=output_key)
    except Exception as exc:
        log.error("render.failed", error=str(exc))


if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
