import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { PlanFileType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canManageProperty } from "@/lib/permissions";
import { saveUploadedFile } from "@/lib/storage";

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageProperty(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const form = await req.formData();
  const title = String(form.get("title") || "").trim();
  const buildingId = String(form.get("buildingId") || "") || null;
  const floorId = String(form.get("floorId") || "") || null;
  const roomId = String(form.get("roomId") || "") || null;
  const file = form.get("file");

  if (!title || !(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Title and PDF/DWG file are required" }, { status: 400 });
  }

  // Enforce institutional scope for target building/room
  if (buildingId) {
    const b = await prisma.building.findUnique({ where: { id: buildingId }, select: { ownerScope: true, facultyId: true } });
    if (
      !b ||
      (user.role === "RECTORATE" ? b.ownerScope !== "RECTORATE" : b.facultyId !== user.facultyId)
    ) {
      return NextResponse.json({ error: "Forbidden: cross-faculty property target" }, { status: 403 });
    }
  }
  if (floorId) {
    const fl = await prisma.floor.findUnique({
      where: { id: floorId },
      include: { block: { include: { building: { select: { ownerScope: true, facultyId: true } } } } },
    });
    if (
      !fl ||
      (user.role === "RECTORATE"
        ? fl.block.building.ownerScope !== "RECTORATE"
        : fl.block.building.facultyId !== user.facultyId)
    ) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  }
  if (roomId) {
    const r = await prisma.room.findUnique({ where: { id: roomId }, select: { ownerScope: true, facultyId: true } });
    if (
      !r ||
      (user.role === "RECTORATE" ? r.ownerScope !== "RECTORATE" : r.facultyId !== user.facultyId)
    ) {
      return NextResponse.json({ error: "Forbidden: cross-faculty room target" }, { status: 403 });
    }
  }

  const ext = path.extname(file.name).toLowerCase();
  if (ext !== ".pdf" && ext !== ".dwg") {
    return NextResponse.json({ error: "Only PDF and DWG plan files are accepted" }, { status: 400 });
  }

  const saved = await saveUploadedFile("plans", file.name, Buffer.from(await file.arrayBuffer()));
  const fileType: PlanFileType = ext === ".dwg" ? "DWG" : "PDF";

  const plan = await prisma.propertyPlan.create({
    data: {
      title,
      buildingId,
      floorId,
      roomId,
      fileType,
      fileName: saved.fileName,
      storagePath: saved.storagePath,
      fileSize: saved.fileSize,
      uploadedById: user.id,
    },
  });

  return NextResponse.json({ plan }, { status: 201 });
}
