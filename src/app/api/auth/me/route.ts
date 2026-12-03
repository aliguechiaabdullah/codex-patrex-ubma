import { NextResponse } from "next/server";
import { getSessionUser, isDemoAccountsEnabled } from "@/lib/auth";

export async function GET() {
  const user = await getSessionUser();
  return NextResponse.json({
    user,
    demoAccountsEnabled: isDemoAccountsEnabled(),
  });
}
