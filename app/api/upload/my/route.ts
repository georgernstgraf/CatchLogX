import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/lib/auth-middleware";
import type { SessionData } from "@/lib/session";
import { listImports } from "@/services/importService";

/** Lists the caller's own imports, newest first (#202). */
export const GET = withAuth(async (
  request: NextRequest,
  sessionData: SessionData,
) => {
  try {
    const imports = await listImports({ userId: sessionData.user.id });
    return NextResponse.json({ imports }, { status: 200 });
  } catch (error) {
    console.error("[upload/my] Failed to fetch imports:", error);
    return NextResponse.json(
      { error: "Failed to fetch your imports." },
      { status: 500 },
    );
  }
});
