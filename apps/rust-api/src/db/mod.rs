pub mod local;
pub mod postgres;

use crate::error::AppResult;
use crate::models::{
    BeatAnalysis, MediaFile, PaginatedResponse, Project, ProjectPatch, RenderConfig, RenderJob,
    StoredUser, TimelineData,
};
use sqlx::PgPool;
use std::path::Path;
use std::sync::Arc;
use tokio::sync::RwLock;
use uuid::Uuid;

pub use local::LocalStore;

#[derive(Clone)]
pub enum Store {
    Postgres(PgPool),
    Local(Arc<RwLock<LocalStore>>),
}

impl Store {
    pub async fn connect(database_url: Option<&str>, data_dir: &Path) -> AppResult<Self> {
        match database_url {
            Some(url) if !url.trim().is_empty() => {
                tracing::info!("connecting to PostgreSQL via SQLx");
                let pool = postgres::connect_and_migrate(url).await?;
                Ok(Store::Postgres(pool))
            }
            _ => {
                tracing::info!(
                    data_dir = %data_dir.display(),
                    "DATABASE_URL not set; using local atomic JSON dev store"
                );
                let local = LocalStore::open(data_dir.join("state.json")).await?;
                Ok(Store::Local(Arc::new(RwLock::new(local))))
            }
        }
    }

    pub fn backend_name(&self) -> &'static str {
        match self {
            Store::Postgres(_) => "postgres",
            Store::Local(_) => "local-json",
        }
    }

    pub async fn health_check(&self) -> AppResult<()> {
        match self {
            Store::Postgres(pool) => postgres::health_check(pool).await,
            Store::Local(_) => Ok(()),
        }
    }

    // ── Users ────────────────────────────────────────────────────────────────

    pub async fn find_user_by_email(&self, email: &str) -> AppResult<Option<StoredUser>> {
        let email_lc = email.trim().to_ascii_lowercase();
        match self {
            Store::Postgres(pool) => postgres::find_user_by_email(pool, &email_lc).await,
            Store::Local(lock) => Ok(lock.read().await.find_user_by_email(&email_lc)),
        }
    }

    pub async fn find_user_by_id(&self, id: Uuid) -> AppResult<Option<StoredUser>> {
        match self {
            Store::Postgres(pool) => postgres::find_user_by_id(pool, id).await,
            Store::Local(lock) => Ok(lock.read().await.find_user_by_id(id)),
        }
    }

    pub async fn create_user(&self, user: StoredUser) -> AppResult<StoredUser> {
        match self {
            Store::Postgres(pool) => postgres::create_user(pool, user).await,
            Store::Local(lock) => lock.write().await.create_user(user).await,
        }
    }

    // ── Projects ─────────────────────────────────────────────────────────────

    pub async fn list_projects(
        &self,
        user_id: Uuid,
        page: i64,
        page_size: i64,
    ) -> AppResult<PaginatedResponse<Project>> {
        let page = page.max(1);
        let page_size = page_size.clamp(1, 100);
        match self {
            Store::Postgres(pool) => postgres::list_projects(pool, user_id, page, page_size).await,
            Store::Local(lock) => Ok(lock.read().await.list_projects(user_id, page, page_size)),
        }
    }

    pub async fn get_project(&self, id: Uuid, user_id: Uuid) -> AppResult<Option<Project>> {
        match self {
            Store::Postgres(pool) => postgres::get_project(pool, id, user_id).await,
            Store::Local(lock) => Ok(lock.read().await.get_project(id, user_id)),
        }
    }

    pub async fn get_project_internal(&self, id: Uuid) -> AppResult<Option<Project>> {
        match self {
            Store::Postgres(pool) => postgres::get_project_internal(pool, id).await,
            Store::Local(lock) => Ok(lock.read().await.get_project_internal(id)),
        }
    }

    pub async fn create_project(&self, user_id: Uuid, title: &str) -> AppResult<Project> {
        match self {
            Store::Postgres(pool) => postgres::create_project(pool, user_id, title).await,
            Store::Local(lock) => lock.write().await.create_project(user_id, title).await,
        }
    }

    pub async fn update_project(
        &self,
        id: Uuid,
        user_id: Uuid,
        patch: ProjectPatch,
    ) -> AppResult<Option<Project>> {
        match self {
            Store::Postgres(pool) => postgres::update_project(pool, id, user_id, patch).await,
            Store::Local(lock) => lock.write().await.update_project(id, user_id, patch).await,
        }
    }

    pub async fn set_project_beat_analysis(
        &self,
        id: Uuid,
        analysis: &BeatAnalysis,
    ) -> AppResult<Option<Project>> {
        let patch = ProjectPatch {
            status: Some("ready".to_string()),
            duration_seconds: Some(analysis.duration_seconds),
            beat_analysis: Some(analysis.clone()),
            ..Default::default()
        };
        match self {
            Store::Postgres(pool) => postgres::update_project_internal(pool, id, patch).await,
            Store::Local(lock) => lock.write().await.update_project_internal(id, patch).await,
        }
    }

    pub async fn set_project_status(&self, id: Uuid, status: &str) -> AppResult<()> {
        let patch = ProjectPatch {
            status: Some(status.to_string()),
            ..Default::default()
        };
        match self {
            Store::Postgres(pool) => {
                postgres::update_project_internal(pool, id, patch).await?;
                Ok(())
            }
            Store::Local(lock) => {
                lock.write().await.update_project_internal(id, patch).await?;
                Ok(())
            }
        }
    }

    pub async fn set_project_timeline(
        &self,
        id: Uuid,
        user_id: Uuid,
        timeline: TimelineData,
        duration_seconds: f64,
    ) -> AppResult<Option<Project>> {
        let patch = ProjectPatch {
            timeline: Some(timeline),
            duration_seconds: Some(duration_seconds),
            ..Default::default()
        };
        self.update_project(id, user_id, patch).await
    }

    pub async fn delete_project(&self, id: Uuid, user_id: Uuid) -> AppResult<bool> {
        match self {
            Store::Postgres(pool) => postgres::delete_project(pool, id, user_id).await,
            Store::Local(lock) => lock.write().await.delete_project(id, user_id).await,
        }
    }

    // ── Media Files ──────────────────────────────────────────────────────────

    pub async fn create_media_file(&self, media: MediaFile) -> AppResult<MediaFile> {
        match self {
            Store::Postgres(pool) => postgres::create_media_file(pool, media).await,
            Store::Local(lock) => lock.write().await.create_media_file(media).await,
        }
    }

    pub async fn list_media_files(&self, project_id: Uuid) -> AppResult<Vec<MediaFile>> {
        match self {
            Store::Postgres(pool) => postgres::list_media_files(pool, project_id).await,
            Store::Local(lock) => Ok(lock.read().await.list_media_files(project_id)),
        }
    }

    pub async fn get_media_file(&self, id: Uuid) -> AppResult<Option<MediaFile>> {
        match self {
            Store::Postgres(pool) => postgres::get_media_file(pool, id).await,
            Store::Local(lock) => Ok(lock.read().await.get_media_file(id)),
        }
    }

    pub async fn update_media_metadata(
        &self,
        id: Uuid,
        duration_seconds: Option<f64>,
        width: Option<i32>,
        height: Option<i32>,
        fps: Option<f64>,
    ) -> AppResult<Option<MediaFile>> {
        match self {
            Store::Postgres(pool) => {
                postgres::update_media_metadata(pool, id, duration_seconds, width, height, fps)
                    .await
            }
            Store::Local(lock) => {
                lock.write()
                    .await
                    .update_media_metadata(id, duration_seconds, width, height, fps)
                    .await
            }
        }
    }

    // ── Render Jobs ──────────────────────────────────────────────────────────

    pub async fn create_render_job(
        &self,
        project_id: Uuid,
        config: RenderConfig,
    ) -> AppResult<RenderJob> {
        match self {
            Store::Postgres(pool) => postgres::create_render_job(pool, project_id, config).await,
            Store::Local(lock) => {
                lock.write()
                    .await
                    .create_render_job(project_id, config)
                    .await
            }
        }
    }

    pub async fn get_render_job(&self, id: Uuid) -> AppResult<Option<RenderJob>> {
        match self {
            Store::Postgres(pool) => postgres::get_render_job(pool, id).await,
            Store::Local(lock) => Ok(lock.read().await.get_render_job(id)),
        }
    }

    pub async fn list_render_jobs(&self, project_id: Uuid) -> AppResult<Vec<RenderJob>> {
        match self {
            Store::Postgres(pool) => postgres::list_render_jobs(pool, project_id).await,
            Store::Local(lock) => Ok(lock.read().await.list_render_jobs(project_id)),
        }
    }

    pub async fn update_render_progress(
        &self,
        id: Uuid,
        status: &str,
        progress: i32,
    ) -> AppResult<()> {
        match self {
            Store::Postgres(pool) => {
                postgres::update_render_progress(pool, id, status, progress).await
            }
            Store::Local(lock) => {
                lock.write()
                    .await
                    .update_render_progress(id, status, progress)
                    .await
            }
        }
    }

    pub async fn complete_render_job(&self, id: Uuid, output_url: &str) -> AppResult<()> {
        match self {
            Store::Postgres(pool) => postgres::complete_render_job(pool, id, output_url).await,
            Store::Local(lock) => {
                lock.write()
                    .await
                    .complete_render_job(id, output_url)
                    .await
            }
        }
    }

    pub async fn fail_render_job(&self, id: Uuid, error_message: &str) -> AppResult<()> {
        match self {
            Store::Postgres(pool) => postgres::fail_render_job(pool, id, error_message).await,
            Store::Local(lock) => lock.write().await.fail_render_job(id, error_message).await,
        }
    }
}
