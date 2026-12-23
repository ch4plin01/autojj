use crate::error::{AppError, AppResult};
use crate::models::{BeatAnalysis, IntensityPoint};
use rustfft::{num_complex::Complex, FftPlanner};
use std::f32::consts::PI;
use std::path::Path;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use tokio::process::Command;

const FRAME_SIZE: usize = 2048;
const HOP_SIZE: usize = 512;
const TARGET_SR: u32 = 22_050;

pub async fn analyze_audio_file(path: &Path, ffmpeg_bin: &str) -> AppResult<BeatAnalysis> {
    let path_owned = path.to_path_buf();
    let decoded = tokio::task::spawn_blocking(move || decode_with_symphonia(&path_owned))
        .await
        .map_err(|e| AppError::Internal(format!("audio decode join error: {e}")))?;

    let (samples, sr) = match decoded {
        Ok(pair) if !pair.0.is_empty() => pair,
        Ok(_) | Err(_) => decode_with_ffmpeg(path, ffmpeg_bin).await?,
    };

    if samples.is_empty() {
        return Err(AppError::BadRequest(
            "Audio file contains no decodable samples".to_string(),
        ));
    }

    tokio::task::spawn_blocking(move || analyze_pcm(&samples, sr))
        .await
        .map_err(|e| AppError::Internal(format!("beat analysis join error: {e}")))?
}

fn decode_with_symphonia(path: &Path) -> AppResult<(Vec<f32>, u32)> {
    let file = std::fs::File::open(path)
        .map_err(|e| AppError::BadRequest(format!("Cannot open audio file: {e}")))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|e| AppError::BadRequest(format!("Unsupported audio format: {e}")))?;

    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or_else(|| AppError::BadRequest("No audio track found".to_string()))?;

    let track_id = track.id;
    let sample_rate = track.codec_params.sample_rate.unwrap_or(TARGET_SR);

    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|e| AppError::BadRequest(format!("Cannot initialize audio decoder: {e}")))?;

    let mut mono = Vec::<f32>::new();
    let mut sample_buf: Option<SampleBuffer<f32>> = None;

    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(symphonia::core::errors::Error::IoError(err))
                if err.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(_) => break,
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(d) => d,
            Err(_) => continue,
        };
        let spec = *decoded.spec();
        let channels = spec.channels.count().max(1);
        let frames = decoded.frames();
        if frames == 0 {
            continue;
        }
        let buf =
            sample_buf.get_or_insert_with(|| SampleBuffer::new(decoded.capacity() as u64, spec));
        buf.copy_interleaved_ref(decoded);
        let interleaved = buf.samples();
        for chunk in interleaved.chunks(channels) {
            let sum: f32 = chunk.iter().copied().sum();
            mono.push(sum / channels as f32);
        }
    }

    Ok((mono, sample_rate))
}

async fn decode_with_ffmpeg(path: &Path, ffmpeg_bin: &str) -> AppResult<(Vec<f32>, u32)> {
    let output = Command::new(ffmpeg_bin)
        .args(["-v", "error", "-i"])
        .arg(path)
        .args([
            "-vn",
            "-ac",
            "1",
            "-ar",
            &TARGET_SR.to_string(),
            "-f",
            "f32le",
            "pipe:1",
        ])
        .output()
        .await
        .map_err(|e| AppError::Internal(format!("ffmpeg decode failed to spawn: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(AppError::BadRequest(format!(
            "Could not decode audio: {stderr}"
        )));
    }

    let mut samples = Vec::with_capacity(output.stdout.len() / 4);
    for chunk in output.stdout.chunks_exact(4) {
        samples.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    Ok((samples, TARGET_SR))
}

/// Real Rust DSP beat detection using Hann-windowed STFT spectral flux + autocorrelation tempo estimation.
pub fn analyze_pcm(samples: &[f32], sample_rate: u32) -> AppResult<BeatAnalysis> {
    if samples.is_empty() || sample_rate == 0 {
        return Err(AppError::BadRequest("Empty audio buffer".to_string()));
    }

    let duration_seconds = samples.len() as f64 / sample_rate as f64;
    let hop_seconds = HOP_SIZE as f64 / sample_rate as f64;

    if samples.len() < FRAME_SIZE {
        return Ok(BeatAnalysis {
            bpm: 120.0,
            beats: vec![0.0],
            chorus: vec![],
            bass_drops: vec![],
            intensity: vec![IntensityPoint {
                time: 0.0,
                value: 0.0,
            }],
            genre: "unknown".to_string(),
            duration_seconds,
        });
    }

    let hann: Vec<f32> = (0..FRAME_SIZE)
        .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f32 / (FRAME_SIZE - 1) as f32).cos()))
        .collect();

    let mut planner = FftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(FRAME_SIZE);
    let mut fft_buf = vec![Complex::new(0.0f32, 0.0f32); FRAME_SIZE];

    let num_bins = FRAME_SIZE / 2;
    let bin_hz = sample_rate as f32 / FRAME_SIZE as f32;
    let bass_bin_end = ((150.0 / bin_hz).ceil() as usize).clamp(2, num_bins);

    let mut prev_mag = vec![0.0f32; num_bins];
    let mut onset_env = Vec::<f32>::new();
    let mut bass_env = Vec::<f32>::new();
    let mut rms_env = Vec::<f32>::new();

    let mut pos = 0usize;
    while pos + FRAME_SIZE <= samples.len() {
        let frame = &samples[pos..pos + FRAME_SIZE];
        let mut sum_sq = 0.0f32;
        for i in 0..FRAME_SIZE {
            let s = frame[i];
            sum_sq += s * s;
            fft_buf[i] = Complex::new(s * hann[i], 0.0);
        }
        rms_env.push((sum_sq / FRAME_SIZE as f32).sqrt());

        fft.process(&mut fft_buf);

        let mut flux = 0.0f32;
        let mut bass_energy = 0.0f32;
        for b in 0..num_bins {
            let mag = (fft_buf[b].re * fft_buf[b].re + fft_buf[b].im * fft_buf[b].im).sqrt();
            let diff = mag - prev_mag[b];
            if diff > 0.0 {
                flux += diff;
            }
            if b < bass_bin_end {
                bass_energy += mag;
            }
            prev_mag[b] = mag;
        }
        onset_env.push(flux);
        bass_env.push(bass_energy / bass_bin_end as f32);
        pos += HOP_SIZE;
    }

    // Remove DC / smooth onset slightly with local mean subtraction
    let norm_onset = normalize_01(&onset_env);
    let norm_bass = normalize_01(&bass_env);
    let norm_rms = normalize_01(&rms_env);

    // Estimate BPM via autocorrelation over 60–180 BPM range with a gentle
    // perceptual prior centered at 120 BPM to avoid octave halving (e.g., 60 vs 120).
    let min_lag = ((60.0 / 180.0) / hop_seconds).round().max(1.0) as usize;
    let max_lag = ((60.0 / 60.0) / hop_seconds)
        .round()
        .max(min_lag as f64 + 1.0) as usize;
    let max_lag = max_lag.min(norm_onset.len().saturating_sub(1));

    let mut best_lag = min_lag;
    let mut best_weighted = f64::NEG_INFINITY;
    let mut raw_corrs = vec![0.0f64; max_lag + 1];

    if max_lag > min_lag {
        let mean: f64 =
            norm_onset.iter().map(|&v| v as f64).sum::<f64>() / norm_onset.len().max(1) as f64;
        for lag in min_lag..=max_lag {
            let count = norm_onset.len() - lag;
            let mut acc = 0.0f64;
            for i in 0..count {
                acc += (norm_onset[i] as f64 - mean) * (norm_onset[i + lag] as f64 - mean);
            }
            let corr = acc / count as f64;
            raw_corrs[lag] = corr;
            let cand_bpm = 60.0 / (lag as f64 * hop_seconds);
            let log_ratio = (cand_bpm / 120.0).log2();
            let prior = (-0.5 * (log_ratio / 0.65).powi(2)).exp();
            let weighted = if corr > 0.0 { corr * prior } else { corr };
            if weighted > best_weighted {
                best_weighted = weighted;
                best_lag = lag;
            }
        }
        // Double-tempo check: if half-lag (2x BPM) is within [60, 180] and almost as strong, prefer it
        let half_lag = (best_lag as f64 / 2.0).round() as usize;
        if half_lag >= min_lag && half_lag <= max_lag && raw_corrs[best_lag] > 0.0 {
            let mut peak_half = half_lag;
            for offset in -1isize..=1isize {
                let idx = (half_lag as isize + offset) as usize;
                if idx >= min_lag && idx <= max_lag && raw_corrs[idx] > raw_corrs[peak_half] {
                    peak_half = idx;
                }
            }
            if raw_corrs[peak_half] >= 0.85 * raw_corrs[best_lag] {
                best_lag = peak_half;
            }
        }
    }

    let raw_bpm = if best_lag > 0 {
        60.0 / (best_lag as f64 * hop_seconds)
    } else {
        120.0
    };
    let bpm = (raw_bpm.clamp(60.0, 180.0) * 10.0).round() / 10.0;

    // Pick onset peaks spaced by at least 45% of beat period
    let beat_period_frames = ((60.0 / bpm) / hop_seconds).max(1.0);
    let min_spacing = (beat_period_frames * 0.45).round().max(1.0) as usize;
    let onset_mean: f32 = norm_onset.iter().sum::<f32>() / norm_onset.len().max(1) as f32;
    let threshold = (onset_mean * 1.35).max(0.18);

    let mut beats = Vec::<f64>::new();
    let mut last_idx: Option<usize> = None;
    for i in 1..norm_onset.len().saturating_sub(1) {
        let v = norm_onset[i];
        if v >= threshold && v >= norm_onset[i - 1] && v >= norm_onset[i + 1] {
            if last_idx.map(|l| i - l >= min_spacing).unwrap_or(true) {
                beats.push((i as f64 * hop_seconds * 1000.0).round() / 1000.0);
                last_idx = Some(i);
            }
        }
    }

    // Fallback regular grid if audio is very soft / sparse
    if beats.len() < 2 {
        let step = 60.0 / bpm;
        let mut t = 0.0;
        beats.clear();
        while t < duration_seconds {
            beats.push((t * 1000.0).round() / 1000.0);
            t += step;
        }
    }

    // Bass drops: sharp sub-bass spikes separated by >= 2.0s
    let mut bass_drops = Vec::<f64>::new();
    let bass_mean: f32 = norm_bass.iter().sum::<f32>() / norm_bass.len().max(1) as f32;
    let bass_thresh = (bass_mean * 1.8).clamp(0.45, 0.9);
    let mut last_drop_t = -10.0f64;
    for i in 1..norm_bass.len().saturating_sub(1) {
        let t = i as f64 * hop_seconds;
        let v = norm_bass[i];
        if v >= bass_thresh
            && v >= norm_bass[i - 1]
            && v >= norm_bass[i + 1]
            && t - last_drop_t >= 2.0
        {
            bass_drops.push((t * 1000.0).round() / 1000.0);
            last_drop_t = t;
        }
    }

    // Intensity curve downsampled to ~4 Hz
    let step = ((0.25 / hop_seconds).round() as usize).max(1);
    let intensity: Vec<IntensityPoint> = norm_rms
        .iter()
        .enumerate()
        .step_by(step)
        .map(|(i, &val)| IntensityPoint {
            time: ((i as f64 * hop_seconds) * 100.0).round() / 100.0,
            value: ((val as f64) * 1000.0).round() / 1000.0,
        })
        .collect();

    // High-energy chorus start timestamps
    let mut chorus = Vec::<f64>::new();
    let mut in_chorus = false;
    let rms_high = 0.72f32;
    for (i, &val) in norm_rms.iter().enumerate() {
        let t = i as f64 * hop_seconds;
        if val >= rms_high && !in_chorus {
            if chorus.last().map(|&prev| t - prev >= 4.0).unwrap_or(true) {
                chorus.push((t * 100.0).round() / 100.0);
            }
            in_chorus = true;
        } else if val < rms_high * 0.8 {
            in_chorus = false;
        }
    }

    let genre = classify_genre(bpm, bass_drops.len(), duration_seconds);

    Ok(BeatAnalysis {
        bpm,
        beats,
        chorus,
        bass_drops,
        intensity,
        genre: genre.to_string(),
        duration_seconds: (duration_seconds * 1000.0).round() / 1000.0,
    })
}

fn normalize_01(values: &[f32]) -> Vec<f32> {
    let max_val = values.iter().copied().fold(0.0f32, f32::max);
    if max_val <= 1e-9 {
        return vec![0.0; values.len()];
    }
    values
        .iter()
        .map(|&v| (v / max_val).clamp(0.0, 1.0))
        .collect()
}

fn classify_genre(bpm: f64, bass_drop_count: usize, duration: f64) -> &'static str {
    let drops_per_min = if duration > 1.0 {
        bass_drop_count as f64 / (duration / 60.0)
    } else {
        0.0
    };
    if bpm >= 135.0 && drops_per_min >= 2.0 {
        "phonk"
    } else if bpm >= 122.0 && bpm <= 135.0 {
        "edm"
    } else if bpm >= 85.0 && bpm < 110.0 {
        "hip-hop"
    } else if bpm < 85.0 {
        "cinematic"
    } else {
        "pop"
    }
}
