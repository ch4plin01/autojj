use crate::error::{AppError, AppResult};
use crate::models::{
    BeatAnalysis, MediaFile, PaginatedResponse, Project, ProjectPatch, RenderConfig, RenderJob,
    StoredUser, TimelineData,
};
use chrono::{DateTime, Utc};
use sqlx::{postgres::PgPoolOptions, PgPool, Row};
use uuid::Uuid;

pub async fn connect_and_migrate(database_url: &str) -> AppResult<PgPool> {
    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(database_url)
        .await
        .map_err(|e| AppError::Internal(format!("postgres connect failed: {e}")))?;

    // Idempotent schema aligned with AutoJJ EF Core entities.
    let statements = [
        r#"CREATE TABLE IF NOT EXISTS users (
            id UUID PRIMARY KEY,
            email VARCHAR(255) NOT NULL UNIQUE,
            name VARCHAR(120) NOT NULL,
            password_hash TEXT NOT NULL,
            avatar_url TEXT NULL,
            plan VARCHAR(32) NOT NULL DEFAULT 'free',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )"#,
        r#"CREATE TABLE IF NOT EXISTS projects (
            id UUID PRIMARY KEY,
            user_id UUID NOT NULL,
            title VARCHAR(120) NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'draft',
            thumbnail_key VARCHAR(512) NULL,
            duration_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
            active_template_id TEXT NULL,
            beat_analysis JSONB NULL,
            timeline JSONB NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )"#,
        r#"CREATE INDEX IF NOT EXISTS ix_projects_user_id ON projects (user_id)"#,
        r#"CREATE INDEX IF NOT EXISTS ix_projects_updated_at ON projects (updated_at)"#,
        r#"CREATE TABLE IF NOT EXISTS media_files (
            id UUID PRIMARY KEY,
            project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            type VARCHAR(32) NOT NULL,
            file_name VARCHAR(255) NOT NULL,
            file_size BIGINT NOT NULL,
            mime_type VARCHAR(100) NOT NULL,
            storage_key VARCHAR(512) NOT NULL UNIQUE,
            public_url TEXT NOT NULL,
            duration_seconds DOUBLE PRECISION NULL,
            width INT NULL,
            height INT NULL,
            fps DOUBLE PRECISION NULL,
            thumbnail_key VARCHAR(512) NULL,
            scene_score INT NULL,
            is_processed BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )"#,
        r#"CREATE INDEX IF NOT EXISTS ix_media_files_project_id ON media_files (project_id)"#,
        r#"CREATE TABLE IF NOT EXISTS render_jobs (
            id UUID PRIMARY KEY,
            project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            status VARCHAR(32) NOT NULL DEFAULT 'queued',
            progress INT NOT NULL DEFAULT 0,
            output_key TEXT NULL,
            error_message TEXT NULL,
            render_config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
            started_at TIMESTAMPTZ NULL,
            completed_at TIMESTAMPTZ NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )"#,
        r#"CREATE INDEX IF NOT EXISTS ix_render_jobs_project_id ON render_jobs (project_id)"#,
        r#"CREATE INDEX IF NOT EXISTS ix_render_jobs_status ON render_jobs (status)"#,
    ];

    for sql in statements {
        sqlx::query(sql).execute(&pool).await?;
    }

    Ok(pool)
}

pub async fn health_check(pool: &PgPool) -> AppResult<()> {
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(pool)
        .await?;
    Ok(())
}

// ── Users ────────────────────────────────────────────────────────────────────

pub async fn find_user_by_email(pool: &PgPool, email_lc: &str) -> AppResult<Option<StoredUser>> {
    let row = sqlx::query(
        "SELECT id, email, name, password_hash, avatar_url, plan, created_at
         FROM users WHERE LOWER(email) = $1 LIMIT 1",
    )
    .bind(email_lc)
    .fetch_optional(pool)
    .await?;

    Ok(row.map(|r| StoredUser {
        id: r.get("id"),
        email: r.get("email"),
        name: r.get("name"),
        password_hash: r.get("password_hash"),
        avatar_url: r.get("avatar_url"),
        plan: r.get("plan"),
        created_at: r.get("created_at"),
    }))
}

pub async fn find_user_by_id(pool: &PgPool, id: Uuid) -> AppResult<Option<StoredUser>> {
    let row = sqlx::query(
        "SELECT id, email, name, password_hash, avatar_url, plan, created_at
         FROM users WHERE id = $1 LIMIT 1",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;

    Ok(row.map(|r| StoredUser {
        id: r.get("id"),
        email: r.get("email"),
        name: r.get("name"),
        password_hash: r.get("password_hash"),
        avatar_url: r.get("avatar_url"),
        plan: r.get("plan"),
        created_at: r.get("created_at"),
    }))
}

pub async fn create_user(pool: &PgPool, user: StoredUser) -> AppResult<StoredUser> {
    let res = sqlx::query(
        "INSERT INTO users (id, email, name, password_hash, avatar_url, plan, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(user.id)
    .bind(&user.email)
    .bind(&user.name)
    .bind(&user.password_hash)
    .bind(&user.avatar_url)
    .bind(&user.plan)
    .bind(user.created_at)
    .execute(pool)
    .await;

    match res {
        Ok(_) => Ok(user),
        Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
            Err(AppError::Conflict("Email already registered".to_string()))
        }
        Err(err) => Err(err.into()),
    }
}

// ── Projects ─────────────────────────────────────────────────────────────────

fn row_to_project(r: sqlx::postgres::PgRow) -> Project {
    let beat_json: Option<serde_json::Value> = r.get("beat_analysis");
    let timeline_json: Option<serde_json::Value> = r.get("timeline");

    Project {
        id: r.get("id"),
        user_id: r.get("user_id"),
        title: r.get("title"),
        status: r.get("status"),
        thumbnail_url: r.get("thumbnail_key"),
        duration_seconds: r.get("duration_seconds"),
        template_id: r.get("active_template_id"),
        beat_analysis: beat_json.and_then(|v| serde_json::from_value::<BeatAnalysis>(v).ok()),
        timeline: timeline_json.and_then(|v| serde_json::from_value::<TimelineData>(v).ok()),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    }
}

pub async fn list_projects(
    pool: &PgPool,
    user_id: Uuid,
    page: i64,
    page_size: i64,
) -> AppResult<PaginatedResponse<Project>> {
    let total: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM projects WHERE user_id = $1")
        .bind(user_id)
        .fetch_one(pool)
        .await?;

    let offset = (page - 1) * page_size;
    let rows = sqlx::query(
        "SELECT id, user_id, title, status, thumbnail_key, duration_seconds,
                active_template_id, beat_analysis, timeline, created_at, updated_at
         FROM projects
         WHERE user_id = $1
         ORDER BY updated_at DESC
         LIMIT $2 OFFSET $3",
    )
    .bind(user_id)
    .bind(page_size)
    .bind(offset)
    .fetch_all(pool)
    .await?;

    let items = rows.into_iter().map(row_to_project).collect();
    let total_pages = if total == 0 {
        1
    } else {
        (total + page_size - 1) / page_size
    };

    Ok(PaginatedResponse {
        items,
        total,
        page,
        page_size,
        total_pages,
    })
}

pub async fn get_project(pool: &PgPool, id: Uuid, user_id: Uuid) -> AppResult<Option<Project>> {
    let row = sqlx::query(
        "SELECT id, user_id, title, status, thumbnail_key, duration_seconds,
                active_template_id, beat_analysis, timeline, created_at, updated_at
         FROM projects WHERE id = $1 AND user_id = $2 LIMIT 1",
    )
    .bind(id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?;

    Ok(row.map(row_to_project))
}

pub async fn get_project_internal(pool: &PgPool, id: Uuid) -> AppResult<Option<Project>> {
    let row = sqlx::query(
        "SELECT id, user_id, title, status, thumbnail_key, duration_seconds,
                active_template_id, beat_analysis, timeline, created_at, updated_at
         FROM projects WHERE id = $1 LIMIT 1",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;

    Ok(row.map(row_to_project))
}

pub async fn create_project(pool: &PgPool, user_id: Uuid, title: &str) -> AppResult<Project> {
    let id = Uuid::new_v4();
    let now: DateTime<Utc> = Utc::now();
    let clean_title = title.trim();

    sqlx::query(
        "INSERT INTO projects (id, user_id, title, status, duration_seconds, created_at, updated_at)
         VALUES ($1, $2, $3, 'draft', 0, $4, $4)",
    )
    .bind(id)
    .bind(user_id)
    .bind(clean_title)
    .bind(now)
    .execute(pool)
    .await?;

    Ok(Project {
        id,
        user_id,
        title: clean_title.to_string(),
        status: "draft".to_string(),
        thumbnail_url: None,
        duration_seconds: 0.0,
        template_id: None,
        beat_analysis: None,
        timeline: None,
        created_at: now,
        updated_at: now,
    })
}

pub async fn update_project(
    pool: &PgPool,
    id: Uuid,
    user_id: Uuid,
    patch: ProjectPatch,
) -> AppResult<Option<Project>> {
    let Some(mut existing) = get_project(pool, id, user_id).await? else {
        return Ok(None);
    };
    merge_and_save_project(pool, &mut existing, patch).await?;
    Ok(Some(existing))
}

pub async fn update_project_internal(
    pool: &PgPool,
    id: Uuid,
    patch: ProjectPatch,
) -> AppResult<Option<Project>> {
    let Some(mut existing) = get_project_internal(pool, id).await? else {
        return Ok(None);
    };
    merge_and_save_project(pool, &mut existing, patch).await?;
    Ok(Some(existing))
}

async fn merge_and_save_project(
    pool: &PgPool,
    existing: &mut Project,
    patch: ProjectPatch,
) -> AppResult<()> {
    if let Some(title) = patch.title {
        existing.title = title.trim().to_string();
    }
    if let Some(status) = patch.status {
        existing.status = status;
    }
    if let Some(template_id) = patch.template_id {
        existing.template_id = template_id;
    }
    if let Some(duration) = patch.duration_seconds {
        existing.duration_seconds = duration;
    }
    if let Some(beat) = patch.beat_analysis {
        existing.beat_analysis = Some(beat);
    }
    if let Some(timeline) = patch.timeline {
        existing.timeline = Some(timeline);
    }
    existing.updated_at = Utc::now();

    let beat_json = existing
        .beat_analysis
        .as_ref()
        .map(serde_json::to_value)
        .transpose()?;
    let timeline_json = existing
        .timeline
        .as_ref()
        .map(serde_json::to_value)
        .transpose()?;

    sqlx::query(
        "UPDATE projects
         SET title = $2, status = $3, active_template_id = $4, duration_seconds = $5,
             beat_analysis = $6, timeline = $7, updated_at = $8
         WHERE id = $1",
    )
    .bind(existing.id)
    .bind(&existing.title)
    .bind(&existing.status)
    .bind(&existing.template_id)
    .bind(existing.duration_seconds)
    .bind(beat_json)
    .bind(timeline_json)
    .bind(existing.updated_at)
    .execute(pool)
    .await?;

    Ok(())
}

pub async fn delete_project(pool: &PgPool, id: Uuid, user_id: Uuid) -> AppResult<bool> {
    let res = sqlx::query("DELETE FROM projects WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(res.rows_affected() > 0)
}

// ── Media Files ──────────────────────────────────────────────────────────────

fn row_to_media(r: sqlx::postgres::PgRow) -> MediaFile {
    MediaFile {
        id: r.get("id"),
        project_id: r.get("project_id"),
        media_type: r.get("type"),
        file_name: r.get("file_name"),
        file_size: r.get("file_size"),
        mime_type: r.get("mime_type"),
        storage_key: r.get("storage_key"),
        public_url: r.get("public_url"),
        duration_seconds: r.get("duration_seconds"),
        width: r.get("width"),
        height: r.get("height"),
        fps: r.get("fps"),
        thumbnail_url: r.get("thumbnail_key"),
        scene_score: r.get("scene_score"),
        uploaded_at: r.get("created_at"),
    }
}

pub async fn create_media_file(pool: &PgPool, media: MediaFile) -> AppResult<MediaFile> {
    sqlx::query(
        "INSERT INTO media_files
            (id, project_id, type, file_name, file_size, mime_type, storage_key, public_url,
             duration_seconds, width, height, fps, thumbnail_key, scene_score, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15)",
    )
    .bind(media.id)
    .bind(media.project_id)
    .bind(&media.media_type)
    .bind(&media.file_name)
    .bind(media.file_size)
    .bind(&media.mime_type)
    .bind(&media.storage_key)
    .bind(&media.public_url)
    .bind(media.duration_seconds)
    .bind(media.width)
    .bind(media.height)
    .bind(media.fps)
    .bind(&media.thumbnail_url)
    .bind(media.scene_score)
    .bind(media.uploaded_at)
    .execute(pool)
    .await?;
    Ok(media)
}

pub async fn list_media_files(pool: &PgPool, project_id: Uuid) -> AppResult<Vec<MediaFile>> {
    let rows = sqlx::query(
        "SELECT id, project_id, type, file_name, file_size, mime_type, storage_key, public_url,
                duration_seconds, width, height, fps, thumbnail_key, scene_score, created_at
         FROM media_files WHERE project_id = $1 ORDER BY created_at ASC",
    )
    .bind(project_id)
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(row_to_media).collect())
}

pub async fn get_media_file(pool: &PgPool, id: Uuid) -> AppResult<Option<MediaFile>> {
    let row = sqlx::query(
        "SELECT id, project_id, type, file_name, file_size, mime_type, storage_key, public_url,
                duration_seconds, width, height, fps, thumbnail_key, scene_score, created_at
         FROM media_files WHERE id = $1 LIMIT 1",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(row_to_media))
}

pub async fn update_media_metadata(
    pool: &PgPool,
    id: Uuid,
    duration_seconds: Option<f64>,
    width: Option<i32>,
    height: Option<i32>,
    fps: Option<f64>,
) -> AppResult<Option<MediaFile>> {
    let row = sqlx::query(
        "UPDATE media_files
         SET duration_seconds = $2, width = $3, height = $4, fps = $5,
             is_processed = TRUE, updated_at = NOW()
         WHERE id = $1
         RETURNING id, project_id, type, file_name, file_size, mime_type, storage_key, public_url,
                   duration_seconds, width, height, fps, thumbnail_key, scene_score, created_at",
    )
    .bind(id)
    .bind(duration_seconds)
    .bind(width)
    .bind(height)
    .bind(fps)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(row_to_media))
}

// ── Render Jobs ──────────────────────────────────────────────────────────────

fn row_to_render_job(r: sqlx::postgres::PgRow) -> RenderJob {
    let cfg_json: serde_json::Value = r.get("render_config_json");
    let render_config = serde_json::from_value::<RenderConfig>(cfg_json).unwrap_or_default();

    RenderJob {
        id: r.get("id"),
        project_id: r.get("project_id"),
        status: r.get("status"),
        progress: r.get("progress"),
        output_url: r.get("output_key"),
        error_message: r.get("error_message"),
        render_config,
        started_at: r.get("started_at"),
        completed_at: r.get("completed_at"),
        created_at: r.get("created_at"),
    }
}

pub async fn create_render_job(
    pool: &PgPool,
    project_id: Uuid,
    config: RenderConfig,
) -> AppResult<RenderJob> {
    let id = Uuid::new_v4();
    let now = Utc::now();
    let cfg_json = serde_json::to_value(&config)?;

    sqlx::query(
        "INSERT INTO render_jobs (id, project_id, status, progress, render_config_json, created_at, updated_at)
         VALUES ($1, $2, 'queued', 0, $3, $4, $4)",
    )
    .bind(id)
    .bind(project_id)
    .bind(cfg_json)
    .bind(now)
    .execute(pool)
    .await?;

    Ok(RenderJob {
        id,
        project_id,
        status: "queued".to_string(),
        progress: 0,
        output_url: None,
        error_message: None,
        render_config: config,
        started_at: None,
        completed_at: None,
        created_at: now,
    })
}

pub async fn get_render_job(pool: &PgPool, id: Uuid) -> AppResult<Option<RenderJob>> {
    let row = sqlx::query(
        "SELECT id, project_id, status, progress, output_key, error_message,
                render_config_json, started_at, completed_at, created_at
         FROM render_jobs WHERE id = $1 LIMIT 1",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(row_to_render_job))
}

pub async fn list_render_jobs(pool: &PgPool, project_id: Uuid) -> AppResult<Vec<RenderJob>> {
    let rows = sqlx::query(
        "SELECT id, project_id, status, progress, output_key, error_message,
                render_config_json, started_at, completed_at, created_at
         FROM render_jobs WHERE project_id = $1 ORDER BY created_at DESC",
    )
    .bind(project_id)
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(row_to_render_job).collect())
}

pub async fn update_render_progress(
    pool: &PgPool,
    id: Uuid,
    status: &str,
    progress: i32,
) -> AppResult<()> {
    sqlx::query(
        "UPDATE render_jobs
         SET status = $2, progress = $3, started_at = COALESCE(started_at, NOW()), updated_at = NOW()
         WHERE id = $1",
    )
    .bind(id)
    .bind(status)
    .bind(progress.clamp(0, 100))
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn complete_render_job(pool: &PgPool, id: Uuid, output_url: &str) -> AppResult<()> {
    sqlx::query(
        "UPDATE render_jobs
         SET status = 'completed', progress = 100, output_key = $2,
             completed_at = NOW(), updated_at = NOW()
         WHERE id = $1",
    )
    .bind(id)
    .bind(output_url)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn fail_render_job(pool: &PgPool, id: Uuid, error_message: &str) -> AppResult<()> {
    sqlx::query(
        "UPDATE render_jobs
         SET status = 'failed', error_message = $2,
             completed_at = NOW(), updated_at = NOW()
         WHERE id = $1",
    )
    .bind(id)
    .bind(error_message)
    .execute(pool)
    .await?;
    Ok(())
}
