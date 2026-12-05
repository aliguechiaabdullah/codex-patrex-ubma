import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canManageProperty, canViewProperty } from "@/lib/permissions";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canViewProperty(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const isRectorate = user.role === "RECTORATE";
  const isMaintMgr = user.role === "MAINTENANCE_MANAGER";
  const facultyFilter = isRectorate
    ? { id: "__none__" }
    : user.facultyId
      ? { id: user.facultyId }
      : { id: "__none__" };

  const [universities, centralBuildings, plans, conditionReportsRaw] = await Promise.all([
    prisma.university.findMany({
      include: {
        faculties: {
          where: facultyFilter,
          include: {
            buildings: {
              orderBy: { code: "asc" },
              include: {
                plans: true,
                openingSchedules: { orderBy: { dayOfWeek: "asc" } },
                blocks: {
                  orderBy: { code: "asc" },
                  include: {
                    floors: {
                      orderBy: { levelNumber: "asc" },
                      include: {
                        plans: true,
                        rooms: {
                          orderBy: { code: "asc" },
                          include: {
                            responsibleUnit: {
                              select: { id: true, code: true, name: true, nameEn: true, nameAr: true },
                            },
                            plans: true,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    }),
    isRectorate
      ? prisma.building.findMany({
          where: { ownerScope: "RECTORATE" },
          include: {
            plans: true,
            openingSchedules: { orderBy: { dayOfWeek: "asc" } },
            blocks: {
              orderBy: { code: "asc" },
              include: {
                floors: {
                  orderBy: { levelNumber: "asc" },
                  include: {
                    plans: true,
                    rooms: { orderBy: { code: "asc" }, include: { plans: true } },
                  },
                },
              },
            },
          },
          orderBy: { code: "asc" },
        })
      : Promise.resolve([]),
    prisma.propertyPlan.findMany({
      where: isRectorate
        ? {
            OR: [
              { building: { ownerScope: "RECTORATE" } },
              { room: { ownerScope: "RECTORATE" } },
            ],
          }
        : {
            OR: [
              { building: { ownerScope: "FACULTY", facultyId: user.facultyId || "__none__" } },
              { room: { ownerScope: "FACULTY", facultyId: user.facultyId || "__none__" } },
            ],
          },
      include: {
        building: { select: { code: true, name: true } },
        room: { select: { code: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.conditionReport.findMany({
      where: isRectorate ? { facultyId: "__none__" } : { facultyId: user.facultyId || "__none__" },
      include: {
        faculty: { select: { name: true, code: true } },
        findings: {
          include: {
            building: { select: { code: true, name: true } },
            room: { select: { code: true, name: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { year: "desc" },
    }),
  ]);

  const sanitizedUniversities = isMaintMgr
    ? universities.map((u) => ({
        ...u,
        faculties: u.faculties.map((f) => ({
          ...f,
          buildings: f.buildings.map((b) => ({
            ...b,
            blocks: b.blocks.map((bl) => ({
              ...bl,
              floors: bl.floors.map((fl) => ({
                ...fl,
                rooms: fl.rooms.map((rm) => ({
                  ...rm,
                  estimatedValue: undefined,
                  hourlyRateDzd: undefined,
                })),
              })),
            })),
          })),
        })),
      }))
    : universities;

  return NextResponse.json({
    universities: sanitizedUniversities,
    centralBuildings,
    plans,
    conditionReports: conditionReportsRaw,
    canManage: canManageProperty(user),
  });
}
