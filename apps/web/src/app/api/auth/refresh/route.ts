import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyToken, generateTokens } from "@/lib/auth-db";
import { legacyLocalDevDisabledResponse, parseBody, serverError } from "@/lib/api-middleware";

const RefreshSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

async function handlePost(req: NextRequest) {
  const disabled = legacyLocalDevDisabledResponse();
  if (disabled) return disabled;
  try {
    const parseResult = await parseBody(req, RefreshSchema);
    if (!parseResult.success) return parseResult.error;

    const payload = verifyToken(parseResult.data.refreshToken);
    if (!payload) {
      return NextResponse.json(
        { success: false, message: "Invalid or expired refresh token" },
        { status: 401 },
      );
    }

    const tokens = generateTokens(payload.sub);
    return NextResponse.json({ success: true, data: { accessToken: tokens.accessToken } });
  } catch (err) {
    return serverError("auth/refresh", err);
  }
}

export { handlePost as POST };
