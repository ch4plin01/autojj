use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct StorageConfig {
    pub endpoint: String,
    pub access_key: String,
    pub secret_key: String,
    pub bucket: String,
    pub region: String,
    pub public_url: Option<String>,
}

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub app_env: String,
    pub host: String,
    pub port: u16,
    pub database_url: Option<String>,
    pub jwt_secret: String,
    pub jwt_secret_is_default: bool,
    pub data_dir: PathBuf,
    pub allowed_origins: Vec<String>,
    pub max_concurrent_renders: usize,
    pub max_upload_bytes: usize,
    pub ffmpeg_bin: String,
    pub ffprobe_bin: String,
    pub s3: Option<StorageConfig>,
    pub templates_path: Option<PathBuf>,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let app_env = env_non_empty("APP_ENV")
            .or_else(|| env_non_empty("AUTOJJ_ENV"))
            .or_else(|| env_non_empty("RUST_ENV"))
            .unwrap_or_else(|| "development".to_string());
        let host = env_non_empty("HOST").unwrap_or_else(|| "127.0.0.1".to_string());
        let port = env_non_empty("PORT")
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(5000);

        let database_url = env_non_empty("DATABASE_URL");

        let (jwt_secret, jwt_secret_is_default) = match env_non_empty("JWT_SECRET") {
            Some(secret) => (secret, false),
            None => (
                "autojj-dev-secret-change-in-prod-min-32-chars".to_string(),
                true,
            ),
        };

        let data_dir = env_non_empty("DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("./data"));

        let allowed_origins = env_non_empty("ALLOWED_ORIGINS")
            .map(|raw| {
                raw.split(',')
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
            })
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| {
                vec![
                    "http://localhost:3000".to_string(),
                    "http://127.0.0.1:3000".to_string(),
                ]
            });

        let max_concurrent_renders = env_non_empty("MAX_CONCURRENT_RENDERS")
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|&n| n >= 1)
            .unwrap_or(2);

        let max_upload_bytes = env_non_empty("MAX_UPLOAD_BYTES")
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|&n| n >= 1024)
            .unwrap_or(250 * 1024 * 1024);

        let ffmpeg_bin = env_non_empty("FFMPEG_BIN").unwrap_or_else(|| "ffmpeg".to_string());
        let ffprobe_bin = env_non_empty("FFPROBE_BIN").unwrap_or_else(|| "ffprobe".to_string());

        let s3 = match (
            env_non_empty("STORAGE_ENDPOINT"),
            env_non_empty("STORAGE_ACCESS_KEY"),
            env_non_empty("STORAGE_SECRET_KEY"),
            env_non_empty("STORAGE_BUCKET"),
        ) {
            (Some(endpoint), Some(access_key), Some(secret_key), Some(bucket)) => {
                Some(StorageConfig {
                    endpoint: endpoint.trim_end_matches('/').to_string(),
                    access_key,
                    secret_key,
                    bucket,
                    region: env_non_empty("STORAGE_REGION").unwrap_or_else(|| "auto".to_string()),
                    public_url: env_non_empty("STORAGE_PUBLIC_URL")
                        .map(|u| u.trim_end_matches('/').to_string()),
                })
            }
            _ => None,
        };

        let templates_path = env_non_empty("TEMPLATES_PATH").map(PathBuf::from);

        Self {
            app_env,
            host,
            port,
            database_url,
            jwt_secret,
            jwt_secret_is_default,
            data_dir,
            allowed_origins,
            max_concurrent_renders,
            max_upload_bytes,
            ffmpeg_bin,
            ffprobe_bin,
            s3,
            templates_path,
        }
    }

    pub fn is_production(&self) -> bool {
        self.app_env.eq_ignore_ascii_case("production")
            || self.database_url.is_some()
            || !matches!(self.host.as_str(), "127.0.0.1" | "localhost" | "::1")
    }

    pub fn validate_security(&self) -> Result<(), String> {
        if self.is_production() {
            if self.jwt_secret_is_default {
                return Err(
                    "JWT_SECRET must be explicitly set in production, database, or non-loopback mode"
                        .to_string(),
                );
            }
            if self.jwt_secret.len() < 32 {
                return Err("JWT_SECRET must be at least 32 characters in production".to_string());
            }
            if self.jwt_secret.contains("change-in-prod")
                || self.jwt_secret.starts_with("REPLACE_WITH_")
            {
                return Err(
                    "JWT_SECRET must not use a placeholder or development value in production"
                        .to_string(),
                );
            }
        }
        Ok(())
    }

    pub fn for_test(data_dir: PathBuf) -> Self {
        Self {
            app_env: "test".to_string(),
            host: "127.0.0.1".to_string(),
            port: 0,
            database_url: None,
            jwt_secret: "test-jwt-secret-key-for-integration-tests-12345".to_string(),
            jwt_secret_is_default: false,
            data_dir,
            allowed_origins: vec!["http://localhost:3000".to_string()],
            max_concurrent_renders: 2,
            max_upload_bytes: 250 * 1024 * 1024,
            ffmpeg_bin: "ffmpeg".to_string(),
            ffprobe_bin: "ffprobe".to_string(),
            s3: None,
            templates_path: None,
        }
    }
}

fn env_non_empty(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}
