/**
 * projects-db.ts — simple file-based project store for local development.
 * Stores projects in .next/projects.json (gitignored, auto-created).
 */

import { promises as fs } from "fs";
import path from "path";
import crypto from "crypto";
import type { Project } from "@/types";

const DB_PATH = path.join(process.cwd(), ".next", "projects.json");

export async function readProjects(): Promise<Project[]> {
  try {
    const raw = await fs.readFile(DB_PATH, "utf-8");
    return JSON.parse(raw) as Project[];
  } catch {
    return [];
  }
}

export async function writeProjects(projects: Project[]): Promise<void> {
  await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
  await fs.writeFile(DB_PATH, JSON.stringify(projects, null, 2), "utf-8");
}

export function newProject(userId: string, title: string): Project {
  return {
    id: crypto.randomUUID(),
    userId,
    title,
    status: "draft",
    thumbnailUrl: null,
    durationSeconds: 0,
    templateId: null,
    beatAnalysis: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
