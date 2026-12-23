import type { MediaFile, UploadProgress, MediaType } from "@/types";
import { apiClient } from "./api-client";

export interface UploadOptions {
  projectId: string;
  mediaType: MediaType;
  onProgress?: (progress: UploadProgress) => void;
}

/**
 * Upload a media file directly to the Rust API multipart upload endpoint.
 * apiClient attaches the Authorization header, lets the browser generate the
 * multipart/form-data boundary, and handles token refresh transparently.
 */
export async function uploadMediaFile(
  file: File,
  options: UploadOptions,
): Promise<string> {
  const { projectId, mediaType, onProgress } = options;

  onProgress?.({
    mediaFileId: "",
    fileName: file.name,
    progress: 5,
    status: "uploading",
  });

  const form = new FormData();
  form.append("file", file, file.name);
  form.append("mediaType", mediaType);

  const { data } = await apiClient.post<{ success: boolean; data: MediaFile }>(
    `/api/projects/${projectId}/media/upload`,
    form,
    {
      timeout: 300_000,
      onUploadProgress: (event) => {
        if (event.total && event.total > 0) {
          const pct = Math.min(95, Math.max(5, Math.round((event.loaded / event.total) * 95)));
          onProgress?.({
            mediaFileId: "",
            fileName: file.name,
            progress: pct,
            status: "uploading",
          });
        }
      },
    },
  );

  const mediaFileId = data.data.id;

  onProgress?.({
    mediaFileId,
    fileName: file.name,
    progress: 100,
    status: "done",
  });

  return mediaFileId;
}
