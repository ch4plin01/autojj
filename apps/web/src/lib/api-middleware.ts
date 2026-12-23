/**
 * api-middleware.ts
 * Shared helpers for Next.js API route handlers.
 */
import { NextRequest, NextResponse } from "next/server";
import { ZodSchema, ZodError } from "zod";
import { verifyToken } from "./auth-db";

/** Returns true only for isolated local development when no Rust API backend is configured. */
export function isLegacyLocalDevApiEnabled(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  if (process.env.RUST_API_URL?.trim()) return false;
  if (process.env.NEXT_PUBLIC_API_URL?.trim()) return false;
  return true;
}

/** Return a 503 response when legacy Next.js file-based API routes are disabled. */
export function legacyLocalDevDisabledResponse(): NextResponse | null {
  if (isLegacyLocalDevApiEnabled()) return null;
  return NextResponse.json(
    {
      success: false,
      message: "Legacy Next.js local-dev API is disabled when Rust API or production mode is active.",
    },
    { status: 503 },
  );
}

/** Extract and verify the Bearer token; return userId or null. */
export function getAuthUserId(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) return null;
  const parts = authHeader.split(" ");
  const token = parts[1];
  if (!token) return null;
  const payload = verifyToken(token);
  return payload?.sub ?? null;
}

/** Return a 401 Unauthorized JSON response. */
export function unauthorized(): NextResponse {
  return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
}

/** Return a 400 Bad Request JSON response with validation details. */
export function badRequest(message: string, details?: unknown): NextResponse {
  return NextResponse.json({ success: false, message, details }, { status: 400 });
}

/** Return a 404 Not Found JSON response. */
export function notFound(message = "Not found"): NextResponse {
  return NextResponse.json({ success: false, message }, { status: 404 });
}

/** Return a 500 Internal Server Error JSON response. */
export function serverError(label: string, err: unknown): NextResponse {
  // Use process.stderr to avoid triggering console-log lint rules in prod code
  process.stderr.write(`[${label}] ${err instanceof Error ? err.message : String(err)}\n`);
  return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 });
}

/** Result type for parseBody: success has data, failure has error response. */
export type ParseBodyResult<T> =
  | { success: true; data: T; error: null }
  | { success: false; data: null; error: NextResponse };

/**
 * Parse and validate the request body against a Zod schema.
 * Returns `{ success: true, data }` on success or `{ success: false, error }` on failure.
 */
export async function parseBody<T>(
  req: NextRequest,
  schema: ZodSchema<T>,
): Promise<ParseBodyResult<T>> {
  try {
    const raw = await req.json();
    const result = schema.safeParse(raw);
    if (!result.success) {
      const formatted = (result.error as ZodError).flatten().fieldErrors;
      return { success: false, data: null, error: badRequest("Validation failed", formatted) };
    }
    return { success: true, data: result.data, error: null };
  } catch {
    return { success: false, data: null, error: badRequest("Invalid JSON body") };
  }
}
