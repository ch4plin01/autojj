import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readUsers, verifyPassword, generateTokens } from "@/lib/auth-db";
import { legacyLocalDevDisabledResponse, parseBody, serverError } from "@/lib/api-middleware";

const LoginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
});

async function handlePost(req: NextRequest) {
  const disabled = legacyLocalDevDisabledResponse();
  if (disabled) return disabled;
  try {
    const parseResult = await parseBody(req, LoginSchema);
    if (!parseResult.success) return parseResult.error;

    const users = await readUsers();
    const user = users.find((u) => u.email === parseResult.data.email.toLowerCase());

    if (!user) {
      return NextResponse.json(
        { success: false, message: "Invalid email or password" },
        { status: 401 },
      );
    }

    const valid = await verifyPassword(parseResult.data.password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { success: false, message: "Invalid email or password" },
        { status: 401 },
      );
    }

    const tokens = generateTokens(user.id);
    const safeUser = { ...user };
    Reflect.deleteProperty(safeUser, "passwordHash");

    return NextResponse.json({ success: true, data: { user: safeUser, tokens } });
  } catch (err) {
    return serverError("login", err);
  }
}

export { handlePost as POST };
