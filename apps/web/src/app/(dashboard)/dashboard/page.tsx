"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus, Film, Clock, Zap, LogOut, User,
  Play, Search,
} from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { Badge } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { useAuthStore } from "@/store/auth-store";
import { projectsApi } from "@/lib/api/projects";
import type { Project } from "@/types";


const STATUS_BADGE: Record<string, { label: string; variant: "default" | "success" | "warning" | "error" | "purple" | "blue" }> = {
  draft: { label: "Draft", variant: "default" },
  processing: { label: "Processing", variant: "warning" },
  ready: { label: "Ready", variant: "blue" },
  rendering: { label: "Rendering", variant: "purple" },
  completed: { label: "Done", variant: "success" },
  failed: { label: "Failed", variant: "error" },
};

export default function DashboardPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, logout } = useAuthStore();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newProjectTitle, setNewProjectTitle] = useState("");
  const [search, setSearch] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["projects"],
    queryFn: () => projectsApi.list(),
  });

  const createMutation = useMutation({
    mutationFn: () => projectsApi.create(newProjectTitle || "Untitled Edit"),
    onSuccess: (project) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      setIsCreateOpen(false);
      setNewProjectTitle("");
      toast.success("Project created!");
      router.push(`/editor/${project.id}`);
    },
    onError: () => toast.error("Failed to create project."),
  });

  const handleLogout = async () => {
    await logout();
    router.push("/");
  };

  const projects = data?.items.filter((p) =>
    p.title.toLowerCase().includes(search.toLowerCase()),
  ) ?? [];

  return (
    <div className="min-h-screen bg-[#0a0a0f]">
      {/* Navbar */}
      <nav className="sticky top-0 z-40 border-b border-white/[0.05] bg-[#080810]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-purple-500 to-pink-500 shadow-md shadow-purple-500/30">
              <Zap className="h-4 w-4 fill-white text-white" />
            </div>
            <span className="text-[15px] font-extrabold tracking-tight text-white">AutoJJ</span>
          </Link>

          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-purple-500/30 to-pink-500/20 text-xs font-black text-white ring-1 ring-white/10">
              {user?.name?.[0]?.toUpperCase() ?? <User className="h-4 w-4" />}
            </div>
            <span className="hidden text-sm font-medium text-white/50 sm:block">{user?.name}</span>
            <button
              onClick={handleLogout}
              title="Sign out"
              className="ml-1 rounded-lg p-2 text-white/25 transition hover:bg-white/8 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </nav>

      <main className="mx-auto max-w-7xl px-6 py-10">
        {/* Header */}
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mb-1 text-xs font-bold uppercase tracking-[0.2em] text-purple-400">Dashboard</p>
            <h1 className="text-3xl font-black tracking-tight text-white">
              Your{" "}
              <span className="text-gradient">Projects</span>
            </h1>
            <p className="mt-1 text-sm text-white/30">Create and manage your viral video edits</p>
          </div>
          <Button
            onClick={() => setIsCreateOpen(true)}
            size="lg"
            className="shrink-0 shadow-lg shadow-purple-500/20"
          >
            <Plus className="h-4 w-4" />
            New project
          </Button>
        </div>

        {/* Search */}
        {(data?.items.length ?? 0) > 0 && (
          <div className="mb-6 max-w-sm">
            <Input
              placeholder="Search projects…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              leftIcon={<Search className="h-4 w-4" />}
            />
          </div>
        )}

        {/* Grid */}
        {isLoading ? (
          <ProjectSkeleton />
        ) : projects.length === 0 ? (
          <EmptyState onNew={() => setIsCreateOpen(true)} hasSearch={search.length > 0} />
        ) : (
          <motion.div
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            initial="hidden"
            animate="visible"
            variants={{ visible: { transition: { staggerChildren: 0.06 } }, hidden: {} }}
          >
            <AnimatePresence>
              {projects.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </AnimatePresence>
          </motion.div>
        )}
      </main>

      {/* Create project modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="New project"
        description="Give your edit a name — you can change it later."
        size="sm"
      >
        <div className="flex flex-col gap-4">
          <Input
            label="Project name"
            placeholder="e.g. Phonk Drift Edit #1"
            value={newProjectTitle}
            onChange={(e) => setNewProjectTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") createMutation.mutate();
            }}
            autoFocus
          />
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setIsCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="flex-1"
              isLoading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
              disabled={!newProjectTitle.trim() && false}
            >
              Create
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// ── Project card ──────────────────────────────────────────────────────────────
function ProjectCard({ project }: { project: Project }) {
  const router = useRouter();
  const { label, variant } = STATUS_BADGE[project.status] ?? STATUS_BADGE.draft!;

  return (
    <motion.div
      variants={{ hidden: { opacity: 0, y: 16 }, visible: { opacity: 1, y: 0 } }}
      layout
    >
      <div
        className="card-hover group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#0e0e18] transition-colors hover:border-purple-500/20"
        onClick={() => router.push(`/editor/${project.id}`)}
      >
        {/* Gradient top accent */}
        <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-purple-500 via-pink-500 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />

        {/* Thumbnail */}
        <div className="relative aspect-[9/16] w-full overflow-hidden bg-white/3">
          {project.thumbnailUrl ? (
            <img
              src={project.thumbnailUrl}
              alt={project.title}
              className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/5">
                <Film className="h-7 w-7 text-white/20" />
              </div>
              <p className="text-xs text-white/15">No preview</p>
            </div>
          )}
          {/* Overlay */}
          <div className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition-all duration-300 group-hover:bg-black/30 group-hover:opacity-100">
            <div className="scale-75 rounded-full bg-white/15 p-4 backdrop-blur-sm transition-transform duration-300 group-hover:scale-100">
              <Play className="h-6 w-6 fill-white text-white" />
            </div>
          </div>
          <div className="absolute right-2 top-2">
            <Badge variant={variant}>{label}</Badge>
          </div>
        </div>

        {/* Info */}
        <div className="flex flex-col gap-1.5 p-3">
          <p className="truncate text-sm font-bold text-white">{project.title}</p>
          <div className="flex items-center gap-1.5 text-xs text-white/25">
            <Clock className="h-3 w-3" />
            {formatDistanceToNow(new Date(project.updatedAt), { addSuffix: true })}
          </div>
          {project.beatAnalysis && (
            <div className="flex items-center gap-1 text-xs font-medium text-purple-400">
              <Zap className="h-3 w-3" />
              {project.beatAnalysis.bpm.toFixed(0)} BPM · {project.beatAnalysis.genre}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

// ── Empty state ───────────────────────────────────────────────────────────────
function EmptyState({ onNew, hasSearch }: { onNew: () => void; hasSearch: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center py-32 text-center">
      <motion.div
        className="mb-6 flex h-24 w-24 items-center justify-center rounded-3xl bg-gradient-to-br from-purple-600/20 to-pink-600/10 ring-1 ring-white/8"
        animate={{ y: [0, -6, 0] }}
        transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
      >
        <Film className="h-12 w-12 text-purple-400/60" />
      </motion.div>
      <h2 className="text-xl font-black tracking-tight text-white">
        {hasSearch ? "No results found" : "No projects yet"}
      </h2>
      <p className="mt-2 max-w-xs text-sm text-white/30">
        {hasSearch
          ? "Try a different keyword."
          : "Create your first edit — AI does all the heavy lifting."}
      </p>
      {!hasSearch && (
        <Button onClick={onNew} className="mt-8 shadow-lg shadow-purple-500/20">
          <Plus className="h-4 w-4" />
          Create your first edit
        </Button>
      )}
    </div>
  );
}

// ── Skeleton ──────────────────────────────────────────────────────────────────
function ProjectSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="glass animate-pulse rounded-2xl overflow-hidden">
          <div className="aspect-[9/16] bg-white/5" />
          <div className="p-3 flex flex-col gap-2">
            <div className="h-4 w-3/4 rounded bg-white/5" />
            <div className="h-3 w-1/2 rounded bg-white/5" />
          </div>
        </div>
      ))}
    </div>
  );
}
