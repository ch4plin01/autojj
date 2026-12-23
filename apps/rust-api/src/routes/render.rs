use crate::auth::AuthUser;
use crate::error::{AppError, AppResult};
use crate::models::{ApiResponse, RenderConfig, RenderJob};
use crate::AppState;
use axum::{
    extract::{Path, State},
    http::{header, StatusCode},
    response::Response,
    Json,
};
use uuid::Uuid;

pub async fn enqueue_render(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(project_id): Path<Uuid>,
    Json(config): Json<RenderConfig>,
) -> AppResult<(StatusCode, Json<ApiResponse<RenderJob>>)> {
    state
        .store
        .get_project(project_id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;

    let media = state.store.list_media_files(project_id).await?;
    let has_visual = media
        .iter()
        .any(|m| m.media_type == "video" || m.media_type == "image");
    if !has_visual {
        return Err(AppError::BadRequest(
            "Upload at least one video or image clip before rendering".to_string(),
        ));
    }

    let job = state
        .store
        .create_render_job(project_id, config.clone())
        .await?;
    state.orchestrator.spawn_render(job.id, project_id, config);

    Ok((StatusCode::ACCEPTED, Json(ApiResponse::ok(job))))
}

pub async fn list_render_jobs(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(project_id): Path<Uuid>,
) -> AppResult<Json<ApiResponse<Vec<RenderJob>>>> {
    state
        .store
        .get_project(project_id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;
    let jobs = state.store.list_render_jobs(project_id).await?;
    Ok(Json(ApiResponse::ok(jobs)))
}

pub async fn get_render_job(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(job_id): Path<Uuid>,
) -> AppResult<Json<ApiResponse<RenderJob>>> {
    let job = state
        .store
        .get_render_job(job_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Render job not found".to_string()))?;
    state
        .store
        .get_project(job.project_id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Render job not found".to_string()))?;
    Ok(Json(ApiResponse::ok(job)))
}

pub async fn download_render(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(job_id): Path<Uuid>,
) -> AppResult<Response> {
    let job = state
        .store
        .get_render_job(job_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Render job not found".to_string()))?;
    state
        .store
        .get_project(job.project_id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Render job not found".to_string()))?;

    if job.status != "completed" {
        return Err(AppError::Conflict(format!(
            "Render job is not completed yet (status: {})",
            job.status
        )));
    }

    let path = state.storage.render_output_path(job_id);
    if !path.exists() {
        return Err(AppError::NotFound(
            "Rendered video file not found".to_string(),
        ));
    }

    let bytes = tokio::fs::read(&path).await?;
    let filename = format!("autojj-export-{}.mp4", job.project_id);
    let resp = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "video/mp4")
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{filename}\""),
        )
        .body(axum::body::Body::from(bytes))
        .map_err(|e| AppError::Internal(format!("response build error: {e}")))?;
    Ok(resp)
}
