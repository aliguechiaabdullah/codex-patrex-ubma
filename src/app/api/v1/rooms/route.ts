import { NextRequest, NextResponse } from "next/server";
import { OwnerScope, RoomType } from "@prisma/client";
import { authenticateApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { PRIVATE_NO_STORE_HEADERS, resolveUserScope, sanitizeRoomForScope, scopedRoomWhere } from "@/lib/policy";

/**
 * AP-01 Rooms Catalog (PROVISIONAL — awaiting organizers' shared OpenAPI file).
 */
export async function GET(req: NextRequest) {
  const client = await authenticateApiRequest(req);
  if (!client) {
    return NextResponse.json({ error: "Unauthorized: invalid X-API-Key" }, { status: 401 });
  }

  const scope = await resolveUserScope(client.actingUser);
  const sp = req.nextUrl.searchParams;
  const facultyCode = sp.get("facultyCode") || undefined;
  const ownerScope = (sp.get("ownerScope") as OwnerScope | null) || undefined;
  const type = (sp.get("type") as RoomType | null) || undefined;
  const minCapacity = Number(sp.get("minCapacity") || 0);
  const minExamCapacity = Number(sp.get("minExamCapacity") || 0);
  const wheelchairAccess = sp.get("wheelchairAccess") === "true";

  const rooms = await prisma.room.findMany({
    where: {
      AND: [
        scopedRoomWhere(scope),
        {
          status: { not: "INACTIVE" },
          ...(facultyCode ? { faculty: { code: facultyCode } } : {}),
          ...(ownerScope ? { ownerScope } : {}),
          ...(type ? { type } : {}),
          ...(minCapacity > 0 ? { maxCapacity: { gte: minCapacity } } : {}),
          ...(minExamCapacity > 0 ? { examCapacity: { gte: minExamCapacity } } : {}),
          ...(wheelchairAccess ? { wheelchairAccess: true } : {}),
        },
      ],
    },
    include: {
      faculty: { select: { code: true, name: true } },
      building: { select: { code: true, name: true } },
      responsibleUnit: { select: { code: true, name: true } },
    },
    orderBy: { code: "asc" },
  });

  return NextResponse.json({
    provisional: true,
    contractNote: "PROVISIONAL AP-01: Organizers' shared OpenAPI spec is not yet present in workspace.",
    client: client.systemCode,
    count: rooms.length,
    rooms: rooms.map((r) => {
      const safe = sanitizeRoomForScope(r, scope);
      return {
        id: safe.id,
        code: safe.code,
        name: safe.name,
        nameEn: safe.nameEn,
        nameAr: safe.nameAr,
        type: safe.type,
        ownerScope: safe.ownerScope,
        facultyCode: r.faculty?.code ?? "RECTORATE",
        buildingCode: r.building.code,
        assignedUnitCode: r.responsibleUnit?.code ?? null,
        normalCapacity: safe.normalCapacity,
        maxCapacity: safe.maxCapacity,
        examCapacity: safe.examCapacity,
        wheelchairAccess: safe.wheelchairAccess,
        facilities: safe.facilities,
        status: safe.status,
      };
    }),
  }, { headers: PRIVATE_NO_STORE_HEADERS });
}
