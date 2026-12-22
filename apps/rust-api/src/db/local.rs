use crate::error::{AppError, AppResult};
use crate::models::{
    MediaFile, PaginatedResponse, Project, ProjectPatch, RenderConfig, RenderJob, StoredUser,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use uuid::Uuid;

#[derive(Debug, Default, Serialize, Deserialize)]
struct PersistedState {
    #[serde(default)]
    users: Vec<StoredUser>,
    #[serde(default)]
    projects: Vec<Project>,
    #[serde(default)]
    media_files: Vec<MediaFile>,
    #[serde(default)]
    render_jobs: Vec<RenderJob>,
}

pub struct LocalStore {
    path: PathBuf,
    state: PersistedState,
}

impl LocalStore {
    pub async fn open(path: PathBuf) -> AppResult<Self> {
        if let Some(parent) = path.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        let state = if path.exists() {
            let raw = tokio::fs::read_to_string(&path).await?;
            if raw.trim().is_empty() {
                PersistedState::default()
            } else {
                serde_json::from_str(&raw).map_err(|e| {
                    AppError::Internal(format!("corrupt local state {}: {e}", path.display()))
                })?
            }
        } else {
            PersistedState::default()
        };
        Ok(Self { path, state })
    }

    async fn flush(&self) -> AppResult<()> {
        let json = serde_json::to_vec_pretty(&self.state)?;
        let tmp = self.path.with_extension("json.tmp");
        tokio::fs::write(&tmp, &json).await?;
        tokio::fs::rename(&tmp, &self.path).await?;
        Ok(())
    }

    pub fn find_user_by_email(&self, email_lc: &str) -> Option<StoredUser> {
        self.state
            .users
            .iter()
            .find(|u| u.email.eq_ignore_ascii_case(email_lc))
            .cloned()
    }

    pub fn find_user_by_id(&self, id: Uuid) -> Option<StoredUser> {
        self.state.users.iter().find(|u| u.id == id).cloned()
    }

    pub async fn create_user(&mut self, user: StoredUser) -> AppResult<StoredUser> {
        if self
            .state
            .users
            .iter()
            .any(|u| u.email.eq_ignore_ascii_case(&user.email))
        {
            return Err(AppError::Conflict("Email already registered".to_string()));
        }
        self.state.users.push(user.clone());
        self.flush().await?;
        Ok(user)
    }

    pub fn list_projects(
        &self,
        user_id: Uuid,
        page: i64,
        page_size: i64,
    ) -> PaginatedResponse<Project> {
        let mut owned: Vec<Project> = self
            .state
            .projects
            .iter()
            .filter(|p| p.user_id == user_id)
            .cloned()
            .collect();
        owned.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));

        let total = owned.len() as i64;
        let total_pages = if total == 0 {
            1
        } else {
            (total + page_size - 1) / page_size
        };
        let start = ((page - 1) * page_size) as usize;
        let items = if start >= owned.len() {
            Vec::new()
        } else {
            owned
                .into_iter()
                .skip(start)
                .take(page_size as usize)
                .collect()
        };

        PaginatedResponse {
            items,
            total,
            page,
            page_size,
            total_pages,
        }
    }

    pub fn get_project(&self, id: Uuid, user_id: Uuid) -> Option<Project> {
        self.state
            .projects
            .iter()
            .find(|p| p.id == id && p.user_id == user_id)
            .cloned()
    }

    pub fn get_project_internal(&self, id: Uuid) -> Option<Project> {
        self.state.projects.iter().find(|p| p.id == id).cloned()
    }

    pub async fn create_project(&mut self, user_id: Uuid, title: &str) -> AppResult<Project> {
        let now = Utc::now();
        let project = Project {
            id: Uuid::new_v4(),
            user_id,
            title: title.trim().to_string(),
            status: "draft".to_string(),
            thumbnail_url: None,
            duration_seconds: 0.0,
            template_id: None,
            beat_analysis: None,
            timeline: None,
            created_at: now,
            updated_at: now,
        };
        self.state.projects.push(project.clone());
        self.flush().await?;
        Ok(project)
    }

    pub async fn update_project(
        &mut self,
        id: Uuid,
        user_id: Uuid,
        patch: ProjectPatch,
    ) -> AppResult<Option<Project>> {
        let Some(p) = self
            .state
            .projects
            .iter_mut()
            .find(|p| p.id == id && p.user_id == user_id)
        else {
            return Ok(None);
        };
        apply_patch(p, patch);
        let updated = p.clone();
        self.flush().await?;
        Ok(Some(updated))
    }

    pub async fn update_project_internal(
        &mut self,
        id: Uuid,
        patch: ProjectPatch,
    ) -> AppResult<Option<Project>> {
        let Some(p) = self.state.projects.iter_mut().find(|p| p.id == id) else {
            return Ok(None);
        };
        apply_patch(p, patch);
        let updated = p.clone();
        self.flush().await?;
        Ok(Some(updated))
    }

    pub async fn delete_project(&mut self, id: Uuid, user_id: Uuid) -> AppResult<bool> {
        let before = self.state.projects.len();
        self.state
            .projects
            .retain(|p| !(p.id == id && p.user_id == user_id));
        if self.state.projects.len() == before {
            return Ok(false);
        }
        self.state.media_files.retain(|m| m.project_id != id);
        self.state.render_jobs.retain(|r| r.project_id != id);
        self.flush().await?;
        Ok(true)
    }

    pub async fn create_media_file(&mut self, media: MediaFile) -> AppResult<MediaFile> {
        self.state.media_files.push(media.clone());
        self.flush().await?;
        Ok(media)
    }

    pub fn list_media_files(&self, project_id: Uuid) -> Vec<MediaFile> {
        self.state
            .media_files
            .iter()
            .filter(|m| m.project_id == project_id)
            .cloned()
            .collect()
    }

    pub fn get_media_file(&self, id: Uuid) -> Option<MediaFile> {
        self.state.media_files.iter().find(|m| m.id == id).cloned()
    }

    pub async fn update_media_metadata(
        &mut self,
        id: Uuid,
        duration_seconds: Option<f64>,
        width: Option<i32>,
        height: Option<i32>,
        fps: Option<f64>,
    ) -> AppResult<Option<MediaFile>> {
        let Some(m) = self.state.media_files.iter_mut().find(|m| m.id == id) else {
            return Ok(None);
        };
        m.duration_seconds = duration_seconds;
        m.width = width;
        m.height = height;
        m.fps = fps;
        let updated = m.clone();
        self.flush().await?;
        Ok(Some(updated))
    }

    pub async fn create_render_job(
        &mut self,
        project_id: Uuid,
        config: RenderConfig,
    ) -> AppResult<RenderJob> {
        let job = RenderJob {
            id: Uuid::new_v4(),
            project_id,
            status: "queued".to_string(),
            progress: 0,
            output_url: None,
            error_message: None,
            render_config: config,
            started_at: None,
            completed_at: None,
            created_at: Utc::now(),
        };
        self.state.render_jobs.push(job.clone());
        self.flush().await?;
        Ok(job)
    }

    pub fn get_render_job(&self, id: Uuid) -> Option<RenderJob> {
        self.state.render_jobs.iter().find(|j| j.id == id).cloned()
    }

    pub fn list_render_jobs(&self, project_id: Uuid) -> Vec<RenderJob> {
        let mut jobs: Vec<RenderJob> = self
            .state
            .render_jobs
            .iter()
            .filter(|j| j.project_id == project_id)
            .cloned()
            .collect();
        jobs.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        jobs
    }

    pub async fn update_render_progress(
        &mut self,
        id: Uuid,
        status: &str,
        progress: i32,
    ) -> AppResult<()> {
        if let Some(j) = self.state.render_jobs.iter_mut().find(|j| j.id == id) {
            if j.started_at.is_none() {
                j.started_at = Some(Utc::now());
            }
            j.status = status.to_string();
            j.progress = progress.clamp(0, 100);
            self.flush().await?;
        }
        Ok(())
    }

    pub async fn complete_render_job(&mut self, id: Uuid, output_url: &str) -> AppResult<()> {
        if let Some(j) = self.state.render_jobs.iter_mut().find(|j| j.id == id) {
            j.status = "completed".to_string();
            j.progress = 100;
            j.output_url = Some(output_url.to_string());
            j.completed_at = Some(Utc::now());
            self.flush().await?;
        }
        Ok(())
    }

    pub async fn fail_render_job(&mut self, id: Uuid, error_message: &str) -> AppResult<()> {
        if let Some(j) = self.state.render_jobs.iter_mut().find(|j| j.id == id) {
            j.status = "failed".to_string();
            j.error_message = Some(error_message.to_string());
            j.completed_at = Some(Utc::now());
            self.flush().await?;
        }
        Ok(())
    }
}

fn apply_patch(p: &mut Project, patch: ProjectPatch) {
    if let Some(title) = patch.title {
        p.title = title.trim().to_string();
    }
    if let Some(status) = patch.status {
        p.status = status;
    }
    if let Some(template_id) = patch.template_id {
        p.template_id = template_id;
    }
    if let Some(duration) = patch.duration_seconds {
        p.duration_seconds = duration;
    }
    if let Some(beat) = patch.beat_analysis {
        p.beat_analysis = Some(beat);
    }
    if let Some(timeline) = patch.timeline {
        p.timeline = Some(timeline);
    }
    p.updated_at = Utc::now();
}
