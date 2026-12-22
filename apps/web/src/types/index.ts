// ─── Shared Type Definitions ──────────────────────────────────────────────────

// ── Auth ─────────────────────────────────────────────────────────────────────
export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  plan: "free" | "pro" | "enterprise";
  createdAt: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

// ── Project ───────────────────────────────────────────────────────────────────
export type ProjectStatus =
  | "draft"
  | "processing"
  | "ready"
  | "rendering"
  | "completed"
  | "failed";

export interface Project {
  id: string;
  userId: string;
  title: string;
  status: ProjectStatus;
  thumbnailUrl: string | null;
  durationSeconds: number;
  templateId: string | null;
  beatAnalysis: BeatAnalysis | null;
  createdAt: string;
  updatedAt: string;
}

// ── Media ─────────────────────────────────────────────────────────────────────
export type MediaType = "video" | "audio" | "image";

export interface MediaFile {
  id: string;
  projectId: string;
  type: MediaType;
  fileName: string;
  fileSize: number;
  mimeType: string;
  storageKey: string;
  publicUrl: string;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  thumbnailUrl: string | null;
  sceneScore: number | null; // 0-100 quality score from AI
  uploadedAt: string;
}

// ── Beat Analysis ─────────────────────────────────────────────────────────────
export interface BeatAnalysis {
  bpm: number;
  beats: number[]; // timestamps in seconds
  chorus: number[]; // chorus start times
  bassDrops: number[]; // bass drop timestamps
  intensity: IntensityPoint[];
  genre: string;
  durationSeconds: number;
}

export interface IntensityPoint {
  time: number;
  value: number; // 0-1
}

// ── Timeline / Editor ─────────────────────────────────────────────────────────
export interface TimelineClip {
  id: string;
  mediaFileId: string;
  mediaFile: MediaFile;
  trackIndex: number;
  startTime: number; // position on timeline (seconds)
  endTime: number;
  clipInPoint: number; // trim in the source media
  clipOutPoint: number;
  speed: number; // 1 = normal, 2 = 2x, 0.5 = slow
  transitionIn: TransitionConfig | null;
  transitionOut: TransitionConfig | null;
  effects: EffectConfig[];
  cameraMotion: CameraMotionConfig | null;
  volume?: number;
}

export type TransitionType =
  | "none"
  | "flash"
  | "blur"
  | "zoom"
  | "shake"
  | "rgb_split"
  | "directional"
  | "anime_impact"
  | "motion_blur";

export interface TransitionConfig {
  type: TransitionType;
  durationSeconds: number;
  direction?: "left" | "right" | "up" | "down";
  intensity?: number; // 0-1
}

export type EffectType =
  | "vignette"
  | "color_grade"
  | "chromatic_aberration"
  | "film_grain"
  | "glow"
  | "contrast_boost"
  | "desaturate"
  | "neon";

export interface EffectConfig {
  type: EffectType;
  params: Record<string, number | string>;
}

export interface CameraMotionConfig {
  type: "zoom_in" | "zoom_out" | "pan_left" | "pan_right" | "handheld" | "punch_zoom";
  intensity: number; // 0-1
}

// ── Template ──────────────────────────────────────────────────────────────────
export type TemplateStyle =
  | "sigma"
  | "phonk"
  | "anime"
  | "cinematic"
  | "sad_edit"
  | "velocity"
  | "gaming"
  | "tiktok_hype"
  | "neon_flash"
  | "dark_edit";

export interface Template {
  id: string;
  name: string;
  style: TemplateStyle;
  description: string;
  previewUrl: string;
  tags: string[];
  config: TemplateConfig;
}

export interface TemplateConfig {
  defaultTransition: TransitionType;
  transitionDuration: number;
  clipDurationMode: "beat" | "half_beat" | "double_beat" | "custom";
  defaultEffects: EffectConfig[];
  colorGrade: ColorGradeConfig;
  velocityPattern?: VelocityPattern;
  cameraMotion?: CameraMotionConfig;
}

export interface ColorGradeConfig {
  contrast: number;
  saturation: number;
  brightness: number;
  shadows: number;
  highlights: number;
  temperature: number;
  tint: number;
}

export interface VelocityPattern {
  type: "bass_drop_slowmo" | "speed_ramp" | "impact_acceleration";
  zones: VelocityZone[];
}

export interface VelocityZone {
  triggerEvent: "beat" | "bass_drop" | "chorus";
  speedBefore: number;
  speedAfter: number;
  rampDuration: number;
}

// ── Render Job ────────────────────────────────────────────────────────────────
export type RenderStatus =
  | "queued"
  | "beat_analysis"
  | "scene_selection"
  | "compositing"
  | "encoding"
  | "uploading"
  | "completed"
  | "failed";

export interface RenderJob {
  id: string;
  projectId: string;
  status: RenderStatus;
  progress: number; // 0-100
  outputUrl: string | null;
  errorMessage: string | null;
  renderConfig: RenderConfig;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface RenderConfig {
  width: number;
  height: number;
  fps: number;
  format: "mp4" | "webm";
  quality: "draft" | "standard" | "high";
  platform: "tiktok" | "reels" | "shorts" | "custom";
}

// ── API ───────────────────────────────────────────────────────────────────────
export interface ApiResponse<T> {
  data: T;
  message: string;
  success: boolean;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ApiError {
  message: string;
  code: string;
  details?: Record<string, string[]>;
}

// ── Upload ────────────────────────────────────────────────────────────────────
export interface UploadUrlResponse {
  uploadUrl: string;
  storageKey: string;
  mediaFileId: string;
}

export type UploadStatus = "idle" | "getting-url" | "uploading" | "processing" | "done" | "error";

export interface UploadProgress {
  mediaFileId: string;
  fileName: string;
  progress: number; // 0-100
  status: UploadStatus;
  error?: string;
}
