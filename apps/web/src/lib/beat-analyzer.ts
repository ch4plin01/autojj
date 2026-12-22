/**
 * beat-analyzer.ts
 * Client-side beat detection using the Web Audio API (OfflineAudioContext).
 * No backend required — runs entirely in the browser.
 */

export interface LocalBeatAnalysis {
  bpm: number;
  beats: number[]; // timestamps in seconds
  genre: string;
  energy: number; // 0–1
  durationSeconds: number;
  chorus: number[];
  bassDrops: number[];
}

/** Detect beats in an audio File using energy-peak analysis. */
export async function analyzeBeat(
  file: File,
  options?: { trimStart?: number; trimEnd?: number },
): Promise<LocalBeatAnalysis> {
  const arrayBuffer = await file.arrayBuffer();

  // OfflineAudioContext decodes audio without playing it
  const tmpCtx = new AudioContext();
  const audioBuffer = await tmpCtx.decodeAudioData(arrayBuffer);
  await tmpCtx.close();

  const sampleRate = audioBuffer.sampleRate;
  const fullDuration = audioBuffer.duration;
  const trimStart = Math.max(0, options?.trimStart ?? 0);
  const trimEnd = Math.min(fullDuration, options?.trimEnd ?? fullDuration);

  // Slice to trim range
  const startSample = Math.floor(trimStart * sampleRate);
  const endSample = Math.floor(trimEnd * sampleRate);
  const rawData = audioBuffer.getChannelData(0);
  const data = rawData.slice(startSample, endSample);

  const duration = trimEnd - trimStart;

  // ── Energy analysis in 20 ms frames ──────────────────────────────────────
  const frameSize = Math.floor(sampleRate * 0.02);
  const hopSize = Math.floor(frameSize / 2);
  const energies: number[] = [];

  for (let i = 0; i + frameSize < data.length; i += hopSize) {
    let energy = 0;
    for (let j = i; j < i + frameSize; j++) {
      energy += (data[j] ?? 0) ** 2;
    }
    energies.push(energy / frameSize);
  }

  // ── Beat detection — local energy threshold ───────────────────────────────
  const windowHalf = 43; // ~0.86 s look-around
  const beats: number[] = [];
  const minGapFrames = Math.floor(0.25 * sampleRate / hopSize); // 250 ms min gap
  let lastBeatFrame = -minGapFrames;

  for (let i = windowHalf; i < energies.length - windowHalf; i++) {
    const localAvg =
      energies.slice(Math.max(0, i - windowHalf), i + windowHalf).reduce((a, b) => a + b, 0) /
      (windowHalf * 2);
    const threshold = localAvg * 1.5;

    const cur = energies[i] ?? 0;
    const prev = energies[i - 1] ?? 0;
    const next = energies[i + 1] ?? 0;

    if (cur > prev && cur > next && cur > threshold && i - lastBeatFrame > minGapFrames) {
      beats.push((i * hopSize) / sampleRate);
      lastBeatFrame = i;
    }
  }

  // ── BPM from median beat interval ────────────────────────────────────────
  let bpm = 120;
  if (beats.length > 2) {
    const intervals = beats.slice(1).map((b, i) => b - (beats[i] ?? b));
    intervals.sort((a, b) => a - b);
    const median = intervals[Math.floor(intervals.length / 2)] ?? 0.5;
    bpm = Math.round(60 / median);
    // Clamp and normalise to expected range
    while (bpm > 180) bpm = Math.round(bpm / 2);
    while (bpm < 60) bpm = Math.round(bpm * 2);
  }

  // ── Energy scalar ─────────────────────────────────────────────────────────
  const avgEnergy = energies.reduce((a, b) => a + b, 0) / energies.length;
  const maxEnergy = Math.max(...energies);
  const energy = maxEnergy > 0 ? Math.min(1, (avgEnergy / maxEnergy) * 8) : 0.5;

  // ── Genre heuristic from BPM + energy ────────────────────────────────────
  let genre = "pop";
  if (bpm > 155) genre = "phonk";
  else if (bpm > 135) genre = "edm";
  else if (bpm > 115) genre = "hip-hop";
  else if (bpm > 95) genre = "pop";
  else if (energy < 0.3) genre = "cinematic";
  else genre = "trap";

  // ── Estimate chorus (high-energy regions after first third) ──────────────
  const startIdx = Math.floor(energies.length / 3);
  const highThreshold = avgEnergy * 2.5;
  const chorus: number[] = [];
  let inChorus = false;
  for (let i = startIdx; i < energies.length; i++) {
    const t = (i * hopSize) / sampleRate;
    if (!inChorus && (energies[i] ?? 0) > highThreshold) {
      chorus.push(t);
      inChorus = true;
    } else if (inChorus && (energies[i] ?? 0) < highThreshold) {
      inChorus = false;
    }
  }

  // ── Bass-drop detection (sudden energy spike > 3× local avg) ─────────────
  const bassDrops: number[] = [];
  for (let i = 10; i < energies.length - 5; i++) {
    const localPre = energies.slice(i - 10, i).reduce((a, b) => a + b, 0) / 10;
    const localPost = energies.slice(i, i + 5).reduce((a, b) => a + b, 0) / 5;
    if (localPost > localPre * 4 && (energies[i] ?? 0) > highThreshold) {
      const t = (i * hopSize) / sampleRate;
      if (!bassDrops.some((b) => Math.abs(b - t) < 2)) {
        bassDrops.push(t);
      }
    }
  }

  return {
    bpm,
    beats,
    genre,
    energy,
    durationSeconds: duration,
    chorus,
    bassDrops,
  };
}
