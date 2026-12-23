use crate::config::AppConfig;
use crate::db::Store;
use crate::error::{AppError, AppResult};
use crate::models::{MediaFile, RenderConfig};
use crate::storage::StorageService;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::process::Command;
use tokio::sync::Semaphore;
use uuid::Uuid;

#[derive(Debug, Clone, Default)]
pub struct MediaProbe {
    pub duration_seconds: Option<f64>,
    pub width: Option<i32>,
    pub height: Option<i32>,
    pub fps: Option<f64>,
}

pub async fn probe_media(path: &Path, ffprobe_bin: &str) -> AppResult<MediaProbe> {
    let output = Command::new(ffprobe_bin)
        .args([
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(path)
        .output()
        .await
        .map_err(|e| AppError::Internal(format!("ffprobe failed to spawn: {e}")))?;

    if !output.status.success() {
        return Ok(MediaProbe::default());
    }

    let val: serde_json::Value = match serde_json::from_slice(&output.stdout) {
        Ok(v) => v,
        Err(_) => return Ok(MediaProbe::default()),
    };

    let duration_seconds = val
        .get("format")
        .and_then(|f| f.get("duration"))
        .and_then(|d| d.as_str())
        .and_then(|s| s.parse::<f64>().ok());

    let mut width = None;
    let mut height = None;
    let mut fps = None;

    if let Some(streams) = val.get("streams").and_then(|s| s.as_array()) {
        if let Some(video) = streams
            .iter()
            .find(|s| s.get("codec_type").and_then(|t| t.as_str()) == Some("video"))
        {
            width = video
                .get("width")
                .and_then(|w| w.as_i64())
                .map(|w| w as i32);
            height = video
                .get("height")
                .and_then(|h| h.as_i64())
                .map(|h| h as i32);
            fps = video
                .get("r_frame_rate")
                .and_then(|r| r.as_str())
                .and_then(parse_frame_rate);
        }
    }

    Ok(MediaProbe {
        duration_seconds,
        width,
        height,
        fps,
    })
}

fn parse_frame_rate(raw: &str) -> Option<f64> {
    if let Some((n, d)) = raw.split_once('/') {
        let num = n.parse::<f64>().ok()?;
        let den = d.parse::<f64>().ok()?;
        if den > 0.0 {
            return Some(((num / den) * 100.0).round() / 100.0);
        }
    }
    raw.parse::<f64>().ok()
}

pub async fn check_ffmpeg_version(ffmpeg_bin: &str) -> Option<String> {
    let output = Command::new(ffmpeg_bin)
        .arg("-version")
        .output()
        .await
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout.lines().next().map(|l| l.trim().to_string())
}

#[derive(Clone)]
pub struct RenderOrchestrator {
    store: Store,
    storage: StorageService,
    config: Arc<AppConfig>,
    semaphore: Arc<Semaphore>,
}

impl RenderOrchestrator {
    pub fn new(store: Store, storage: StorageService, config: Arc<AppConfig>) -> Self {
        let max_permits = config.max_concurrent_renders.max(1);
        Self {
            store,
            storage,
            config,
            semaphore: Arc::new(Semaphore::new(max_permits)),
        }
    }

    pub fn spawn_render(&self, job_id: Uuid, project_id: Uuid, render_config: RenderConfig) {
        let this = self.clone();
        tokio::spawn(async move {
            let permit = match this.semaphore.clone().acquire_owned().await {
                Ok(p) => p,
                Err(_) => {
                    let _ = this
                        .store
                        .fail_render_job(job_id, "Render queue closed")
                        .await;
                    return;
                }
            };

            let _ = this.store.set_project_status(project_id, "rendering").await;
            let result = this.run_pipeline(job_id, project_id, render_config).await;
            drop(permit);

            match result {
                Ok(output_url) => {
                    tracing::info!(%job_id, %project_id, %output_url, "render job completed");
                    let _ = this.store.complete_render_job(job_id, &output_url).await;
                    let _ = this.store.set_project_status(project_id, "completed").await;
                }
                Err(err) => {
                    let msg = err.to_string();
                    tracing::error!(%job_id, %project_id, error = %msg, "render job failed");
                    let _ = this.store.fail_render_job(job_id, &msg).await;
                    let _ = this.store.set_project_status(project_id, "failed").await;
                }
            }
        });
    }

    async fn run_pipeline(
        &self,
        job_id: Uuid,
        project_id: Uuid,
        cfg: RenderConfig,
    ) -> AppResult<String> {
        let project = self
            .store
            .get_project_internal(project_id)
            .await?
            .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;

        let media = self.store.list_media_files(project_id).await?;
        let visual_clips: Vec<MediaFile> = media
            .iter()
            .filter(|m| m.media_type == "video" || m.media_type == "image")
            .cloned()
            .collect();

        if visual_clips.is_empty() {
            return Err(AppError::BadRequest(
                "No video or image clips uploaded for this project".to_string(),
            ));
        }

        let audio_file = media.iter().find(|m| m.media_type == "audio").cloned();

        self.store
            .update_render_progress(job_id, "compositing", 10)
            .await?;

        let width = cfg.width.clamp(128, 3840) & !1;
        let height = cfg.height.clamp(128, 3840) & !1;
        let fps = cfg.fps.clamp(15, 60);
        let crf = match cfg.quality.as_str() {
            "draft" => "28",
            "high" => "18",
            _ => "23",
        };
        let preset = match cfg.quality.as_str() {
            "draft" => "ultrafast",
            "high" => "medium",
            _ => "veryfast",
        };

        // Scratch directory inside data_dir/tmp/{job_id}
        let work_dir = self.storage.data_dir().join("tmp").join(job_id.to_string());
        tokio::fs::create_dir_all(&work_dir).await?;

        let res = self
            .build_segments_and_concat(
                job_id,
                &project.beat_analysis,
                project.template_id.as_deref(),
                &visual_clips,
                audio_file.as_ref(),
                &work_dir,
                width,
                height,
                fps,
                crf,
                preset,
            )
            .await;

        let _ = tokio::fs::remove_dir_all(&work_dir).await;
        res
    }

    #[allow(clippy::too_many_arguments)]
    async fn build_segments_and_concat(
        &self,
        job_id: Uuid,
        beat_analysis: &Option<crate::models::BeatAnalysis>,
        template_id: Option<&str>,
        visual_clips: &[MediaFile],
        audio_file: Option<&MediaFile>,
        work_dir: &Path,
        width: u32,
        height: u32,
        fps: u32,
        crf: &str,
        preset: &str,
    ) -> AppResult<String> {
        let eq_filter = color_grade_filter(template_id);
        let vf = match eq_filter {
            Some(eq) => format!(
                "scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},fps={fps},format=yuv420p,{eq}"
            ),
            None => format!(
                "scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},fps={fps},format=yuv420p"
            ),
        };

        // Build cut schedule: beat intervals if available, else natural clip durations
        let mut plan: Vec<(MediaFile, f64, f64)> = Vec::new();
        if let Some(ba) = beat_analysis {
            if ba.beats.len() >= 2 {
                let max_cuts = ba.beats.len().saturating_sub(1).min(30);
                for i in 0..max_cuts {
                    let clip = visual_clips[i % visual_clips.len()].clone();
                    let start = ba.beats[i];
                    let end = ba.beats[i + 1];
                    let seg_dur = (end - start).clamp(0.25, 10.0);
                    let clip_dur = clip.duration_seconds.unwrap_or(5.0).max(0.5);
                    let seek = if clip.media_type == "video" && clip_dur > seg_dur {
                        (i as f64 * 1.3) % (clip_dur - seg_dur).max(0.1)
                    } else {
                        0.0
                    };
                    plan.push((clip, seek, seg_dur));
                }
            }
        }
        if plan.is_empty() {
            for clip in visual_clips {
                let dur = clip.duration_seconds.unwrap_or(3.0).clamp(0.25, 60.0);
                plan.push((clip.clone(), 0.0, dur));
            }
        }

        let mut segment_paths: Vec<PathBuf> = Vec::with_capacity(plan.len());
        let total = plan.len().max(1);

        for (idx, (clip, seek, seg_dur)) in plan.iter().enumerate() {
            let input_path = self.storage.local_media_path(&clip.storage_key)?;
            if !input_path.exists() {
                return Err(AppError::NotFound(format!(
                    "Media file missing on disk: {}",
                    clip.file_name
                )));
            }

            let seg_path = work_dir.join(format!("seg_{idx:03}.mp4"));
            let dur_str = format!("{seg_dur:.3}");
            let seek_str = format!("{seek:.3}");

            let mut cmd = Command::new(&self.config.ffmpeg_bin);
            cmd.args(["-y", "-v", "error"]);
            if clip.media_type == "image" {
                cmd.args(["-loop", "1", "-t", &dur_str, "-i"])
                    .arg(&input_path);
            } else {
                cmd.args(["-ss", &seek_str, "-t", &dur_str, "-i"])
                    .arg(&input_path);
            }
            cmd.args([
                "-vf", &vf, "-an", "-c:v", "libx264", "-preset", preset, "-crf", crf, "-pix_fmt",
                "yuv420p",
            ])
            .arg(&seg_path);

            let out = cmd
                .output()
                .await
                .map_err(|e| AppError::Internal(format!("ffmpeg segment spawn failed: {e}")))?;

            if !out.status.success() {
                let stderr = String::from_utf8_lossy(&out.stderr);
                return Err(AppError::Internal(format!(
                    "ffmpeg segment {idx} failed: {stderr}"
                )));
            }

            segment_paths.push(seg_path);
            let pct = 15 + (((idx + 1) * 45) / total) as i32;
            self.store
                .update_render_progress(job_id, "compositing", pct)
                .await?;
        }

        // Write concat demuxer list
        let concat_list_path = work_dir.join("concat.txt");
        let mut concat_content = String::new();
        for p in &segment_paths {
            let escaped = p
                .to_string_lossy()
                .replace('\\', "/")
                .replace('\'', "'\\''");
            concat_content.push_str(&format!("file '{escaped}'\n"));
        }
        tokio::fs::write(&concat_list_path, concat_content).await?;

        self.store
            .update_render_progress(job_id, "encoding", 70)
            .await?;

        let concat_video_path = work_dir.join("concat.mp4");
        let concat_out = Command::new(&self.config.ffmpeg_bin)
            .args(["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i"])
            .arg(&concat_list_path)
            .args(["-c", "copy"])
            .arg(&concat_video_path)
            .output()
            .await
            .map_err(|e| AppError::Internal(format!("ffmpeg concat spawn failed: {e}")))?;

        if !concat_out.status.success() {
            let stderr = String::from_utf8_lossy(&concat_out.stderr);
            return Err(AppError::Internal(format!(
                "ffmpeg concat failed: {stderr}"
            )));
        }

        self.store
            .update_render_progress(job_id, "encoding", 85)
            .await?;

        let final_path = self.storage.render_output_path(job_id);
        if let Some(parent) = final_path.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }

        // Mux audio if present, otherwise add silent stereo AAC or copy video with faststart
        let mut mux = Command::new(&self.config.ffmpeg_bin);
        mux.args(["-y", "-v", "error", "-i"])
            .arg(&concat_video_path);

        if let Some(audio) = audio_file {
            let audio_path = self.storage.local_media_path(&audio.storage_key)?;
            if audio_path.exists() {
                mux.arg("-i").arg(&audio_path).args([
                    "-map",
                    "0:v:0",
                    "-map",
                    "1:a:0",
                    "-c:v",
                    "copy",
                    "-c:a",
                    "aac",
                    "-b:a",
                    "128k",
                    "-shortest",
                    "-movflags",
                    "+faststart",
                ]);
            } else {
                mux.args(["-c:v", "copy", "-movflags", "+faststart"]);
            }
        } else {
            mux.args(["-c:v", "copy", "-movflags", "+faststart"]);
        }

        mux.arg(&final_path);

        let mux_out = mux
            .output()
            .await
            .map_err(|e| AppError::Internal(format!("ffmpeg mux spawn failed: {e}")))?;

        if !mux_out.status.success() {
            let stderr = String::from_utf8_lossy(&mux_out.stderr);
            return Err(AppError::Internal(format!("ffmpeg mux failed: {stderr}")));
        }

        let meta = tokio::fs::metadata(&final_path).await?;
        if meta.len() == 0 {
            return Err(AppError::Internal(
                "Rendered output file is empty".to_string(),
            ));
        }

        Ok(format!("/api/render-jobs/{job_id}/download"))
    }
}

fn color_grade_filter(template_id: Option<&str>) -> Option<&'static str> {
    match template_id {
        Some("sigma") => Some("eq=contrast=1.35:saturation=0.7:brightness=-0.05"),
        Some("phonk") => Some("eq=contrast=1.2:saturation=1.4:brightness=-0.08"),
        Some("anime") => Some("eq=contrast=1.1:saturation=1.6:brightness=0.05"),
        Some("cinematic") => Some("eq=contrast=1.15:saturation=0.85:brightness=-0.02"),
        Some("velocity") => Some("eq=contrast=1.2:saturation=1.1"),
        Some("tiktok_hype") => Some("eq=contrast=1.15:saturation=1.3:brightness=0.05"),
        _ => None,
    }
}
