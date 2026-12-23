import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readProjects, writeProjects } from "@/lib/projects-db";
import {
  getAuthUserId,
  legacyLocalDevDisabledResponse,
  unauthorized,
  notFound,
  parseBody,
  serverError,
} from "@/lib/api-middleware";

const PatchProjectSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  status: z.enum(["draft", "processing", "ready", "rendering", "completed", "failed"]).optional(),
  templateId: z.string().nullable().optional(),
});

// GET /api/projects/[id]
async function handleGet(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const disabled = legacyLocalDevDisabledResponse();
  if (disabled) return disabled;
  try {
    const { id } = await ctx.params;
    const userId = getAuthUserId(req);
    if (!userId) return unauthorized();

    const all = await readProjects();
    const project = all.find((p) => p.id === id && p.userId === userId);
    if (!project) return notFound("Project not found");

    return NextResponse.json({ success: true, data: project });
  } catch (err) {
    return serverError("projects/[id].GET", err);
  }
}

// PATCH /api/projects/[id]
async function handlePatch(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const disabled = legacyLocalDevDisabledResponse();
  if (disabled) return disabled;
  try {
    const { id } = await ctx.params;
    const userId = getAuthUserId(req);
    if (!userId) return unauthorized();

    const parseResult = await parseBody(req, PatchProjectSchema);
    if (!parseResult.success) return parseResult.error;

    const all = await readProjects();
    const idx = all.findIndex((p) => p.id === id && p.userId === userId);
    if (idx === -1) return notFound("Project not found");

    all[idx] = { ...all[idx]!, ...parseResult.data, id, userId, updatedAt: new Date().toISOString() };
    await writeProjects(all);

    return NextResponse.json({ success: true, data: all[idx] });
  } catch (err) {
    return serverError("projects/[id].PATCH", err);
  }
}

// DELETE /api/projects/[id]
async function handleDelete(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const disabled = legacyLocalDevDisabledResponse();
  if (disabled) return disabled;
  try {
    const { id } = await ctx.params;
    const userId = getAuthUserId(req);
    if (!userId) return unauthorized();

    const all = await readProjects();
    const filtered = all.filter((p) => !(p.id === id && p.userId === userId));
    if (filtered.length === all.length) return notFound("Project not found");

    await writeProjects(filtered);
    return NextResponse.json({ success: true });
  } catch (err) {
    return serverError("projects/[id].DELETE", err);
  }
}

export { handleGet as GET, handlePatch as PATCH, handleDelete as DELETE };
