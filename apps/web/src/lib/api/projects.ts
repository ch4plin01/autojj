import axios from "axios";
import { del, get, patch, post } from "@/lib/api-client";
import type {
  BeatAnalysis,
  MediaFile,
  PaginatedResponse,
  Project,
  RenderConfig,
  RenderJob,
  Template,
} from "@/types";

const apiBaseUrl = () => process.env.NEXT_PUBLIC_API_URL ?? "";

function authHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const token = localStorage.getItem("autojj_access_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export const projectsApi = {
  health: () => get<Record<string, unknown>>("/api/health"),

  list: (page = 1, pageSize = 20) =>
    get<PaginatedResponse<Project>>("/api/projects", { page, pageSize }),

  get: (id: string) => get<Project>(`/api/projects/${id}`),

  create: (title: string) => post<Project>("/api/projects", { title }),

  update: (id: string, body: { title?: string; status?: string; templateId?: string | null }) =>
    patch<Project>(`/api/projects/${id}`, body),

  remove: (id: string) => del<{ deleted: boolean }>(`/api/projects/${id}`),

  listTemplates: async (): Promise<Template[]> => {
    const res = await fetch(`${apiBaseUrl()}/api/templates`, {
      headers: authHeaders(),
    });
    if (!res.ok) return [];
    const payload = await res.json();
    if (Array.isArray(payload)) return payload as Template[];
    if (Array.isArray(payload?.data)) return payload.data as Template[];
    return [];
  },

  uploadMedia: async (projectId: string, file: File, mediaType?: "video" | "audio" | "image") => {
    const form = new FormData();
    form.append("file", file, file.name);
    if (mediaType) form.append("mediaType", mediaType);

    const { data } = await axios.post<{ success: boolean; data: MediaFile }>(
      `${apiBaseUrl()}/api/projects/${projectId}/media/upload`,
      form,
      {
        headers: authHeaders(),
        timeout: 120_000,
      },
    );
    return data.data;
  },

  analyzeBeat: async (projectId: string, file: File): Promise<BeatAnalysis> => {
    const form = new FormData();
    form.append("file", file, file.name);

    const { data } = await axios.post<{ success: boolean; data: BeatAnalysis }>(
      `${apiBaseUrl()}/api/projects/${projectId}/analyze-beat`,
      form,
      {
        headers: authHeaders(),
        timeout: 120_000,
      },
    );
    return data.data;
  },

  enqueueRender: (
    id: string,
    config: Partial<RenderConfig> = {},
  ): Promise<RenderJob> =>
    post<RenderJob>(`/api/projects/${id}/render`, {
      width: 1080,
      height: 1920,
      fps: 30,
      format: "mp4",
      quality: "standard",
      platform: "tiktok",
      ...config,
    }),

  getRenderJob: (jobId: string): Promise<RenderJob> =>
    get<RenderJob>(`/api/render-jobs/${jobId}`),

  getDownloadUrl: (outputUrl: string): string => {
    if (/^https?:\/\//i.test(outputUrl)) return outputUrl;
    return `${apiBaseUrl()}${outputUrl}`;
  },
};
