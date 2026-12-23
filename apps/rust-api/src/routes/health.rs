use crate::jobs::render::check_ffmpeg_version;
use crate::AppState;
use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use serde_json::json;

pub async fn root_handler() -> Json<serde_json::Value> {
    Json(json!({
        "success": true,
        "data": {
            "service": "autojj-rust-api",
            "version": env!("CARGO_PKG_VERSION"),
            "status": "ok",
            "endpoints": {
                "health": "/health",
                "apiHealth": "/api/health"
            }
        }
    }))
}

pub async fn health_handler(State(state): State<AppState>) -> impl IntoResponse {
    let db_result = state.store.health_check().await;
    let db_ok = db_result.is_ok();
    let db_error = db_result.err().map(|e| e.to_string());
    let ffmpeg_version = check_ffmpeg_version(&state.config.ffmpeg_bin).await;
    let uptime_seconds = state.started_at.elapsed().as_secs();

    let status = if db_ok { "ok" } else { "degraded" };
    let http_status = if db_ok {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };

    (
        http_status,
        Json(json!({
            "success": db_ok,
            "data": {
                "status": status,
                "service": "autojj-rust-api",
                "version": env!("CARGO_PKG_VERSION"),
                "database": {
                    "backend": state.store.backend_name(),
                    "connected": db_ok,
                    "error": db_error,
                },
                "storage": {
                    "mode": state.storage.mode(),
                },
                "ffmpeg": {
                    "available": ffmpeg_version.is_some(),
                    "version": ffmpeg_version,
                },
                "uptimeSeconds": uptime_seconds,
            }
        })),
    )
}
