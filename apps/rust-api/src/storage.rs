use crate::config::StorageConfig;
use crate::error::{AppError, AppResult};
use chrono::Utc;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use uuid::Uuid;

type HmacSha256 = Hmac<Sha256>;

#[derive(Clone)]
pub struct StorageService {
    data_dir: PathBuf,
    s3: Option<StorageConfig>,
}

impl StorageService {
    pub async fn new(data_dir: PathBuf, s3: Option<StorageConfig>) -> AppResult<Self> {
        tokio::fs::create_dir_all(data_dir.join("media")).await?;
        tokio::fs::create_dir_all(data_dir.join("renders")).await?;
        Ok(Self { data_dir, s3 })
    }

    pub fn mode(&self) -> &'static str {
        if self.s3.is_some() {
            "s3+local"
        } else {
            "local"
        }
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    pub fn sanitize_ext(file_name: &str) -> String {
        let raw_ext = Path::new(file_name)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let filtered: String = raw_ext
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .take(8)
            .collect();
        if filtered.is_empty() {
            "bin".to_string()
        } else {
            filtered
        }
    }

    pub fn media_storage_key(project_id: Uuid, media_id: Uuid, file_name: &str) -> String {
        let ext = Self::sanitize_ext(file_name);
        format!("projects/{project_id}/media/{media_id}.{ext}")
    }

    pub fn render_output_path(&self, job_id: Uuid) -> PathBuf {
        self.data_dir.join("renders").join(format!("{job_id}.mp4"))
    }

    /// Resolve a storage key safely inside `data_dir/media` without allowing traversal.
    pub fn local_media_path(&self, storage_key: &str) -> AppResult<PathBuf> {
        if storage_key.is_empty()
            || storage_key.contains('\0')
            || storage_key.contains(':')
            || storage_key.starts_with('/')
            || storage_key.starts_with('\\')
        {
            return Err(AppError::BadRequest("Invalid storage key".to_string()));
        }
        let cleaned = storage_key.replace('\\', "/");
        let mut safe_rel = PathBuf::new();
        for comp in Path::new(&cleaned).components() {
            match comp {
                std::path::Component::Normal(seg) => safe_rel.push(seg),
                _ => return Err(AppError::BadRequest("Invalid storage key".to_string())),
            }
        }
        if safe_rel.as_os_str().is_empty() {
            return Err(AppError::BadRequest("Invalid storage key".to_string()));
        }
        Ok(self.data_dir.join("media").join(safe_rel))
    }

    pub async fn save_media_bytes(&self, storage_key: &str, bytes: &[u8]) -> AppResult<PathBuf> {
        let path = self.local_media_path(storage_key)?;
        if let Some(parent) = path.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        tokio::fs::write(&path, bytes).await?;
        Ok(path)
    }

    /// Generate an S3/MinIO SigV4 presigned PUT URL if S3 config is present.
    pub fn presign_put_url(&self, storage_key: &str, expires_secs: u64) -> Option<String> {
        let cfg = self.s3.as_ref()?;
        let now = Utc::now();
        let amz_date = now.format("%Y%m%dT%H%M%SZ").to_string();
        let date_stamp = now.format("%Y%m%d").to_string();

        let endpoint_without_scheme = cfg
            .endpoint
            .strip_prefix("https://")
            .or_else(|| cfg.endpoint.strip_prefix("http://"))
            .unwrap_or(&cfg.endpoint);
        let host = endpoint_without_scheme
            .split('/')
            .next()
            .unwrap_or(endpoint_without_scheme);

        let key = storage_key.trim_start_matches('/');
        let canonical_uri = format!(
            "/{}/{}",
            encode_uri_segment(&cfg.bucket),
            encode_uri_path(key)
        );

        let credential_scope = format!("{date_stamp}/{}/s3/aws4_request", cfg.region);
        let credential = format!("{}/{credential_scope}", cfg.access_key);

        let mut query_params = vec![
            (
                "X-Amz-Algorithm".to_string(),
                "AWS4-HMAC-SHA256".to_string(),
            ),
            ("X-Amz-Credential".to_string(), credential),
            ("X-Amz-Date".to_string(), amz_date.clone()),
            ("X-Amz-Expires".to_string(), expires_secs.to_string()),
            ("X-Amz-SignedHeaders".to_string(), "host".to_string()),
        ];
        query_params.sort_by(|a, b| a.0.cmp(&b.0));

        let canonical_query = query_params
            .iter()
            .map(|(k, v)| format!("{}={}", uri_encode(k), uri_encode(v)))
            .collect::<Vec<_>>()
            .join("&");

        let canonical_headers = format!("host:{host}\n");
        let canonical_request = format!(
            "PUT\n{canonical_uri}\n{canonical_query}\n{canonical_headers}\nhost\nUNSIGNED-PAYLOAD"
        );

        let cr_hash = hex::encode(Sha256::digest(canonical_request.as_bytes()));
        let string_to_sign = format!("AWS4-HMAC-SHA256\n{amz_date}\n{credential_scope}\n{cr_hash}");

        let k_date = hmac_sha256(
            format!("AWS4{}", cfg.secret_key).as_bytes(),
            date_stamp.as_bytes(),
        );
        let k_region = hmac_sha256(&k_date, cfg.region.as_bytes());
        let k_service = hmac_sha256(&k_region, b"s3");
        let k_signing = hmac_sha256(&k_service, b"aws4_request");
        let signature = hex::encode(hmac_sha256(&k_signing, string_to_sign.as_bytes()));

        Some(format!(
            "{}{}?{}&X-Amz-Signature={signature}",
            cfg.endpoint, canonical_uri, canonical_query
        ))
    }

    pub fn s3_public_url(&self, storage_key: &str) -> Option<String> {
        let cfg = self.s3.as_ref()?;
        let base = cfg.public_url.as_ref()?;
        Some(format!("{}/{}", base, storage_key.trim_start_matches('/')))
    }
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC can take key of any size");
    mac.update(data);
    mac.finalize().into_bytes().to_vec()
}

fn uri_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn encode_uri_segment(seg: &str) -> String {
    uri_encode(seg)
}

fn encode_uri_path(path: &str) -> String {
    path.split('/')
        .map(encode_uri_segment)
        .collect::<Vec<_>>()
        .join("/")
}
