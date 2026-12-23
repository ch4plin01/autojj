import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readUsers, writeUsers, hashPassword, generateTokens } from "@/lib/auth-db";
import { legacyLocalDevDisabledResponse, parseBody, serverError } from "@/lib/api-middleware";

const RegisterSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

async function handlePost(req: NextRequest) {
  const disabled = legacyLocalDevDisabledResponse();
  if (disabled) return disabled;
  try {
    const parseResult = await parseBody(req, RegisterSchema);
    if (!parseResult.success) return parseResult.error;

    const { name, email, password } = parseResult.data;
    const users = await readUsers();
    const exists = users.find((u) => u.email.toLowerCase() === email.toLowerCase());

    if (exists) {
      return NextResponse.json(
        { success: false, message: "Email already taken" },
        { status: 409 },
      );
    }

    const passwordHash = await hashPassword(password);
    const newUser = {
      id: crypto.randomUUID(),
      name: name.trim(),
      email: email.toLowerCase(),
      passwordHash,
      createdAt: new Date().toISOString(),
    };

    users.push(newUser);
    await writeUsers(users);

    const tokens = generateTokens(newUser.id);
    const safeUser = { ...newUser };
    Reflect.deleteProperty(safeUser, "passwordHash");

    return NextResponse.json({ success: true, data: { user: safeUser, tokens } });
  } catch (err) {
    return serverError("register", err);
  }
}

export { handlePost as POST };
