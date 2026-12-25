import { NextRequest, NextResponse } from "next/server";
import { withAdminAuth } from "@/lib/admin-middleware";
import type { SessionData } from "@/lib/session";
import { deleteImport } from "@/services/importService";

/** Deletes any import (admin view, #202). */
export const DELETE = withAdminAuth(async (
  request: NextRequest,
  sessionData: SessionData,
  context: { params: Promise<{ id: string }> },
) => {
  try {
    const { id } = await context.params;

    const result = await deleteImport(id, {
      id: sessionData.user.id,
      role: sessionData.user.role,
    });

    if (result.notFound) {
      return NextResponse.json({ error: "Import not found" }, { status: 404 });
    }

    if (result.forbidden) {
      return NextResponse.json(
        { error: "You can only delete your own imports" },
        { status: 403 },
      );
    }

    return NextResponse.json(
      {
        message: "Import deleted",
        catches: result.catches,
        samplings: result.samplings,
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("[ADMIN] Failed to delete import:", error);
    return NextResponse.json(
      { error: "Failed to delete the import." },
      { status: 500 },
    );
  }
});
