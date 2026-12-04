import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getSystemSettings } from "@/lib/services/reservations";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (user.role === "RECTORATE") {
    return NextResponse.json(
      { error: "Forbidden: Rectorate dashboard is strictly read-only analytics" },
      { status: 403 }
    );
  }

  const settings = await getSystemSettings();
  return NextResponse.json({
    settings,
    canEdit: false,
  });
}

export async function PATCH(_req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(
    { error: "Forbidden: Priority and approval settings are read-only under Patrex policy" },
    { status: 403 }
  );
}
