use crate::auth::AuthUser;
use crate::error::{AppError, AppResult};
use crate::jobs::render::probe_media;
use crate::models::{ApiResponse, MediaFile, UploadUrlResponse};
use crate::storage::StorageService;
use crate::AppState;
use axum::{
    body::Bytes,
    extract::{Multipart, Path, State},
    http::{header, StatusCode},
    response::Response,
    Json,
};
use chrono::Utc;
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadUrlRequest {
    pub file_name: String,
    pub file_size: i64,
    pub mime_type: String,
    pub media_type: String,
}

fn infer_mime_from_ext(file_name: &str) -> Option<&'static str> {
    let ext = std::path::Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())?;
    match ext.as_str() {
        "mp4" | "m4v" => Some("video/mp4"),
        "mov" => Some("video/quicktime"),
        "webm" => Some("video/webm"),
        "avi" => Some("video/x-msvideo"),
        "mkv" => Some("video/x-matroska"),
        "mp3" => Some("audio/mpeg"),
        "wav" => Some("audio/wav"),
        "aac" => Some("audio/aac"),
        "flac" => Some("audio/flac"),
        "m4a" => Some("audio/mp4"),
        "ogg" | "opus" => Some("audio/ogg"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn normalize_mime_type(raw_mime: &str, file_name: &str) -> String {
    let trimmed = raw_mime.trim().to_ascii_lowercase();
    if trimmed.is_empty() || trimmed == "application/octet-stream" {
        if let Some(inferred) = infer_mime_from_ext(file_name) {
            return inferred.to_string();
        }
    }
    if trimmed.is_empty() {
        "application/octet-stream".to_string()
    } else {
        trimmed
    }
}

fn normalize_media_type(raw: &str, mime: &str, file_name: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    if matches!(lower.as_str(), "audio" | "video" | "image") {
        return lower;
    }
    let effective_mime = normalize_mime_type(mime, file_name);
    if effective_mime.starts_with("audio/") {
        "audio".to_string()
    } else if effective_mime.starts_with("image/") {
        "image".to_string()
    } else {
        "video".to_string()
    }
}

pub async fn list_media(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(project_id): Path<Uuid>,
) -> AppResult<Json<ApiResponse<Vec<MediaFile>>>> {
    state
        .store
        .get_project(project_id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;

    let items = state.store.list_media_files(project_id).await?;
    Ok(Json(ApiResponse::ok(items)))
}

pub async fn request_upload_url(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(project_id): Path<Uuid>,
    Json(req): Json<UploadUrlRequest>,
) -> AppResult<Json<ApiResponse<UploadUrlResponse>>> {
    state
        .store
        .get_project(project_id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;

    if req.file_size <= 0 || req.file_size as usize > state.config.max_upload_bytes {
        return Err(AppError::BadRequest(format!(
            "File size must be between 1 and {} bytes",
            state.config.max_upload_bytes
        )));
    }

    let media_id = Uuid::new_v4();
    let storage_key = StorageService::media_storage_key(project_id, media_id, &req.file_name);
    let mime_type = normalize_mime_type(&req.mime_type, &req.file_name);
    let media_type = normalize_media_type(&req.media_type, &mime_type, &req.file_name);

    let (upload_url, public_url, mode) = match state.storage.presign_put_url(&storage_key, 3600) {
        Some(presigned) => {
            let pub_url = state
                .storage
                .s3_public_url(&storage_key)
                .unwrap_or_else(|| format!("/api/media/{media_id}/file"));
            (presigned, pub_url, "s3".to_string())
        }
        None => (
            format!("/api/projects/{project_id}/media/{media_id}/upload"),
            format!("/api/media/{media_id}/file"),
            "local".to_string(),
        ),
    };

    let media = MediaFile {
        id: media_id,
        project_id,
        media_type,
        file_name: req.file_name,
        file_size: req.file_size,
        mime_type,
        storage_key: storage_key.clone(),
        public_url,
        duration_seconds: None,
        width: None,
        height: None,
        fps: None,
        thumbnail_url: None,
        scene_score: None,
        uploaded_at: Utc::now(),
    };
    state.store.create_media_file(media).await?;

    Ok(Json(ApiResponse::ok(UploadUrlResponse {
        upload_url,
        storage_key,
        media_file_id: media_id,
        mode,
    })))
}

/// Direct PUT upload for local storage mode.
pub async fn put_upload(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((project_id, media_id)): Path<(Uuid, Uuid)>,
    body: Bytes,
) -> AppResult<Json<ApiResponse<MediaFile>>> {
    state
        .store
        .get_project(project_id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;

    let media = state
        .store
        .get_media_file(media_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Media file not found".to_string()))?;
    if media.project_id != project_id {
        return Err(AppError::NotFound("Media file not found".to_string()));
    }
    if body.len() > state.config.max_upload_bytes {
        return Err(AppError::BadRequest(format!(
            "Upload exceeds maximum allowed size of {} bytes",
            state.config.max_upload_bytes
        )));
    }

    let path = state
        .storage
        .save_media_bytes(&media.storage_key, &body)
        .await?;
    let probe = probe_media(&path, &state.config.ffprobe_bin)
        .await
        .unwrap_or_default();

    let updated = state
        .store
        .update_media_metadata(
            media_id,
            probe.duration_seconds,
            probe.width,
            probe.height,
            probe.fps,
        )
        .await?
        .unwrap_or(media);

    Ok(Json(ApiResponse::ok(updated)))
}

/// Multipart upload endpoint: saves file to local storage, probes metadata via ffprobe, records in DB.
pub async fn multipart_upload(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(project_id): Path<Uuid>,
    mut multipart: Multipart,
) -> AppResult<(StatusCode, Json<ApiResponse<MediaFile>>)> {
    state
        .store
        .get_project(project_id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;

    let mut file_name = "upload.bin".to_string();
    let mut mime_type = "application/octet-stream".to_string();
    let mut explicit_type = String::new();
    let mut file_bytes: Option<Vec<u8>> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("Multipart error: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        if name == "file" {
            if let Some(fname) = field.file_name() {
                file_name = fname.to_string();
            }
            if let Some(ct) = field.content_type() {
                mime_type = ct.to_string();
            }
            let bytes = field
                .bytes()
                .await
                .map_err(|e| AppError::BadRequest(format!("Failed reading upload: {e}")))?;
            file_bytes = Some(bytes.to_vec());
        } else if name == "mediaType" || name == "type" {
            if let Ok(txt) = field.text().await {
                explicit_type = txt;
            }
        }
    }

    let bytes = file_bytes
        .filter(|b| !b.is_empty())
        .ok_or_else(|| AppError::BadRequest("Missing or empty 'file' field".to_string()))?;
    if bytes.len() > state.config.max_upload_bytes {
        return Err(AppError::BadRequest(format!(
            "Upload exceeds maximum allowed size of {} bytes",
            state.config.max_upload_bytes
        )));
    }

    let media_id = Uuid::new_v4();
    let storage_key = StorageService::media_storage_key(project_id, media_id, &file_name);
    let mime_type = normalize_mime_type(&mime_type, &file_name);
    let media_type = normalize_media_type(&explicit_type, &mime_type, &file_name);
    let saved_path = state.storage.save_media_bytes(&storage_key, &bytes).await?;

    let probe = probe_media(&saved_path, &state.config.ffprobe_bin)
        .await
        .unwrap_or_default();

    let media = MediaFile {
        id: media_id,
        project_id,
        media_type,
        file_name,
        file_size: bytes.len() as i64,
        mime_type,
        storage_key,
        public_url: format!("/api/media/{media_id}/file"),
        duration_seconds: probe.duration_seconds,
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        thumbnail_url: None,
        scene_score: None,
        uploaded_at: Utc::now(),
    };

    let created = state.store.create_media_file(media).await?;
    Ok((StatusCode::CREATED, Json(ApiResponse::ok(created))))
}

pub async fn complete_upload(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((project_id, media_id)): Path<(Uuid, Uuid)>,
) -> AppResult<(StatusCode, Json<ApiResponse<serde_json::Value>>)> {
    state
        .store
        .get_project(project_id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;

    let media = state
        .store
        .get_media_file(media_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Media file not found".to_string()))?;
    if media.project_id != project_id {
        return Err(AppError::NotFound("Media file not found".to_string()));
    }

    let path = state.storage.local_media_path(&media.storage_key)?;
    if path.exists() {
        let probe = probe_media(&path, &state.config.ffprobe_bin)
            .await
            .unwrap_or_default();
        let _ = state
            .store
            .update_media_metadata(
                media_id,
                probe.duration_seconds,
                probe.width,
                probe.height,
                probe.fps,
            )
            .await;
    }

    Ok((
        StatusCode::ACCEPTED,
        Json(ApiResponse::ok_msg(
            json!({ "mediaFileId": media_id }),
            "Media processing queued.",
        )),
    ))
}

pub async fn get_media_file_bytes(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(media_id): Path<Uuid>,
) -> AppResult<Response> {
    let media = state
        .store
        .get_media_file(media_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Media file not found".to_string()))?;
    state
        .store
        .get_project(media.project_id, auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("Media file not found".to_string()))?;
    let path = state.storage.local_media_path(&media.storage_key)?;
    if !path.exists() {
        return Err(AppError::NotFound("Media file missing on disk".to_string()));
    }
    let bytes = tokio::fs::read(&path).await?;
    let resp = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, media.mime_type)
        .body(axum::body::Body::from(bytes))
        .map_err(|e| AppError::Internal(format!("response build error: {e}")))?;
    Ok(resp)
}
