import { create } from "zustand";
import { devtools, persist } from "zustand/middleware";
import type { User, AuthTokens } from "@/types";
import { apiClient } from "@/lib/api-client";

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;

  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  devtools(
    persist(
      (set) => ({
        user: null,
        isAuthenticated: false,
        isLoading: false,

        login: async (email, password) => {
          set({ isLoading: true });
          try {
            const { data } = await apiClient.post<{ data: { user: User; tokens: AuthTokens } }>(
              "/api/auth/login",
              { email, password },
            );
            const { user, tokens } = data.data;
            localStorage.setItem("autojj_access_token", tokens.accessToken);
            localStorage.setItem("autojj_refresh_token", tokens.refreshToken);
            set({ user, isAuthenticated: true });
          } finally {
            set({ isLoading: false });
          }
        },

        register: async (name, email, password) => {
          set({ isLoading: true });
          try {
            const { data } = await apiClient.post<{ data: { user: User; tokens: AuthTokens } }>(
              "/api/auth/register",
              { name, email, password },
            );
            const { user, tokens } = data.data;
            localStorage.setItem("autojj_access_token", tokens.accessToken);
            localStorage.setItem("autojj_refresh_token", tokens.refreshToken);
            set({ user, isAuthenticated: true });
          } finally {
            set({ isLoading: false });
          }
        },

        logout: async () => {
          try {
            const refreshToken = localStorage.getItem("autojj_refresh_token");
            if (refreshToken) {
              await apiClient.post("/api/auth/logout", { refreshToken }).catch(() => {});
            }
          } finally {
            localStorage.removeItem("autojj_access_token");
            localStorage.removeItem("autojj_refresh_token");
            set({ user: null, isAuthenticated: false });
          }
        },

        refreshUser: async () => {
          try {
            const { data } = await apiClient.get<{ data: User }>("/api/auth/me");
            set({ user: data.data, isAuthenticated: true });
          } catch {
            set({ user: null, isAuthenticated: false });
          }
        },
      }),
      {
        name: "autojj-auth",
        partialize: (state) => ({ user: state.user, isAuthenticated: state.isAuthenticated }),
      },
    ),
    { name: "AuthStore" },
  ),
);
