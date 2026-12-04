import { NextRequest, NextResponse } from "next/server";
import { MaintenanceInterventionType, Prisma, TicketCategory, UrgencyLevel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  canManageMaintenance,
  canReadMaintenanceTicket,
  canReportFault,
  canViewMaintenanceCosts,
} from "@/lib/permissions";
import { saveUploadedFile } from "@/lib/storage";
import { createMaintenanceTicket } from "@/lib/services/maintenance";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (user.role === "RECTORATE") {
    return NextResponse.json(
      { error: "Forbidden: Rectorate sees aggregate maintenance counts only" },
      { status: 403 }
    );
  }

  const scope = req.nextUrl.searchParams.get("scope") || "all";

  let where: Prisma.MaintenanceTicketWhereInput = {};
  if (scope === "mine" || user.role === "STUDENT" || user.role === "TEACHER") {
    where = { reporterId: user.id };
  } else if (user.role === "ATS_STAFF" || user.role === "FACULTY") {
    where = { room: { facultyId: user.facultyId || "__none__" } };
  } else if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR") {
    where = {
      OR: [
        { reporterId: user.id },
        { room: { responsibleUnitId: user.unitId || "__none__" } },
      ],
    };
  }

  const tickets = await prisma.maintenanceTicket.findMany({
    where,
    include: {
      room: {
        select: {
          id: true,
          code: true,
          name: true,
          nameEn: true,
          nameAr: true,
          facultyId: true,
          responsibleUnitId: true,
          responsibleStaffId: true,
          building: { select: { name: true } },
        },
      },
      reporter: { select: { id: true, fullName: true, role: true } },
      _count: { select: { affectedReservations: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  const filtered = tickets.filter((t) => canReadMaintenanceTicket(user, t));

  const sanitized = filtered.map((t) => {
    const showCost = canViewMaintenanceCosts(user, t.room);
    return {
      ...t,
      quoteAmount: showCost ? t.quoteAmount : null,
      actualCost: showCost ? t.actualCost : null,
      r7Decision: showCost ? t.r7Decision : null,
      canManage: canManageMaintenance(user, t.room),
      canViewCosts: showCost,
    };
  });

  return NextResponse.json({ tickets: sanitized });
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!canReportFault(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const contentType = req.headers.get("content-type") || "";
  let roomId = "";
  let description = "";
  let urgency: UrgencyLevel = "MEDIUM";
  let interventionType: MaintenanceInterventionType = "CORRECTIVE";
  let category: TicketCategory = "OTHER";
  let photoPath: string | null = null;

  const validCategories: TicketCategory[] = [
    "SAFETY",
    "ACCESSIBILITY",
    "IT_NETWORK",
    "ELECTRICAL",
    "HVAC",
    "PLUMBING",
    "STRUCTURAL",
    "EQUIPMENT",
    "OTHER",
  ];

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    roomId = String(form.get("roomId") || "");
    description = String(form.get("description") || "").trim();
    const urgStr = String(form.get("urgency") || "MEDIUM") as UrgencyLevel;
    if (["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(urgStr)) urgency = urgStr;
    const itStr = String(form.get("interventionType") || "CORRECTIVE") as MaintenanceInterventionType;
    if (["CORRECTIVE", "PREVENTIVE"].includes(itStr)) interventionType = itStr;
    const catStr = String(form.get("category") || "OTHER") as TicketCategory;
    if (validCategories.includes(catStr)) category = catStr;

    const file = form.get("photo");
    if (file && file instanceof File && file.size > 0) {
      const arrayBuf = await file.arrayBuffer();
      const saved = await saveUploadedFile("maintenance", file.name, Buffer.from(arrayBuf));
      photoPath = saved.storagePath;
    }
  } else {
    const body = await req.json().catch(() => null);
    if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    roomId = String(body.roomId || "");
    description = String(body.description || "").trim();
    if (["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(body.urgency)) {
      urgency = body.urgency;
    }
    if (["CORRECTIVE", "PREVENTIVE"].includes(body.interventionType)) {
      interventionType = body.interventionType;
    }
    if (validCategories.includes(body.category)) {
      category = body.category;
    }
  }

  if (!roomId || description.length < 3) {
    return NextResponse.json(
      { error: "Room and description (min 3 chars) are required" },
      { status: 400 }
    );
  }

  const result = await createMaintenanceTicket(user, {
    roomId,
    description,
    urgency,
    interventionType,
    category,
    photoPath,
  });

  if (!result.ok) {
    return NextResponse.json({ error: "Failed", messageKey: result.messageKey }, { status: result.status });
  }

  return NextResponse.json({ ticket: result.data }, { status: 201 });
}
