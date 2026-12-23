import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readUsers } from "@/lib/auth-db";
import {
  getAuthUserId,
  legacyLocalDevDisabledResponse,
  unauthorized,
  notFound,
  serverError,
} from "@/lib/api-middleware";

// Boundary validation: no request body expected; validate auth header format
const paramsSchema = z.object({
  authorization: z.string().regex(/^Bearer\s[\w.-]+$/),
});

async function handleGet(req: NextRequest) {
  const disabled = legacyLocalDevDisabledResponse();
  if (disabled) return disabled;
  try {
    const authHeader = req.headers.get("authorization") ?? "";
    const headerCheck = paramsSchema.safeParse({ authorization: authHeader });
    if (!headerCheck.success) return unauthorized();

    const userId = getAuthUserId(req);
    if (!userId) return unauthorized();

    const users = await readUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) return notFound("User not found");

    const safeUser = { ...user };
    Reflect.deleteProperty(safeUser, "passwordHash");
    return NextResponse.json({ success: true, data: safeUser });
  } catch (err) {
    return serverError("me", err);
  }
}

export { handleGet as GET };
