use crate::error::{AppError, AppResult};
use crate::models::AuthTokens;
use crate::AppState;
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use chrono::{Duration, Utc};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub const ACCESS_TOKEN_TTL_SECS: i64 = 7 * 24 * 60 * 60;
pub const REFRESH_TOKEN_TTL_SECS: i64 = 30 * 24 * 60 * 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claims {
    pub sub: Uuid,
    pub typ: String,
    pub exp: usize,
    pub iat: usize,
    #[serde(default)]
    pub jti: Option<Uuid>,
}

pub fn hash_password(password: &str) -> AppResult<String> {
    let salt = SaltString::generate(&mut OsRng);
    let argon2 = Argon2::default();
    argon2
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| AppError::Internal(format!("password hashing failed: {e}")))
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub fn generate_tokens(user_id: Uuid, secret: &str) -> AppResult<AuthTokens> {
    let now = Utc::now();
    let access_claims = Claims {
        sub: user_id,
        typ: "access".to_string(),
        iat: now.timestamp() as usize,
        exp: (now + Duration::seconds(ACCESS_TOKEN_TTL_SECS)).timestamp() as usize,
        jti: Some(Uuid::new_v4()),
    };
    let refresh_claims = Claims {
        sub: user_id,
        typ: "refresh".to_string(),
        iat: now.timestamp() as usize,
        exp: (now + Duration::seconds(REFRESH_TOKEN_TTL_SECS)).timestamp() as usize,
        jti: Some(Uuid::new_v4()),
    };

    let key = EncodingKey::from_secret(secret.as_bytes());
    let access_token = encode(&Header::default(), &access_claims, &key)
        .map_err(|e| AppError::Internal(format!("jwt encode failed: {e}")))?;
    let refresh_token = encode(&Header::default(), &refresh_claims, &key)
        .map_err(|e| AppError::Internal(format!("jwt encode failed: {e}")))?;

    Ok(AuthTokens {
        access_token,
        refresh_token,
        expires_in: ACCESS_TOKEN_TTL_SECS,
    })
}

pub fn verify_token(token: &str, secret: &str, expected_type: &str) -> AppResult<Claims> {
    let mut validation = Validation::default();
    validation.validate_exp = true;
    let data = decode::<Claims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &validation,
    )
    .map_err(|_| AppError::Unauthorized("Invalid or expired token".to_string()))?;

    if data.claims.typ != expected_type {
        return Err(AppError::Unauthorized("Invalid token type".to_string()));
    }
    Ok(data.claims)
}

#[derive(Debug, Clone)]
pub struct AuthUser {
    pub user_id: Uuid,
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let header = parts
            .headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| AppError::Unauthorized("Missing Authorization header".to_string()))?;

        let token = header
            .strip_prefix("Bearer ")
            .or_else(|| header.strip_prefix("bearer "))
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .ok_or_else(|| AppError::Unauthorized("Invalid Authorization header".to_string()))?;

        let claims = verify_token(token, &state.config.jwt_secret, "access")?;
        Ok(AuthUser {
            user_id: claims.sub,
        })
    }
}
