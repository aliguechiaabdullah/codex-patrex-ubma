import { NextResponse } from "next/server";
import { getTimetableGridConfig } from "@/lib/services/timetable-slots";

export async function GET() {
  const config = await getTimetableGridConfig();
  return NextResponse.json({
    timezone: "Africa/Algiers",
    ...config,
  });
}
