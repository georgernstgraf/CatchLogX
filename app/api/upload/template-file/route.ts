import { NextRequest, NextResponse } from "next/server";
import { withAdminAuth } from "@/lib/admin-middleware";
import { withAuth } from "@/lib/auth-middleware";
import { listTemplateFiles } from "@/services/templateFileService";

function listTemplates(includeHidden: boolean) {
  return async () => {
    try {
      const templateFiles = await listTemplateFiles(includeHidden);

      return NextResponse.json({ templateFiles }, { status: 200 });
    } catch (error) {
      console.error("[template-file] Failed to fetch files:", error);
      return NextResponse.json(
        { error: "Failed to fetch template files." },
        { status: 500 },
      );
    }
  };
}

// Hidden template files are admin-only; the visible list is open to every user.
const listAllTemplates = withAdminAuth(listTemplates(true));
const listVisibleTemplates = withAuth(listTemplates(false));

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const includeHidden = searchParams.get("includeHidden") === "true";

  return includeHidden
    ? listAllTemplates(request)
    : listVisibleTemplates(request);
}
