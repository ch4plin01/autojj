import type { UploadUrlResponse, UploadProgress, MediaType } from "@/types";
import { apiClient } from "./api-client";

const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB per chunk

export interface UploadOptions {
  projectId: string;
  mediaType: MediaType;
  onProgress?: (progress: UploadProgress) => void;
}

/**
 * Upload a media file to the backend using:
 * 1. GET a signed upload URL from the API
 * 2. PUT directly to storage (R2/MinIO) in chunks
 * 3. NOTIFY the API once complete so it triggers AI analysis
 */
export async function uploadMediaFile(
  file: File,
  options: UploadOptions,
): Promise<string> {
  const { projectId, mediaType, onProgress } = options;

  // Step 1 — Get a signed upload URL
  onProgress?.({
    mediaFileId: "",
    fileName: file.name,
    progress: 0,
    status: "getting-url",
  });

  const { data: urlResponse } = await apiClient.post<{ data: UploadUrlResponse }>(
    `/api/projects/${projectId}/media/upload-url`,
    {
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type,
      mediaType,
    },
  );

  const { uploadUrl, storageKey, mediaFileId } = urlResponse.data;

  // Step 2 — Upload directly to storage
  if (file.size <= CHUNK_SIZE) {
    // Single PUT for small files
    await uploadSinglePart(file, uploadUrl, (progress) => {
      onProgress?.({
        mediaFileId,
        fileName: file.name,
        progress,
        status: "uploading",
      });
    });
  } else {
    // Chunked multipart for large files
    await uploadMultipart(file, uploadUrl, mediaFileId, projectId, (progress) => {
      onProgress?.({
        mediaFileId,
        fileName: file.name,
        progress,
        status: "uploading",
      });
    });
  }

  // Step 3 — Notify API to trigger AI analysis
  onProgress?.({
    mediaFileId,
    fileName: file.name,
    progress: 95,
    status: "processing",
  });

  await apiClient.post(`/api/projects/${projectId}/media/${mediaFileId}/complete`, {
    storageKey,
  });

  onProgress?.({
    mediaFileId,
    fileName: file.name,
    progress: 100,
    status: "done",
  });

  return mediaFileId;
}

async function uploadSinglePart(
  file: File,
  uploadUrl: string,
  onProgress: (progress: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const isRelative = uploadUrl.startsWith("/");
    const targetUrl = isRelative
      ? `${process.env.NEXT_PUBLIC_API_URL ?? ""}${uploadUrl}`
      : uploadUrl;
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", targetUrl);
    xhr.setRequestHeader("Content-Type", file.type);
    if (isRelative && typeof window !== "undefined") {
      const token = localStorage.getItem("autojj_access_token");
      if (token) {
        xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      }
    }

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        onProgress(Math.round((e.loaded / e.total) * 90));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`Upload failed: ${xhr.statusText}`));
      }
    };

    xhr.onerror = () => reject(new Error("Upload network error"));
    xhr.send(file);
  });
}

async function uploadMultipart(
  file: File,
  _uploadUrl: string,
  mediaFileId: string,
  projectId: string,
  onProgress: (progress: number) => void,
): Promise<void> {
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
  let uploadedChunks = 0;

  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, file.size);
    const chunk = file.slice(start, end);

    // Get a signed URL for each chunk
    const { data } = await apiClient.post<{ data: { chunkUrl: string } }>(
      `/api/projects/${projectId}/media/${mediaFileId}/chunk-url`,
      { chunkIndex: i, totalChunks },
    );

    await fetch(data.data.chunkUrl, {
      method: "PUT",
      body: chunk,
      headers: { "Content-Type": "application/octet-stream" },
    });

    uploadedChunks++;
    onProgress(Math.round((uploadedChunks / totalChunks) * 90));
  }

  // Finalize multipart upload
  await apiClient.post(`/api/projects/${projectId}/media/${mediaFileId}/complete-multipart`, {
    totalChunks,
  });
}
