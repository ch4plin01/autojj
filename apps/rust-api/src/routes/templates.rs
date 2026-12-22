use crate::error::AppResult;
use crate::models::ApiResponse;
use crate::AppState;
use axum::{extract::State, Json};
use serde_json::Value;
use std::path::PathBuf;

const EMBEDDED_TEMPLATES: &str =
    include_str!("../../../api/src/AutoJJ.API/Data/templates.json");

pub async fn list_templates(
    State(state): State<AppState>,
) -> AppResult<Json<ApiResponse<Vec<Value>>>> {
    let candidate_paths: Vec<PathBuf> = match &state.config.templates_path {
        Some(p) => vec![p.clone()],
        None => vec![
            PathBuf::from("../api/src/AutoJJ.API/Data/templates.json"),
            PathBuf::from("apps/api/src/AutoJJ.API/Data/templates.json"),
        ],
    };

    for path in candidate_paths {
        if let Ok(raw) = tokio::fs::read_to_string(&path).await {
            if let Ok(parsed) = serde_json::from_str::<Vec<Value>>(&raw) {
                return Ok(Json(ApiResponse::ok(parsed)));
            }
        }
    }

    let parsed: Vec<Value> = serde_json::from_str(EMBEDDED_TEMPLATES)?;
    Ok(Json(ApiResponse::ok(parsed)))
}
