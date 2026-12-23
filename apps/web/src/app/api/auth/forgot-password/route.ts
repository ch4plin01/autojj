import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readUsers } from "@/lib/auth-db";
import { legacyLocalDevDisabledResponse, parseBody, serverError } from "@/lib/api-middleware";

const ForgotPasswordSchema = z.object({
  email: z.string().email("Invalid email address"),
});

async function handlePost(req: NextRequest) {
  const disabled = legacyLocalDevDisabledResponse();
  if (disabled) return disabled;
  try {
    const parseResult = await parseBody(req, ForgotPasswordSchema);
    if (!parseResult.success) return parseResult.error;

    // Look up user — but always return 200 to avoid user enumeration
    const users = await readUsers();
    const user = users.find(
      (u) => u.email === parseResult.data.email.toLowerCase(),
    );

    if (user) {
      // TODO: integrate a real email provider (Resend, SendGrid, etc.)
      // For now, log the reset intent to stderr (development only)
      process.stderr.write(
        `[forgot-password] Reset requested for userId=${user.id}\n`,
      );
    }

    // Always respond with success regardless of whether email exists
    return NextResponse.json({
      success: true,
      message: "If that email is registered, a reset link has been sent.",
    });
  } catch (err) {
    return serverError("forgot-password", err);
  }
}

export { handlePost as POST };
