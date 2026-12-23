import { apiClient, del, get, patch, post } from "@/lib/api-client";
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
    try {
      const { data } = await apiClient.get<{ data?: Template[] } | Template[]>("/api/templates");
      if (Array.isArray(data)) return data;
      if (Array.isArray(data?.data)) return data.data;
      return [];
    } catch {
      return [];
    }
  },

  listMedia: (projectId: string) =>
    get<MediaFile[]>(`/api/projects/${projectId}/media`),

  fetchMediaBlobUrl: async (mediaId: string): Promise<string> => {
    const response = await apiClient.get<Blob>(`/api/media/${mediaId}/file`, {
      responseType: "blob",
      timeout: 120_000,
    });
    return URL.createObjectURL(response.data);
  },

  uploadMedia: async (
    projectId: string,
    file: File,
    mediaType?: "video" | "audio" | "image",
    onUploadProgress?: (percent: number) => void,
  ) => {
    const form = new FormData();
    form.append("file", file, file.name);
    if (mediaType) form.append("mediaType", mediaType);

    const { data } = await apiClient.post<{ success: boolean; data: MediaFile }>(
      `/api/projects/${projectId}/media/upload`,
      form,
      {
        timeout: 300_000,
        onUploadProgress: onUploadProgress
          ? (event) => {
              if (event.total && event.total > 0) {
                onUploadProgress(Math.round((event.loaded / event.total) * 100));
              }
            }
          : undefined,
      },
    );
    return data.data;
  },

  analyzeBeat: async (projectId: string, file: File): Promise<BeatAnalysis> => {
    const form = new FormData();
    form.append("file", file, file.name);

    const { data } = await apiClient.post<{ success: boolean; data: BeatAnalysis }>(
      `/api/projects/${projectId}/analyze-beat`,
      form,
      { timeout: 120_000 },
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
