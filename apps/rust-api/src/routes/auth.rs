use crate::auth::{generate_tokens, hash_password, verify_password, verify_token, AuthUser};
use crate::error::{AppError, AppResult};
use crate::models::{ApiResponse, AuthResponse, StoredUser, User};
use crate::AppState;
use axum::{extract::State, http::StatusCode, Json};
use chrono::Utc;
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Deserialize)]
pub struct RegisterRequest {
    pub name: String,
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefreshRequest {
    pub refresh_token: String,
}

#[derive(Debug, Deserialize)]
pub struct ForgotPasswordRequest {
    pub email: String,
}

pub async fn register(
    State(state): State<AppState>,
    Json(req): Json<RegisterRequest>,
) -> AppResult<(StatusCode, Json<ApiResponse<AuthResponse>>)> {
    let name = req.name.trim();
    let email = req.email.trim().to_ascii_lowercase();

    if name.is_empty() || name.len() > 120 {
        return Err(AppError::BadRequest(
            "Name must be between 1 and 120 characters".to_string(),
        ));
    }
    if !email.contains('@') || email.len() > 255 {
        return Err(AppError::BadRequest("Invalid email address".to_string()));
    }
    if req.password.len() < 8 || req.password.len() > 128 {
        return Err(AppError::BadRequest(
            "Password must be between 8 and 128 characters".to_string(),
        ));
    }

    if state.store.find_user_by_email(&email).await?.is_some() {
        return Err(AppError::Conflict("Email already taken".to_string()));
    }

    let password_hash = hash_password(&req.password)?;
    let stored = StoredUser {
        id: Uuid::new_v4(),
        email,
        name: name.to_string(),
        password_hash,
        avatar_url: None,
        plan: "free".to_string(),
        created_at: Utc::now(),
    };

    let created = state.store.create_user(stored).await?;
    let tokens = generate_tokens(created.id, &state.config.jwt_secret)?;
    let user = created.into_public();

    Ok((
        StatusCode::CREATED,
        Json(ApiResponse::ok(AuthResponse { user, tokens })),
    ))
}

pub async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> AppResult<Json<ApiResponse<AuthResponse>>> {
    let email = req.email.trim().to_ascii_lowercase();
    let user = state
        .store
        .find_user_by_email(&email)
        .await?
        .ok_or_else(|| AppError::Unauthorized("Invalid email or password".to_string()))?;

    if !verify_password(&req.password, &user.password_hash) {
        return Err(AppError::Unauthorized(
            "Invalid email or password".to_string(),
        ));
    }

    let tokens = generate_tokens(user.id, &state.config.jwt_secret)?;
    Ok(Json(ApiResponse::ok(AuthResponse {
        user: user.into_public(),
        tokens,
    })))
}

pub async fn refresh(
    State(state): State<AppState>,
    Json(req): Json<RefreshRequest>,
) -> AppResult<Json<ApiResponse<serde_json::Value>>> {
    let claims = verify_token(&req.refresh_token, &state.config.jwt_secret, "refresh")?;
    state
        .store
        .find_user_by_id(claims.sub)
        .await?
        .ok_or_else(|| AppError::Unauthorized("Invalid or expired token".to_string()))?;
    let tokens = generate_tokens(claims.sub, &state.config.jwt_secret)?;
    Ok(Json(ApiResponse::ok(json!({
        "accessToken": tokens.access_token,
        "refreshToken": tokens.refresh_token,
        "expiresIn": tokens.expires_in,
    }))))
}

pub async fn me(
    auth: AuthUser,
    State(state): State<AppState>,
) -> AppResult<Json<ApiResponse<User>>> {
    let user = state
        .store
        .find_user_by_id(auth.user_id)
        .await?
        .ok_or_else(|| AppError::NotFound("User not found".to_string()))?;
    Ok(Json(ApiResponse::ok(user.into_public())))
}

pub async fn logout() -> Json<ApiResponse<serde_json::Value>> {
    Json(ApiResponse::ok_msg(json!({}), "Logged out"))
}

pub async fn forgot_password(
    Json(req): Json<ForgotPasswordRequest>,
) -> AppResult<Json<ApiResponse<serde_json::Value>>> {
    if !req.email.contains('@') {
        return Err(AppError::BadRequest("Invalid email address".to_string()));
    }
    Ok(Json(ApiResponse::ok_msg(
        json!({}),
        "If that email is registered, reset instructions have been queued.",
    )))
}
