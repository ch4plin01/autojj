import { NextResponse } from "next/server";

async function handlePost() {
  // Stateless tokens — nothing to invalidate server-side in dev mode.
  // Client will clear localStorage via the auth store.
  return NextResponse.json({ success: true });
}

export { handlePost as POST };
