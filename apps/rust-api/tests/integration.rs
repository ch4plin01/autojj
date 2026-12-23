use autojj_rust_api::{build_router, config::AppConfig, dsp::beat::analyze_pcm, AppState};
use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::f32::consts::PI;
use std::time::Duration;
use tempfile::TempDir;
use tokio::process::Command;
use tower::ServiceExt;

async fn make_app() -> (axum::Router, TempDir) {
    let tmp = TempDir::new().expect("tempdir");
    let cfg = AppConfig::for_test(tmp.path().to_path_buf());
    let state = AppState::init(cfg).await.expect("init state");
    (build_router(state), tmp)
}

async fn send_json(
    app: &axum::Router,
    method: &str,
    uri: &str,
    token: Option<&str>,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(t) = token {
        builder = builder.header(header::AUTHORIZATION, format!("Bearer {t}"));
    }
    let req_body = match body {
        Some(v) => {
            builder = builder.header(header::CONTENT_TYPE, "application/json");
            Body::from(v.to_string())
        }
        None => Body::empty(),
    };
    let req = builder.body(req_body).expect("build request");
    let resp = app.clone().oneshot(req).await.expect("oneshot");
    let status = resp.status();
    let bytes = resp.into_body().collect().await.expect("body").to_bytes();
    let json = serde_json::from_slice(&bytes)
        .unwrap_or_else(|_| json!({ "raw": String::from_utf8_lossy(&bytes) }));
    (status, json)
}

fn multipart_body(
    boundary: &str,
    field_name: &str,
    filename: &str,
    content_type: &str,
    data: &[u8],
) -> Vec<u8> {
    let mut buf = Vec::new();
    buf.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"{field_name}\"; filename=\"{filename}\"\r\nContent-Type: {content_type}\r\n\r\n"
        )
        .as_bytes(),
    );
    buf.extend_from_slice(data);
    buf.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    buf
}

#[tokio::test]
async fn health_check_reports_ok_and_ffmpeg() {
    let (app, _tmp) = make_app().await;
    let (status, body) = send_json(&app, "GET", "/health", None, None).await;
    assert_eq!(status, StatusCode::OK, "body: {body}");
    assert_eq!(body["success"], true);
    assert_eq!(body["data"]["status"], "ok");
    assert_eq!(body["data"]["database"]["backend"], "local-json");
    assert_eq!(body["data"]["database"]["connected"], true);
    assert_eq!(body["data"]["ffmpeg"]["available"], true);
}

#[tokio::test]
async fn auth_projects_and_templates_flow() {
    let (app, _tmp) = make_app().await;

    // Templates public endpoint
    let (t_status, t_body) = send_json(&app, "GET", "/api/templates", None, None).await;
    assert_eq!(t_status, StatusCode::OK, "body: {t_body}");
    assert!(t_body["data"].as_array().unwrap().len() >= 6);

    // Register
    let (status, reg) = send_json(
        &app,
        "POST",
        "/api/auth/register",
        None,
        Some(json!({
            "name": "Jay Test",
            "email": "jay@example.com",
            "password": "password123"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "reg: {reg}");
    let token = reg["data"]["tokens"]["accessToken"]
        .as_str()
        .unwrap()
        .to_string();
    let refresh = reg["data"]["tokens"]["refreshToken"]
        .as_str()
        .unwrap()
        .to_string();

    // Duplicate register returns 409
    let (dup_status, _) = send_json(
        &app,
        "POST",
        "/api/auth/register",
        None,
        Some(json!({
            "name": "Jay Test",
            "email": "jay@example.com",
            "password": "password123"
        })),
    )
    .await;
    assert_eq!(dup_status, StatusCode::CONFLICT);

    // Login
    let (l_status, login) = send_json(
        &app,
        "POST",
        "/api/auth/login",
        None,
        Some(json!({ "email": "jay@example.com", "password": "password123" })),
    )
    .await;
    assert_eq!(l_status, StatusCode::OK, "login: {login}");

    // Me
    let (me_status, me) = send_json(&app, "GET", "/api/auth/me", Some(&token), None).await;
    assert_eq!(me_status, StatusCode::OK, "me: {me}");
    assert_eq!(me["data"]["email"], "jay@example.com");

    // Refresh
    let (ref_status, ref_body) = send_json(
        &app,
        "POST",
        "/api/auth/refresh",
        None,
        Some(json!({ "refreshToken": refresh })),
    )
    .await;
    assert_eq!(ref_status, StatusCode::OK, "refresh: {ref_body}");
    assert!(ref_body["data"]["accessToken"].as_str().is_some());

    // Create project
    let (p_status, proj) = send_json(
        &app,
        "POST",
        "/api/projects",
        Some(&token),
        Some(json!({ "title": "My Rust Edit" })),
    )
    .await;
    assert_eq!(p_status, StatusCode::CREATED, "proj: {proj}");
    let project_id = proj["data"]["id"].as_str().unwrap().to_string();

    // List projects
    let (list_status, list) = send_json(&app, "GET", "/api/projects", Some(&token), None).await;
    assert_eq!(list_status, StatusCode::OK);
    assert_eq!(list["data"]["total"], 1);

    // Patch project
    let (patch_status, patched) = send_json(
        &app,
        "PATCH",
        &format!("/api/projects/{project_id}"),
        Some(&token),
        Some(json!({ "title": "Renamed Edit", "templateId": "sigma" })),
    )
    .await;
    assert_eq!(patch_status, StatusCode::OK, "patched: {patched}");
    assert_eq!(patched["data"]["title"], "Renamed Edit");
    assert_eq!(patched["data"]["templateId"], "sigma");

    // Delete project
    let (del_status, _) = send_json(
        &app,
        "DELETE",
        &format!("/api/projects/{project_id}"),
        Some(&token),
        None,
    )
    .await;
    assert_eq!(del_status, StatusCode::OK);

    let (nf_status, _) = send_json(
        &app,
        "GET",
        &format!("/api/projects/{project_id}"),
        Some(&token),
        None,
    )
    .await;
    assert_eq!(nf_status, StatusCode::NOT_FOUND);
}

#[test]
fn dsp_beat_detector_estimates_120_bpm_synthetic_track() {
    let sr = 22_050u32;
    let duration_s = 8.0f32;
    let n = (sr as f32 * duration_s) as usize;
    let mut samples = vec![0.0f32; n];
    // 120 BPM => 0.5s per beat
    let beat_interval = (sr as f32 * 0.5) as usize;
    let mut beat_pos = 0usize;
    while beat_pos < n {
        let len = (sr as usize / 10).min(n - beat_pos);
        for i in 0..len {
            let t = i as f32 / sr as f32;
            let env = (-t * 35.0).exp();
            samples[beat_pos + i] += env * (2.0 * PI * 90.0 * t).sin();
        }
        beat_pos += beat_interval;
    }

    let analysis = analyze_pcm(&samples, sr).expect("beat analysis");
    assert!(
        (analysis.bpm - 120.0).abs() <= 6.0,
        "expected ~120 BPM, got {}",
        analysis.bpm
    );
    assert!(
        analysis.beats.len() >= 10,
        "expected >=10 beats, got {}",
        analysis.beats.len()
    );
    assert!(!analysis.intensity.is_empty());
}

#[tokio::test]
async fn end_to_end_upload_beat_render_and_download() {
    let (app, tmp) = make_app().await;

    // Generate real 1s test MP4 clip and 1.2s test WAV audio via ffmpeg
    let clip_path = tmp.path().join("test_clip.mp4");
    let audio_path = tmp.path().join("test_audio.wav");

    let c_status = Command::new("ffmpeg")
        .args([
            "-y",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=1.2:size=320x240:rate=30",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
        ])
        .arg(&clip_path)
        .status()
        .await
        .expect("ffmpeg test clip");
    assert!(c_status.success());

    let a_status = Command::new("ffmpeg")
        .args([
            "-y",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=1.2",
            "-ar",
            "22050",
            "-ac",
            "1",
        ])
        .arg(&audio_path)
        .status()
        .await
        .expect("ffmpeg test audio");
    assert!(a_status.success());

    // Register & create project
    let (_, reg) = send_json(
        &app,
        "POST",
        "/api/auth/register",
        None,
        Some(json!({ "name": "Render Tester", "email": "render@example.com", "password": "password123" })),
    )
    .await;
    let token = reg["data"]["tokens"]["accessToken"]
        .as_str()
        .unwrap()
        .to_string();

    let (_, proj) = send_json(
        &app,
        "POST",
        "/api/projects",
        Some(&token),
        Some(json!({ "title": "E2E Render" })),
    )
    .await;
    let project_id = proj["data"]["id"].as_str().unwrap().to_string();

    // Upload video clip
    let clip_bytes = tokio::fs::read(&clip_path).await.unwrap();
    let boundary = "----AutoJJBoundaryVideo";
    let body = multipart_body(boundary, "file", "test_clip.mp4", "video/mp4", &clip_bytes);
    let req = Request::builder()
        .method("POST")
        .uri(format!("/api/projects/{project_id}/media/upload"))
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .header(
            header::CONTENT_TYPE,
            format!("multipart/form-data; boundary={boundary}"),
        )
        .body(Body::from(body))
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);
    let clip_response_bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let clip_response_json: Value = serde_json::from_slice(&clip_response_bytes).unwrap();
    let media_id = clip_response_json["data"]["id"].as_str().unwrap();

    let unauth_media_req = Request::builder()
        .method("GET")
        .uri(format!("/api/media/{media_id}/file"))
        .body(Body::empty())
        .unwrap();
    let unauth_media_resp = app.clone().oneshot(unauth_media_req).await.unwrap();
    assert_eq!(unauth_media_resp.status(), StatusCode::UNAUTHORIZED);

    let auth_media_req = Request::builder()
        .method("GET")
        .uri(format!("/api/media/{media_id}/file"))
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .body(Body::empty())
        .unwrap();
    let auth_media_resp = app.clone().oneshot(auth_media_req).await.unwrap();
    assert_eq!(auth_media_resp.status(), StatusCode::OK);

    // Upload audio
    let audio_bytes = tokio::fs::read(&audio_path).await.unwrap();
    let ab = "----AutoJJBoundaryAudio";
    let abody = multipart_body(ab, "file", "test_audio.wav", "audio/wav", &audio_bytes);
    let areq = Request::builder()
        .method("POST")
        .uri(format!("/api/projects/{project_id}/media/upload"))
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .header(
            header::CONTENT_TYPE,
            format!("multipart/form-data; boundary={ab}"),
        )
        .body(Body::from(abody))
        .unwrap();
    let aresp = app.clone().oneshot(areq).await.unwrap();
    assert_eq!(aresp.status(), StatusCode::CREATED);

    // Analyze beat on stored audio
    let bb = "----AutoJJBoundaryBeat";
    let bbody = multipart_body(bb, "file", "test_audio.wav", "audio/wav", &audio_bytes);
    let breq = Request::builder()
        .method("POST")
        .uri(format!("/api/projects/{project_id}/analyze-beat"))
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .header(
            header::CONTENT_TYPE,
            format!("multipart/form-data; boundary={bb}"),
        )
        .body(Body::from(bbody))
        .unwrap();
    let bresp = app.clone().oneshot(breq).await.unwrap();
    assert_eq!(bresp.status(), StatusCode::OK);

    // Enqueue render
    let (r_status, r_body) = send_json(
        &app,
        "POST",
        &format!("/api/projects/{project_id}/render"),
        Some(&token),
        Some(json!({
            "width": 360,
            "height": 640,
            "fps": 30,
            "format": "mp4",
            "quality": "draft",
            "platform": "tiktok"
        })),
    )
    .await;
    assert_eq!(r_status, StatusCode::ACCEPTED, "render enqueue: {r_body}");
    let job_id = r_body["data"]["id"].as_str().unwrap().to_string();

    let (unauth_job_status, _) = send_json(
        &app,
        "GET",
        &format!("/api/render-jobs/{job_id}"),
        None,
        None,
    )
    .await;
    assert_eq!(unauth_job_status, StatusCode::UNAUTHORIZED);

    // Poll until completed
    let mut final_status = String::new();
    for _ in 0..60 {
        tokio::time::sleep(Duration::from_millis(250)).await;
        let (_, jb) = send_json(
            &app,
            "GET",
            &format!("/api/render-jobs/{job_id}"),
            Some(&token),
            None,
        )
        .await;
        final_status = jb["data"]["status"].as_str().unwrap_or("").to_string();
        if final_status == "completed" || final_status == "failed" {
            assert_eq!(final_status, "completed", "job failed: {jb}");
            break;
        }
    }
    assert_eq!(
        final_status, "completed",
        "render job did not finish in time"
    );

    // Unauthenticated download must fail with 401
    let unauth_dreq = Request::builder()
        .method("GET")
        .uri(format!("/api/render-jobs/{job_id}/download"))
        .body(Body::empty())
        .unwrap();
    let unauth_dresp = app.clone().oneshot(unauth_dreq).await.unwrap();
    assert_eq!(unauth_dresp.status(), StatusCode::UNAUTHORIZED);

    // Download output MP4
    let dreq = Request::builder()
        .method("GET")
        .uri(format!("/api/render-jobs/{job_id}/download"))
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .body(Body::empty())
        .unwrap();
    let dresp = app.clone().oneshot(dreq).await.unwrap();
    assert_eq!(dresp.status(), StatusCode::OK);
    assert_eq!(
        dresp
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok()),
        Some("video/mp4")
    );
    let mp4_bytes = dresp.into_body().collect().await.unwrap().to_bytes();
    assert!(
        mp4_bytes.len() > 1000,
        "downloaded mp4 too small: {}",
        mp4_bytes.len()
    );

    let out_file = tmp.path().join("downloaded.mp4");
    tokio::fs::write(&out_file, &mp4_bytes).await.unwrap();
    let probe = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=codec_name,width,height",
            "-of",
            "json",
        ])
        .arg(&out_file)
        .output()
        .await
        .unwrap();
    assert!(probe.status.success());
    let probe_json: Value = serde_json::from_slice(&probe.stdout).unwrap();
    assert_eq!(probe_json["streams"][0]["codec_name"], "h264");
    assert_eq!(probe_json["streams"][0]["width"], 360);
    assert_eq!(probe_json["streams"][0]["height"], 640);
}

#[tokio::test]
async fn tenant_isolation_blocks_cross_user_access() {
    let (app, tmp) = make_app().await;

    let clip_path = tmp.path().join("owner_clip.mp4");
    let c_status = Command::new("ffmpeg")
        .args([
            "-y",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=0.8:size=320x240:rate=30",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
        ])
        .arg(&clip_path)
        .status()
        .await
        .expect("ffmpeg owner clip");
    assert!(c_status.success());

    // Register User A and User B
    let (sa, reg_a) = send_json(
        &app,
        "POST",
        "/api/auth/register",
        None,
        Some(json!({ "name": "User A", "email": "user-a@example.com", "password": "password123" })),
    )
    .await;
    assert_eq!(sa, StatusCode::CREATED, "reg_a: {reg_a}");
    let token_a = reg_a["data"]["tokens"]["accessToken"]
        .as_str()
        .unwrap()
        .to_string();

    let (sb, reg_b) = send_json(
        &app,
        "POST",
        "/api/auth/register",
        None,
        Some(json!({ "name": "User B", "email": "user-b@example.com", "password": "password123" })),
    )
    .await;
    assert_eq!(sb, StatusCode::CREATED, "reg_b: {reg_b}");
    let token_b = reg_b["data"]["tokens"]["accessToken"]
        .as_str()
        .unwrap()
        .to_string();

    // User A creates project, uploads media, and completes render
    let (_, proj_a) = send_json(
        &app,
        "POST",
        "/api/projects",
        Some(&token_a),
        Some(json!({ "title": "User A Secret Project" })),
    )
    .await;
    let project_a_id = proj_a["data"]["id"].as_str().unwrap().to_string();

    let (_, proj_b) = send_json(
        &app,
        "POST",
        "/api/projects",
        Some(&token_b),
        Some(json!({ "title": "User B Own Project" })),
    )
    .await;
    let project_b_id = proj_b["data"]["id"].as_str().unwrap().to_string();

    let clip_bytes = tokio::fs::read(&clip_path).await.unwrap();
    let boundary = "----AutoJJTenantBoundary";
    let body = multipart_body(boundary, "file", "owner_clip.mp4", "video/mp4", &clip_bytes);
    let req = Request::builder()
        .method("POST")
        .uri(format!("/api/projects/{project_a_id}/media/upload"))
        .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
        .header(
            header::CONTENT_TYPE,
            format!("multipart/form-data; boundary={boundary}"),
        )
        .body(Body::from(body))
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);
    let media_json: Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    let media_a_id = media_json["data"]["id"].as_str().unwrap().to_string();

    let (r_status, r_body) = send_json(
        &app,
        "POST",
        &format!("/api/projects/{project_a_id}/render"),
        Some(&token_a),
        Some(json!({
            "width": 360,
            "height": 640,
            "fps": 30,
            "format": "mp4",
            "quality": "draft",
            "platform": "tiktok"
        })),
    )
    .await;
    assert_eq!(r_status, StatusCode::ACCEPTED, "render enqueue: {r_body}");
    let job_a_id = r_body["data"]["id"].as_str().unwrap().to_string();

    let mut final_status = String::new();
    for _ in 0..60 {
        tokio::time::sleep(Duration::from_millis(250)).await;
        let (_, jb) = send_json(
            &app,
            "GET",
            &format!("/api/render-jobs/{job_a_id}"),
            Some(&token_a),
            None,
        )
        .await;
        final_status = jb["data"]["status"].as_str().unwrap_or("").to_string();
        if final_status == "completed" || final_status == "failed" {
            assert_eq!(final_status, "completed", "job failed: {jb}");
            break;
        }
    }
    assert_eq!(final_status, "completed");

    // Unauthenticated requests must be 401
    for (method, uri) in [
        ("GET", format!("/api/projects/{project_a_id}")),
        ("GET", format!("/api/projects/{project_a_id}/media")),
        ("GET", format!("/api/media/{media_a_id}/file")),
        ("GET", format!("/api/projects/{project_a_id}/render-jobs")),
        ("GET", format!("/api/render-jobs/{job_a_id}")),
        ("GET", format!("/api/render-jobs/{job_a_id}/download")),
    ] {
        let (st, _) = send_json(&app, method, &uri, None, None).await;
        assert_eq!(
            st,
            StatusCode::UNAUTHORIZED,
            "expected 401 for unauth {method} {uri}, got {st}"
        );
    }

    // User B must receive 404 for all User A resources without disclosure
    assert_eq!(
        send_json(
            &app,
            "GET",
            &format!("/api/projects/{project_a_id}"),
            Some(&token_b),
            None
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send_json(
            &app,
            "PATCH",
            &format!("/api/projects/{project_a_id}"),
            Some(&token_b),
            Some(json!({ "title": "Hacked" })),
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send_json(
            &app,
            "DELETE",
            &format!("/api/projects/{project_a_id}"),
            Some(&token_b),
            None
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send_json(
            &app,
            "GET",
            &format!("/api/projects/{project_a_id}/media"),
            Some(&token_b),
            None
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );

    let b_upload = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/projects/{project_a_id}/media/upload"))
                .header(header::AUTHORIZATION, format!("Bearer {token_b}"))
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(multipart_body(
                    boundary,
                    "file",
                    "evil.mp4",
                    "video/mp4",
                    &clip_bytes,
                )))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(b_upload.status(), StatusCode::NOT_FOUND);

    assert_eq!(
        send_json(
            &app,
            "POST",
            &format!("/api/projects/{project_a_id}/media/upload-url"),
            Some(&token_b),
            Some(json!({
                "fileName": "evil.mp4",
                "fileSize": 100,
                "mimeType": "video/mp4",
                "mediaType": "video"
            })),
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );

    let b_put = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PUT")
                .uri(format!(
                    "/api/projects/{project_a_id}/media/{media_a_id}/upload"
                ))
                .header(header::AUTHORIZATION, format!("Bearer {token_b}"))
                .body(Body::from(vec![1u8, 2, 3]))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(b_put.status(), StatusCode::NOT_FOUND);

    assert_eq!(
        send_json(
            &app,
            "POST",
            &format!("/api/projects/{project_a_id}/media/{media_a_id}/complete"),
            Some(&token_b),
            None,
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    // Cross-project media ID injection on User B's own project must also return 404
    assert_eq!(
        send_json(
            &app,
            "POST",
            &format!("/api/projects/{project_b_id}/media/{media_a_id}/complete"),
            Some(&token_b),
            None,
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send_json(
            &app,
            "GET",
            &format!("/api/media/{media_a_id}/file"),
            Some(&token_b),
            None
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );

    let b_beat = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/projects/{project_a_id}/analyze-beat"))
                .header(header::AUTHORIZATION, format!("Bearer {token_b}"))
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(multipart_body(
                    boundary,
                    "file",
                    "a.wav",
                    "audio/wav",
                    &[0u8; 32],
                )))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(b_beat.status(), StatusCode::NOT_FOUND);

    assert_eq!(
        send_json(
            &app,
            "POST",
            &format!("/api/projects/{project_a_id}/render"),
            Some(&token_b),
            Some(json!({ "width": 360, "height": 640, "fps": 30 })),
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send_json(
            &app,
            "GET",
            &format!("/api/projects/{project_a_id}/render-jobs"),
            Some(&token_b),
            None,
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send_json(
            &app,
            "GET",
            &format!("/api/render-jobs/{job_a_id}"),
            Some(&token_b),
            None
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send_json(
            &app,
            "GET",
            &format!("/api/render-jobs/{job_a_id}/download"),
            Some(&token_b),
            None,
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );

    // User B list excludes User A's project
    let (list_st, list_b) = send_json(&app, "GET", "/api/projects", Some(&token_b), None).await;
    assert_eq!(list_st, StatusCode::OK);
    let b_items = list_b["data"]["items"].as_array().unwrap();
    assert!(b_items
        .iter()
        .all(|p| p["id"].as_str() != Some(&project_a_id)));

    // User A's project remains intact
    let (get_a_st, get_a) = send_json(
        &app,
        "GET",
        &format!("/api/projects/{project_a_id}"),
        Some(&token_a),
        None,
    )
    .await;
    assert_eq!(get_a_st, StatusCode::OK);
    assert_eq!(get_a["data"]["title"], "User A Secret Project");
}

#[tokio::test]
async fn security_config_path_traversal_and_refresh_rotation() {
    let tmp = TempDir::new().expect("tempdir");

    // Production / DB / non-loopback JWT secret enforcement
    let mut cfg = AppConfig::for_test(tmp.path().to_path_buf());
    cfg.app_env = "production".to_string();
    cfg.jwt_secret_is_default = true;
    assert!(cfg.validate_security().is_err());

    cfg.jwt_secret_is_default = false;
    cfg.jwt_secret = "too-short".to_string();
    assert!(cfg.validate_security().is_err());

    cfg.jwt_secret = "REPLACE_WITH_RANDOM_64_CHAR_JWT_SECRET".to_string();
    assert!(cfg.validate_security().is_err());

    cfg.jwt_secret = "a-valid-production-jwt-secret-with-at-least-32-bytes".to_string();
    assert!(cfg.validate_security().is_ok());

    // DATABASE_URL set triggers production check even if app_env is development
    let mut db_cfg = AppConfig::for_test(tmp.path().to_path_buf());
    db_cfg.app_env = "development".to_string();
    db_cfg.database_url = Some("postgres://u:p@localhost:5432/db".to_string());
    db_cfg.jwt_secret_is_default = true;
    assert!(db_cfg.validate_security().is_err());

    // Non-loopback HOST triggers production check
    let mut host_cfg = AppConfig::for_test(tmp.path().to_path_buf());
    host_cfg.app_env = "development".to_string();
    host_cfg.host = "0.0.0.0".to_string();
    host_cfg.jwt_secret_is_default = true;
    assert!(host_cfg.validate_security().is_err());

    // Local loopback dev allows fallback secret
    let mut dev_cfg = AppConfig::for_test(tmp.path().to_path_buf());
    dev_cfg.app_env = "development".to_string();
    dev_cfg.host = "127.0.0.1".to_string();
    dev_cfg.database_url = None;
    dev_cfg.jwt_secret_is_default = true;
    assert!(dev_cfg.validate_security().is_ok());

    // Storage path traversal prevention
    let storage = autojj_rust_api::storage::StorageService::new(tmp.path().to_path_buf(), None)
        .await
        .expect("storage init");
    for bad in [
        "",
        "../escape",
        "/etc/passwd",
        "a/../../b",
        r"C:\windows",
        "bad\0key",
    ] {
        assert!(
            storage.local_media_path(bad).is_err(),
            "expected storage traversal rejection for {bad:?}"
        );
    }

    // Refresh token rotation and token-type enforcement
    let (app, _tmp2) = make_app().await;
    let (reg_st, reg) = send_json(
        &app,
        "POST",
        "/api/auth/register",
        None,
        Some(json!({ "name": "Rotate User", "email": "rotate@example.com", "password": "password123" })),
    )
    .await;
    assert_eq!(reg_st, StatusCode::CREATED);
    let access_1 = reg["data"]["tokens"]["accessToken"]
        .as_str()
        .unwrap()
        .to_string();
    let refresh_1 = reg["data"]["tokens"]["refreshToken"]
        .as_str()
        .unwrap()
        .to_string();

    // Access token rejected as refreshToken
    let (bad_ref_st, _) = send_json(
        &app,
        "POST",
        "/api/auth/refresh",
        None,
        Some(json!({ "refreshToken": access_1 })),
    )
    .await;
    assert_eq!(bad_ref_st, StatusCode::UNAUTHORIZED);

    // Valid refresh rotates both tokens uniquely even within the same second
    let (ref_st, ref_body) = send_json(
        &app,
        "POST",
        "/api/auth/refresh",
        None,
        Some(json!({ "refreshToken": refresh_1 })),
    )
    .await;
    assert_eq!(ref_st, StatusCode::OK);
    let access_2 = ref_body["data"]["accessToken"]
        .as_str()
        .unwrap()
        .to_string();
    let refresh_2 = ref_body["data"]["refreshToken"]
        .as_str()
        .unwrap()
        .to_string();
    assert_ne!(access_1, access_2);
    assert_ne!(refresh_1, refresh_2);

    // Rotated access token works on /api/auth/me
    let (me_st, _) = send_json(&app, "GET", "/api/auth/me", Some(&access_2), None).await;
    assert_eq!(me_st, StatusCode::OK);

    // Rotated refresh token works on /api/auth/refresh
    let (ref2_st, _) = send_json(
        &app,
        "POST",
        "/api/auth/refresh",
        None,
        Some(json!({ "refreshToken": refresh_2 })),
    )
    .await;
    assert_eq!(ref2_st, StatusCode::OK);
}

#[tokio::test]
async fn root_endpoint_and_octet_stream_media_upload() {
    let (app, tmp) = make_app().await;

    // Root endpoint returns 200 JSON (not 404)
    let (root_st, root_body) = send_json(&app, "GET", "/", None, None).await;
    assert_eq!(root_st, StatusCode::OK, "root: {root_body}");
    assert_eq!(root_body["success"], true);
    assert_eq!(root_body["data"]["service"], "autojj-rust-api");

    // Generate real clip & audio
    let clip_path = tmp.path().join("mime_clip.mp4");
    let audio_path = tmp.path().join("mime_audio.wav");
    assert!(Command::new("ffmpeg")
        .args([
            "-y",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=0.6:size=320x240:rate=30",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
        ])
        .arg(&clip_path)
        .status()
        .await
        .unwrap()
        .success());
    assert!(Command::new("ffmpeg")
        .args([
            "-y",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=0.6",
            "-ar",
            "22050",
            "-ac",
            "1",
        ])
        .arg(&audio_path)
        .status()
        .await
        .unwrap()
        .success());

    let (_, reg_a) = send_json(
        &app,
        "POST",
        "/api/auth/register",
        None,
        Some(json!({ "name": "Mime A", "email": "mime-a@example.com", "password": "password123" })),
    )
    .await;
    let token_a = reg_a["data"]["tokens"]["accessToken"]
        .as_str()
        .unwrap()
        .to_string();
    let (_, reg_b) = send_json(
        &app,
        "POST",
        "/api/auth/register",
        None,
        Some(json!({ "name": "Mime B", "email": "mime-b@example.com", "password": "password123" })),
    )
    .await;
    let token_b = reg_b["data"]["tokens"]["accessToken"]
        .as_str()
        .unwrap()
        .to_string();

    let (_, proj) = send_json(
        &app,
        "POST",
        "/api/projects",
        Some(&token_a),
        Some(json!({ "title": "MIME Fallback Test" })),
    )
    .await;
    let project_id = proj["data"]["id"].as_str().unwrap().to_string();

    // Upload video with generic application/octet-stream MIME type
    let clip_bytes = tokio::fs::read(&clip_path).await.unwrap();
    let vb = "----MimeBoundaryVid";
    let vresp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/projects/{project_id}/media/upload"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={vb}"),
                )
                .body(Body::from(multipart_body(
                    vb,
                    "file",
                    "mime_clip.mp4",
                    "application/octet-stream",
                    &clip_bytes,
                )))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(vresp.status(), StatusCode::CREATED);
    let vjson: Value =
        serde_json::from_slice(&vresp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(vjson["data"]["type"], "video");
    assert_eq!(vjson["data"]["mimeType"], "video/mp4");
    assert_eq!(vjson["data"]["fileSize"], clip_bytes.len() as i64);
    assert!(vjson["data"]["durationSeconds"].as_f64().unwrap_or(0.0) > 0.0);
    let vid_id = vjson["data"]["id"].as_str().unwrap().to_string();

    // Upload audio with generic application/octet-stream MIME type
    let audio_bytes = tokio::fs::read(&audio_path).await.unwrap();
    let ab = "----MimeBoundaryAud";
    let aresp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/projects/{project_id}/media/upload"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={ab}"),
                )
                .body(Body::from(multipart_body(
                    ab,
                    "file",
                    "mime_audio.wav",
                    "application/octet-stream",
                    &audio_bytes,
                )))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(aresp.status(), StatusCode::CREATED);
    let ajson: Value =
        serde_json::from_slice(&aresp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(ajson["data"]["type"], "audio");
    assert_eq!(ajson["data"]["mimeType"], "audio/wav");
    assert_eq!(ajson["data"]["fileSize"], audio_bytes.len() as i64);
    assert!(ajson["data"]["durationSeconds"].as_f64().unwrap_or(0.0) > 0.0);

    // List media returns both persisted items
    let (list_st, list_body) = send_json(
        &app,
        "GET",
        &format!("/api/projects/{project_id}/media"),
        Some(&token_a),
        None,
    )
    .await;
    assert_eq!(list_st, StatusCode::OK);
    assert_eq!(list_body["data"].as_array().unwrap().len(), 2);

    // Owner retrieval returns 200 with inferred Content-Type
    let dl_a = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(format!("/api/media/{vid_id}/file"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(dl_a.status(), StatusCode::OK);
    assert_eq!(
        dl_a.headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok()),
        Some("video/mp4")
    );

    // Unauth 401, other user 404
    let (unauth_st, _) = send_json(
        &app,
        "GET",
        &format!("/api/media/{vid_id}/file"),
        None,
        None,
    )
    .await;
    assert_eq!(unauth_st, StatusCode::UNAUTHORIZED);
    let (other_st, _) = send_json(
        &app,
        "GET",
        &format!("/api/media/{vid_id}/file"),
        Some(&token_b),
        None,
    )
    .await;
    assert_eq!(other_st, StatusCode::NOT_FOUND);
}
