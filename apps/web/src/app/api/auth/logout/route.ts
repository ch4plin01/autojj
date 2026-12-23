import { NextResponse } from "next/server";
import { legacyLocalDevDisabledResponse } from "@/lib/api-middleware";

async function handlePost() {
  const disabled = legacyLocalDevDisabledResponse();
  if (disabled) return disabled;
  // Stateless tokens — nothing to invalidate server-side in dev mode.
  // Client will clear localStorage via the auth store.
  return NextResponse.json({ success: true });
}

export { handlePost as POST };
