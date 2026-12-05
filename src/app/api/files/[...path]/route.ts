import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canViewProperty } from "@/lib/permissions";
import {
  logSecurityAudit,
  PRIVATE_NO_STORE_HEADERS,
  resolveUserScope,
  scopedTicketWhere,
} from "@/lib/policy";
import { readStoredFile } from "@/lib/storage";

const MIME_MAP: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".dwg": "application/acad",
};

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { path: segments } = await context.params;
    const relPath = segments.join("/");
    const ext = path.extname(relPath).toLowerCase();
    const contentType = MIME_MAP[ext];
    if (!contentType) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    const scope = await resolveUserScope(user);
    let authorized = false;

    if (relPath.startsWith("maintenance/")) {
      const ticket = await prisma.maintenanceTicket.findFirst({
        where: {
          photoPath: relPath,
          ...scopedTicketWhere(scope),
        },
        select: { id: true },
      });
      authorized = Boolean(ticket);
    } else if (relPath.startsWith("plans/")) {
      if (canViewProperty(user)) {
        const plan = await prisma.propertyPlan.findFirst({
          where: { storagePath: relPath },
          select: { roomId: true, buildingId: true, floorId: true },
        });
        if (plan) {
          let targetOwnerScope: "FACULTY" | "RECTORATE" | undefined;
          let targetFacultyId: string | null | undefined;
          if (plan.roomId) {
            const rm = await prisma.room.findUnique({
              where: { id: plan.roomId },
              select: { ownerScope: true, facultyId: true },
            });
            targetOwnerScope = rm?.ownerScope;
            targetFacultyId = rm?.facultyId;
          } else if (plan.buildingId) {
            const bld = await prisma.building.findUnique({
              where: { id: plan.buildingId },
              select: { ownerScope: true, facultyId: true },
            });
            targetOwnerScope = bld?.ownerScope;
            targetFacultyId = bld?.facultyId;
          } else if (plan.floorId) {
            const fl = await prisma.floor.findUnique({
              where: { id: plan.floorId },
              include: { block: { include: { building: { select: { ownerScope: true, facultyId: true } } } } },
            });
            targetOwnerScope = fl?.block.building.ownerScope;
            targetFacultyId = fl?.block.building.facultyId;
          }
          authorized =
            user.role === "RECTORATE"
              ? targetOwnerScope === "RECTORATE"
              : targetOwnerScope !== "RECTORATE" && scope.facultyId !== null && targetFacultyId === scope.facultyId;
        }
      }
    }

    if (!authorized) {
      await logSecurityAudit({
        actorId: user.id,
        action: "ACCESS_DENIED",
        entityType: "StoredFile",
        entityId: relPath,
        scopeSummary: `${user.role}:${scope.facultyId ?? "none"}`,
      });
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    const buffer = await readStoredFile(relPath);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition":
          ext === ".dwg" || ext === ".pdf"
            ? `attachment; filename="${path.basename(relPath)}"`
            : "inline",
        "X-Content-Type-Options": "nosniff",
        ...PRIVATE_NO_STORE_HEADERS,
      },
    });
  } catch {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
}
