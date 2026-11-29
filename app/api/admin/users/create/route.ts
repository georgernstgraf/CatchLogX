import { NextRequest, NextResponse } from "next/server";
import { withAdminAuth } from "@/lib/admin-middleware";
import type { SessionData } from "@/lib/session";
import { createUser } from "@/services/adminService";

export const POST = withAdminAuth(async (
  request: NextRequest,
  sessionData: SessionData,
) => {
  try {
    const body = await request.json();
    const { username, email, password } = body;

    if (!username || !email || !password) {
      return NextResponse.json(
        { error: "Username, email, and password are required" },
        { status: 400 },
      );
    }

    const result = await createUser(body, sessionData.user.username);

    if (result.conflict) {
      return NextResponse.json(
        { error: "User with this username or email already exists" },
        { status: 409 },
      );
    }

    return NextResponse.json(
      {
        message: "User created successfully",
        user: result.newUser,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[ADMIN] Error creating user:", error);
    return NextResponse.json(
      { error: "Failed to create user" },
      { status: 500 },
    );
  }
});
