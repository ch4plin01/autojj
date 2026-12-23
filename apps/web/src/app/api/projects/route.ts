import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readProjects, writeProjects, newProject } from "@/lib/projects-db";
import {
  getAuthUserId,
  legacyLocalDevDisabledResponse,
  unauthorized,
  parseBody,
  serverError,
} from "@/lib/api-middleware";

const CreateProjectSchema = z.object({
  title: z.string().min(1).max(200).optional().default("Untitled Edit"),
});

// GET /api/projects — list user's projects
async function handleGet(req: NextRequest) {
  const disabled = legacyLocalDevDisabledResponse();
  if (disabled) return disabled;
  try {
    const userId = getAuthUserId(req);
    if (!userId) return unauthorized();

    const all = await readProjects();
    const projects = all
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return NextResponse.json({
      success: true,
      data: { items: projects, total: projects.length, page: 1, pageSize: 100 },
    });
  } catch (err) {
    return serverError("projects.GET", err);
  }
}

// POST /api/projects — create a new project
async function handlePost(req: NextRequest) {
  const disabled = legacyLocalDevDisabledResponse();
  if (disabled) return disabled;
  try {
    const userId = getAuthUserId(req);
    if (!userId) return unauthorized();

    const parseResult = await parseBody(req, CreateProjectSchema);
    if (!parseResult.success) return parseResult.error;

    const project = newProject(userId, parseResult.data.title ?? "Untitled Edit");
    const all = await readProjects();
    all.push(project);
    await writeProjects(all);

    return NextResponse.json({ success: true, data: project }, { status: 201 });
  } catch (err) {
    return serverError("projects.POST", err);
  }
}

export { handleGet as GET, handlePost as POST };
