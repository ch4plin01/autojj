use crate::auth::AuthUser;
use crate::dsp::beat::analyze_audio_file;
use crate::error::{AppError, AppResult};
use crate::models::{
    ApiResponse, BeatAnalysis, PaginatedResponse, Project, ProjectPatch, TimelineData,
};
use crate::storage::StorageService;
use crate::AppState;
use axum::{
    extract::{Multipart, Path, Query, State},
    http::StatusCode,
    Json,
};
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListProjectsQuery {
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct CreateProjectRequest {
    pub title: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchProjectRequest {
    pub title: Option<String>,
    pub status: Option<String>,
    pub template_id: Option<Option<String>>,
    pub duration_seconds: Option<f64>,
    pub beat_analysis: Option<BeatAnalysis>,
    pub timeline: Option<TimelineData>,
}

pub async fn list_projects(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(q): Query<ListProjectsQuery>,
) -> AppResult<Json<ApiResponse<PaginatedResponse<Project>>>> {
    let page = q.page.unwrap_or(1);
    let page_size = q.page_size.unwrap_or(20);
    let res = state
        .store
        .list_projects(auth.user_id, page, page_size)
        .await?;
    Ok(Json(ApiResponse::ok(res)))
}

pub async fn get_project(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<ApiResponse<Project>>> {
    let project = state
        .store
        .get_project(id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;
    Ok(Json(ApiResponse::ok(project)))
}

pub async fn create_project(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(req): Json<CreateProjectRequest>,
) -> AppResult<(StatusCode, Json<ApiResponse<Project>>)> {
    let title = req
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Untitled Edit");
    if title.len() > 120 {
        return Err(AppError::BadRequest(
            "Title must be 120 characters or less".to_string(),
        ));
    }

    let project = state.store.create_project(auth.user_id, title).await?;
    Ok((StatusCode::CREATED, Json(ApiResponse::ok(project))))
}

pub async fn patch_project(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(req): Json<PatchProjectRequest>,
) -> AppResult<Json<ApiResponse<Project>>> {
    if let Some(ref status) = req.status {
        let valid = matches!(
            status.as_str(),
            "draft" | "processing" | "ready" | "rendering" | "completed" | "failed"
        );
        if !valid {
            return Err(AppError::BadRequest(format!("Invalid status: {status}")));
        }
    }
    let patch = ProjectPatch {
        title: req.title,
        status: req.status,
        template_id: req.template_id,
        duration_seconds: req.duration_seconds,
        beat_analysis: req.beat_analysis,
        timeline: req.timeline,
    };
    let updated = state
        .store
        .update_project(id, auth.user_id, patch)
        .await?
        .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;
    Ok(Json(ApiResponse::ok(updated)))
}

pub async fn delete_project(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<ApiResponse<serde_json::Value>>> {
    let deleted = state.store.delete_project(id, auth.user_id).await?;
    if !deleted {
        return Err(AppError::NotFound("Project not found".to_string()));
    }
    Ok(Json(ApiResponse::ok(json!({ "deleted": true }))))
}

/// Analyze beat either from an uploaded multipart `file` field OR from the project's stored audio file.
pub async fn analyze_beat(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    mut multipart: Multipart,
) -> AppResult<Json<ApiResponse<BeatAnalysis>>> {
    let _project = state
        .store
        .get_project(id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;

    let mut uploaded_path: Option<std::path::PathBuf> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("Multipart error: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        if name == "file" || name == "audio" {
            let file_name = field.file_name().unwrap_or("audio.mp3").to_string();
            let ext = StorageService::sanitize_ext(&file_name);
            let bytes = field
                .bytes()
                .await
                .map_err(|e| AppError::BadRequest(format!("Failed reading upload: {e}")))?;
            if bytes.is_empty() {
                return Err(AppError::BadRequest(
                    "Uploaded audio file is empty".to_string(),
                ));
            }
            let tmp_dir = state.storage.data_dir().join("tmp");
            tokio::fs::create_dir_all(&tmp_dir).await?;
            let tmp_path = tmp_dir.join(format!("beat_{}.{ext}", Uuid::new_v4()));
            tokio::fs::write(&tmp_path, &bytes).await?;
            uploaded_path = Some(tmp_path);
            break;
        }
    }

    let analysis_result = if let Some(ref p) = uploaded_path {
        analyze_audio_file(p, &state.config.ffmpeg_bin).await
    } else {
        let media = state.store.list_media_files(id).await?;
        let audio = media
            .into_iter()
            .find(|m| m.media_type == "audio")
            .ok_or_else(|| {
                AppError::BadRequest("No audio file uploaded for beat analysis".to_string())
            })?;
        let audio_path = state.storage.local_media_path(&audio.storage_key)?;
        if !audio_path.exists() {
            return Err(AppError::NotFound("Audio file missing on disk".to_string()));
        }
        analyze_audio_file(&audio_path, &state.config.ffmpeg_bin).await
    };

    if let Some(p) = uploaded_path {
        let _ = tokio::fs::remove_file(p).await;
    }

    let analysis = analysis_result?;
    state.store.set_project_beat_analysis(id, &analysis).await?;
    Ok(Json(ApiResponse::ok(analysis)))
}
