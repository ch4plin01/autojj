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
    let json = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!({ "raw": String::from_utf8_lossy(&bytes) }));
    (status, json)
}

fn multipart_body(boundary: &str, field_name: &str, filename: &str, content_type: &str, data: &[u8]) -> Vec<u8> {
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
    let token = reg["data"]["tokens"]["accessToken"].as_str().unwrap().to_string();
    let refresh = reg["data"]["tokens"]["refreshToken"].as_str().unwrap().to_string();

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
    let (del_status, _) =
        send_json(&app, "DELETE", &format!("/api/projects/{project_id}"), Some(&token), None).await;
    assert_eq!(del_status, StatusCode::OK);

    let (nf_status, _) =
        send_json(&app, "GET", &format!("/api/projects/{project_id}"), Some(&token), None).await;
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
    assert!(analysis.beats.len() >= 10, "expected >=10 beats, got {}", analysis.beats.len());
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
            "-y", "-v", "error",
            "-f", "lavfi", "-i", "testsrc=duration=1.2:size=320x240:rate=30",
            "-c:v", "libx264", "-pix_fmt", "yuv420p",
        ])
        .arg(&clip_path)
        .status()
        .await
        .expect("ffmpeg test clip");
    assert!(c_status.success());

    let a_status = Command::new("ffmpeg")
        .args([
            "-y", "-v", "error",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=1.2",
            "-ar", "22050", "-ac", "1",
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
    let token = reg["data"]["tokens"]["accessToken"].as_str().unwrap().to_string();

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
        .header(header::CONTENT_TYPE, format!("multipart/form-data; boundary={boundary}"))
        .body(Body::from(body))
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);

    // Upload audio
    let audio_bytes = tokio::fs::read(&audio_path).await.unwrap();
    let ab = "----AutoJJBoundaryAudio";
    let abody = multipart_body(ab, "file", "test_audio.wav", "audio/wav", &audio_bytes);
    let areq = Request::builder()
        .method("POST")
        .uri(format!("/api/projects/{project_id}/media/upload"))
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .header(header::CONTENT_TYPE, format!("multipart/form-data; boundary={ab}"))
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
        .header(header::CONTENT_TYPE, format!("multipart/form-data; boundary={bb}"))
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

    // Poll until completed
    let mut final_status = String::new();
    for _ in 0..60 {
        tokio::time::sleep(Duration::from_millis(250)).await;
        let (_, jb) = send_json(&app, "GET", &format!("/api/render-jobs/{job_id}"), None, None).await;
        final_status = jb["data"]["status"].as_str().unwrap_or("").to_string();
        if final_status == "completed" || final_status == "failed" {
            assert_eq!(final_status, "completed", "job failed: {jb}");
            break;
        }
    }
    assert_eq!(final_status, "completed", "render job did not finish in time");

    // Download output MP4
    let dreq = Request::builder()
        .method("GET")
        .uri(format!("/api/render-jobs/{job_id}/download"))
        .body(Body::empty())
        .unwrap();
    let dresp = app.clone().oneshot(dreq).await.unwrap();
    assert_eq!(dresp.status(), StatusCode::OK);
    assert_eq!(
        dresp.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()),
        Some("video/mp4")
    );
    let mp4_bytes = dresp.into_body().collect().await.unwrap().to_bytes();
    assert!(mp4_bytes.len() > 1000, "downloaded mp4 too small: {}", mp4_bytes.len());

    let out_file = tmp.path().join("downloaded.mp4");
    tokio::fs::write(&out_file, &mp4_bytes).await.unwrap();
    let probe = Command::new("ffprobe")
        .args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height", "-of", "json"])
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
