import axios, { type AxiosError, type AxiosInstance } from "axios";
import type { ApiResponse, ApiError } from "@/types";

function createApiClient(): AxiosInstance {
  const client = axios.create({
    // In dev, use relative URLs so Next.js API routes handle auth.
    // When the ASP.NET backend is running, set NEXT_PUBLIC_API_URL to point to it.
    baseURL: process.env.NEXT_PUBLIC_API_URL ?? "",
    timeout: 30_000,
    headers: { "Content-Type": "application/json" },
  });

  // ── Request: inject access token ──────────────────────────────────────────
  client.interceptors.request.use((config) => {
    if (typeof window !== "undefined") {
      const token = localStorage.getItem("autojj_access_token");
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
    return config;
  });

  // ── Response: handle 401 refresh flow ────────────────────────────────────
  client.interceptors.response.use(
    (response) => response,
    async (error: AxiosError<ApiError>) => {
      const original = error.config as typeof error.config & { _retry?: boolean };

      // Skip refresh retry for auth endpoints — propagate the error directly
      // so the login/register pages can handle it (toast, form feedback, etc.)
      const isAuthRoute = original.url?.includes("/api/auth/");

      if (error.response?.status === 401 && !original._retry && !isAuthRoute) {
        original._retry = true;
        try {
          const refreshToken = localStorage.getItem("autojj_refresh_token");
          if (!refreshToken) throw new Error("No refresh token");

          const { data } = await axios.post<ApiResponse<{ accessToken: string }>>(
            `/api/auth/refresh`,
            { refreshToken },
          );
          localStorage.setItem("autojj_access_token", data.data.accessToken);
          if (original.headers) {
            original.headers.Authorization = `Bearer ${data.data.accessToken}`;
          }
          return client(original);
        } catch {
          localStorage.removeItem("autojj_access_token");
          localStorage.removeItem("autojj_refresh_token");
          window.location.href = "/login";
        }
      }

      return Promise.reject(error);
    },
  );

  return client;
}

export const apiClient = createApiClient();

// ── Typed helpers ─────────────────────────────────────────────────────────────
export async function get<T>(url: string, params?: Record<string, unknown>): Promise<T> {
  const { data } = await apiClient.get<ApiResponse<T>>(url, { params });
  return data.data;
}

export async function post<T, B = unknown>(url: string, body?: B): Promise<T> {
  const { data } = await apiClient.post<ApiResponse<T>>(url, body);
  return data.data;
}

export async function patch<T, B = unknown>(url: string, body?: B): Promise<T> {
  const { data } = await apiClient.patch<ApiResponse<T>>(url, body);
  return data.data;
}

export async function del<T>(url: string): Promise<T> {
  const { data } = await apiClient.delete<ApiResponse<T>>(url);
  return data.data;
}
