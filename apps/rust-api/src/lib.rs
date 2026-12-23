pub mod auth;
pub mod config;
pub mod db;
pub mod dsp;
pub mod error;
pub mod jobs;
pub mod models;
pub mod routes;
pub mod storage;

use crate::config::AppConfig;
use crate::db::Store;
use crate::jobs::render::RenderOrchestrator;
use crate::storage::StorageService;
use axum::extract::DefaultBodyLimit;
use axum::http::{HeaderValue, Method};
use axum::routing::{get, post, put};
use axum::Router;
use std::sync::Arc;
use std::time::Instant;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<AppConfig>,
    pub store: Store,
    pub storage: StorageService,
    pub orchestrator: RenderOrchestrator,
    pub started_at: Instant,
}

impl AppState {
    pub async fn init(config: AppConfig) -> error::AppResult<Self> {
        let store = Store::connect(config.database_url.as_deref(), &config.data_dir).await?;
        let storage = StorageService::new(config.data_dir.clone(), config.s3.clone()).await?;
        let config_arc = Arc::new(config);
        let orchestrator =
            RenderOrchestrator::new(store.clone(), storage.clone(), config_arc.clone());

        Ok(Self {
            config: config_arc,
            store,
            storage,
            orchestrator,
            started_at: Instant::now(),
        })
    }
}

pub fn build_router(state: AppState) -> Router {
    let allowed: Vec<HeaderValue> = state
        .config
        .allowed_origins
        .iter()
        .filter_map(|o| HeaderValue::from_str(o).ok())
        .collect();

    let max_upload_bytes = state.config.max_upload_bytes;

    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(allowed))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            axum::http::header::AUTHORIZATION,
            axum::http::header::CONTENT_TYPE,
            axum::http::header::ACCEPT,
        ])
        .allow_credentials(true);

    Router::new()
        // Root & Health
        .route("/", get(routes::health::root_handler))
        .route("/health", get(routes::health::health_handler))
        .route("/api/health", get(routes::health::health_handler))
        // Auth
        .route("/api/auth/register", post(routes::auth::register))
        .route("/api/auth/login", post(routes::auth::login))
        .route("/api/auth/refresh", post(routes::auth::refresh))
        .route("/api/auth/me", get(routes::auth::me))
        .route("/api/auth/logout", post(routes::auth::logout))
        .route(
            "/api/auth/forgot-password",
            post(routes::auth::forgot_password),
        )
        // Templates
        .route("/api/templates", get(routes::templates::list_templates))
        // Projects
        .route(
            "/api/projects",
            get(routes::projects::list_projects).post(routes::projects::create_project),
        )
        .route(
            "/api/projects/{id}",
            get(routes::projects::get_project)
                .patch(routes::projects::patch_project)
                .delete(routes::projects::delete_project),
        )
        .route(
            "/api/projects/{id}/analyze-beat",
            post(routes::projects::analyze_beat),
        )
        // Media
        .route(
            "/api/projects/{project_id}/media",
            get(routes::media::list_media),
        )
        .route(
            "/api/projects/{project_id}/media/upload-url",
            post(routes::media::request_upload_url),
        )
        .route(
            "/api/projects/{project_id}/media/upload",
            post(routes::media::multipart_upload),
        )
        .route(
            "/api/projects/{project_id}/media/{media_id}/upload",
            put(routes::media::put_upload),
        )
        .route(
            "/api/projects/{project_id}/media/{media_id}/complete",
            post(routes::media::complete_upload),
        )
        .route(
            "/api/media/{media_id}/file",
            get(routes::media::get_media_file_bytes),
        )
        // Render Jobs
        .route(
            "/api/projects/{project_id}/render",
            post(routes::render::enqueue_render),
        )
        .route(
            "/api/projects/{project_id}/render-jobs",
            get(routes::render::list_render_jobs),
        )
        .route(
            "/api/render-jobs/{job_id}",
            get(routes::render::get_render_job),
        )
        .route(
            "/api/render-jobs/{job_id}/download",
            get(routes::render::download_render),
        )
        .layer(DefaultBodyLimit::max(max_upload_bytes))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
