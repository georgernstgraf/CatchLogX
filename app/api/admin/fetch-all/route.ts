import { NextResponse } from "next/server";
import { withAdminAuth } from "@/lib/admin-middleware";
import { fetchAllData } from "@/services/adminService";

export const GET = withAdminAuth(async () => {
  try {
    const { imports, users, minActiveAdmins } = await fetchAllData();

    return NextResponse.json(
      {
        imports: imports,
        users: users,
        minActiveAdmins,
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("[ADMIN] Failed to fetch data:", error);
    return NextResponse.json(
      { error: "Could not load import and user data" },
      { status: 500 },
    );
  }
});
