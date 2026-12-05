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
import {
  minimizeMaintenanceTicket,
  PRIVATE_NO_STORE_HEADERS,
  resolveUserScope,
  scopedTicketWhere,
} from "@/lib/policy";
import { saveUploadedFile } from "@/lib/storage";
import { createMaintenanceTicket } from "@/lib/services/maintenance";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const reqScope = req.nextUrl.searchParams.get("scope") || "all";
  const scope = await resolveUserScope(user);

  const where: Prisma.MaintenanceTicketWhereInput =
    reqScope === "mine"
      ? { reporterId: user.id }
      : scopedTicketWhere(scope);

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
          ownerScope: true,
          facultyId: true,
          responsibleUnitId: true,
          responsibleStaffId: true,
          building: { select: { name: true } },
        },
      },
      inventoryItem: { select: { id: true, inventoryCode: true, description: true } },
      assignedAgent: { select: { id: true, fullName: true } },
      reporter: { select: { id: true, fullName: true, role: true } },
      _count: { select: { affectedReservations: true } },
    },
    orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
    take: 120,
  });

  const filtered = tickets.filter((t) => canReadMaintenanceTicket(user, t));

  const sanitized = filtered.map((t) => {
    const showCost = canViewMaintenanceCosts(user, t.room);
    const min = minimizeMaintenanceTicket(
      {
        ...t,
        quoteAmount: showCost ? t.quoteAmount : null,
        actualCost: showCost ? t.actualCost : null,
        r7Decision: showCost ? t.r7Decision : null,
        canManage: canManageMaintenance(user, t.room),
        canViewCosts: showCost,
      },
      scope
    );
    return min;
  });

  return NextResponse.json({ tickets: sanitized }, { headers: PRIVATE_NO_STORE_HEADERS });
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!canReportFault(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const contentType = req.headers.get("content-type") || "";
  let roomId = "";
  let inventoryItemId: string | null = null;
  let description = "";
  let urgency: UrgencyLevel = "MEDIUM";
  let interventionType: MaintenanceInterventionType = "CORRECTIVE";
  let category: TicketCategory = "OTHER";
  let isBlocking: boolean | undefined;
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
    const itemRaw = String(form.get("inventoryItemId") || "").trim();
    inventoryItemId = itemRaw || null;
    description = String(form.get("description") || "").trim();
    const urgStr = String(form.get("urgency") || "MEDIUM") as UrgencyLevel;
    if (["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(urgStr)) urgency = urgStr;
    const itStr = String(form.get("interventionType") || "CORRECTIVE") as MaintenanceInterventionType;
    if (["CORRECTIVE", "PREVENTIVE"].includes(itStr)) interventionType = itStr;
    const catStr = String(form.get("category") || "OTHER") as TicketCategory;
    if (validCategories.includes(catStr)) category = catStr;
    const blockRaw = form.get("isBlocking");
    if (blockRaw !== null) isBlocking = String(blockRaw) !== "false";

    const file = form.get("photo");
    if (file && file instanceof File && file.size > 0) {
      try {
        const arrayBuf = await file.arrayBuffer();
        const saved = await saveUploadedFile("maintenance", file.name, Buffer.from(arrayBuf));
        photoPath = saved.storagePath;
      } catch {
        return NextResponse.json(
          { error: "Only JPG, PNG, and WEBP image uploads are allowed" },
          { status: 400 }
        );
      }
    }
  } else {
    const body = await req.json().catch(() => null);
    if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    roomId = String(body.roomId || "");
    inventoryItemId = body.inventoryItemId ? String(body.inventoryItemId) : null;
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
    if (typeof body.isBlocking === "boolean") {
      isBlocking = body.isBlocking;
    }
  }

  if (!roomId || description.length < 3) {
    return NextResponse.json(
      { error: "Room and description (min 3 chars) are required" },
      { status: 400 }
    );
  }

  if (inventoryItemId) {
    const item = await prisma.inventoryItem.findUnique({
      where: { id: inventoryItemId },
      select: { currentRoomId: true },
    });
    if (!item || item.currentRoomId !== roomId) {
      return NextResponse.json(
        { error: "Inventory item does not belong to the selected room" },
        { status: 400 }
      );
    }
  }

  const result = await createMaintenanceTicket(user, {
    roomId,
    inventoryItemId,
    description,
    urgency,
    interventionType,
    category,
    isBlocking,
    photoPath,
  });

  if (!result.ok) {
    return NextResponse.json({ error: "Failed", messageKey: result.messageKey }, { status: result.status });
  }

  return NextResponse.json({ ticket: result.data }, { status: 201 });
}
