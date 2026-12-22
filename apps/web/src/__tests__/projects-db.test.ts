/**
 * projects-db.test.ts — unit tests for projects-db utilities
 */
import { describe, it, expect } from "vitest";
import { newProject } from "../lib/projects-db";

describe("newProject", () => {
  it("creates a project with correct shape", () => {
    const project = newProject("user-1", "My Cool Edit");

    expect(project.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(project.userId).toBe("user-1");
    expect(project.title).toBe("My Cool Edit");
    expect(project.status).toBe("draft");
    expect(project.thumbnailUrl).toBeNull();
    expect(project.durationSeconds).toBe(0);
    expect(project.templateId).toBeNull();
    expect(project.beatAnalysis).toBeNull();
    expect(typeof project.createdAt).toBe("string");
    expect(typeof project.updatedAt).toBe("string");
  });

  it("generates unique IDs for different projects", () => {
    const p1 = newProject("user-1", "Edit A");
    const p2 = newProject("user-1", "Edit B");
    expect(p1.id).not.toBe(p2.id);
  });
});
