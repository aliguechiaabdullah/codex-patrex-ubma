import { AllocationStatus, OwnerScope } from "@prisma/client";
import { prisma } from "../prisma";
import {
  canPrepareSemesterDraft,
  canPublishSemesterAllocation,
  type SessionUser,
} from "../permissions";
import { getAlgiersDateParts } from "./calendar";
import { createNotification } from "../notifications";
import { emitPatrexEvent } from "../events";
import { getTimetableGridConfig, validateAcademicTimetableInterval } from "./timetable-slots";

export interface ResolvedRoomManager {
  ok: boolean;
  ruleId?: "RG-02" | "RG-03";
  code?: string;
  reason?: string;
  kind: "DEPT_HEAD" | "FACULTY_ROOM_MANAGER" | "RECTORATE";
  unitId: string | null;
  facultyId: string | null;
  semesterId: string | null;
  allocationId: string | null;
  isPublishedAssigned: boolean;
}

/**
 * RG-02 + RG-03 Room Manager Resolution:
 * - RECTORATE central rooms: RECTORATE validates.
 * - FACULTY rooms: checks PUBLISHED SemesterRoomAllocation covering [start, end] (Africa/Algiers).
 *   - Shared amphi/room: resolves SharedAllocationSlot matching dayOfWeek + [startTime, endTime].
 *     - Rejects partial/cross-slot intervals (RG-02).
 *     - Uncovered slots route to FACULTY_ROOM_MANAGER (manual) or are rejected for R2 (RG-02).
 *   - Non-shared room: assignedUnitId -> DEPT_HEAD of that unit; null -> FACULTY_ROOM_MANAGER.
 * - R2 automatic API requests are strictly rejected if the room/slot is not assigned in a published semester (RG-02).
 */
export async function resolveEffectiveRoomManager(params: {
  roomId: string;
  facultyId: string | null;
  ownerScope: OwnerScope;
  responsibleUnitId: string | null;
  start: Date;
  end: Date;
  isApiClient?: boolean;
  systemCode?: "R2" | "R6";
}): Promise<ResolvedRoomManager> {
  if (params.ownerScope === "RECTORATE") {
    if (params.isApiClient && params.systemCode === "R2") {
      // Check if an explicit published semester assignment exists for R2, else R2 is restricted to assigned teaching rooms
      return {
        ok: false,
        ruleId: "RG-02",
        code: "R2_UNASSIGNED_CENTRAL_ROOM",
        reason: "RG-02: Central Rectorate rooms are not assigned to a department semester timetable for R2 EDT import.",
        kind: "RECTORATE",
        unitId: null,
        facultyId: null,
        semesterId: null,
        allocationId: null,
        isPublishedAssigned: false,
      };
    }
    return {
      ok: true,
      kind: "RECTORATE",
      unitId: null,
      facultyId: null,
      semesterId: null,
      allocationId: null,
      isPublishedAssigned: false,
    };
  }

  const startParts = getAlgiersDateParts(params.start);
  const endParts = getAlgiersDateParts(params.end);

  const publishedAllocations = await prisma.semesterRoomAllocation.findMany({
    where: {
      roomId: params.roomId,
      status: AllocationStatus.PUBLISHED,
      semester: { status: "PUBLISHED" },
    },
    include: {
      semester: true,
      sharedSlots: true,
    },
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
  });

  const matchingAllocation = publishedAllocations.find((alloc) => {
    const semStart = getAlgiersDateParts(alloc.semester.startDate).dateStr;
    const semEnd = getAlgiersDateParts(alloc.semester.endDate).dateStr;
    return startParts.dateStr >= semStart && endParts.dateStr <= semEnd;
  });

  if (matchingAllocation) {
    if (matchingAllocation.isShared) {
      const daySlots = matchingAllocation.sharedSlots.filter(
        (s) => s.dayOfWeek === startParts.dayOfWeek
      );

      const overlappingSlots = daySlots.filter(
        (s) => startParts.timeStr < s.endTime && endParts.timeStr > s.startTime
      );

      if (overlappingSlots.length === 0) {
        if (params.isApiClient && params.systemCode === "R2") {
          return {
            ok: false,
            ruleId: "RG-02",
            code: "R2_UNASSIGNED_SLOT",
            reason: `RG-02: No published shared slot covers ${startParts.timeStr}-${endParts.timeStr} for R2 EDT booking.`,
            kind: "FACULTY_ROOM_MANAGER",
            unitId: null,
            facultyId: params.facultyId,
            semesterId: matchingAllocation.semesterId,
            allocationId: matchingAllocation.id,
            isPublishedAssigned: false,
          };
        }
        return {
          ok: true,
          kind: "FACULTY_ROOM_MANAGER",
          unitId: null,
          facultyId: params.facultyId,
          semesterId: matchingAllocation.semesterId,
          allocationId: matchingAllocation.id,
          isPublishedAssigned: false,
        };
      }

      if (overlappingSlots.length > 1) {
        return {
          ok: false,
          ruleId: "RG-02",
          code: "CROSS_SHARED_SLOT_FORBIDDEN",
          reason: `RG-02: Interval ${startParts.timeStr}-${endParts.timeStr} crosses multiple shared department slots.`,
          kind: "FACULTY_ROOM_MANAGER",
          unitId: null,
          facultyId: params.facultyId,
          semesterId: matchingAllocation.semesterId,
          allocationId: matchingAllocation.id,
          isPublishedAssigned: false,
        };
      }

      const slot = overlappingSlots[0];
      const fullyContained =
        startParts.timeStr >= slot.startTime && endParts.timeStr <= slot.endTime;

      if (!fullyContained) {
        return {
          ok: false,
          ruleId: "RG-02",
          code: "PARTIAL_SHARED_SLOT_FORBIDDEN",
          reason: `RG-02: Interval ${startParts.timeStr}-${endParts.timeStr} extends outside shared slot ${slot.startTime}-${slot.endTime}.`,
          kind: "FACULTY_ROOM_MANAGER",
          unitId: slot.unitId,
          facultyId: params.facultyId,
          semesterId: matchingAllocation.semesterId,
          allocationId: matchingAllocation.id,
          isPublishedAssigned: false,
        };
      }

      return {
        ok: true,
        kind: "DEPT_HEAD",
        unitId: slot.unitId,
        facultyId: params.facultyId,
        semesterId: matchingAllocation.semesterId,
        allocationId: matchingAllocation.id,
        isPublishedAssigned: true,
      };
    }

    if (matchingAllocation.assignedUnitId) {
      return {
        ok: true,
        kind: "DEPT_HEAD",
        unitId: matchingAllocation.assignedUnitId,
        facultyId: params.facultyId,
        semesterId: matchingAllocation.semesterId,
        allocationId: matchingAllocation.id,
        isPublishedAssigned: true,
      };
    }

    if (params.isApiClient && params.systemCode === "R2") {
      return {
        ok: false,
        ruleId: "RG-02",
        code: "R2_UNASSIGNED_ROOM",
        reason: "RG-02: Room is unassigned in the active published semester and cannot accept R2 EDT reservations.",
        kind: "FACULTY_ROOM_MANAGER",
        unitId: null,
        facultyId: params.facultyId,
        semesterId: matchingAllocation.semesterId,
        allocationId: matchingAllocation.id,
        isPublishedAssigned: false,
      };
    }

    return {
      ok: true,
      kind: "FACULTY_ROOM_MANAGER",
      unitId: null,
      facultyId: params.facultyId,
      semesterId: matchingAllocation.semesterId,
      allocationId: matchingAllocation.id,
      isPublishedAssigned: false,
    };
  }

  // Outside a published semester allocation record:
  if (params.isApiClient && params.systemCode === "R2") {
    return {
      ok: false,
      ruleId: "RG-02",
      code: "R2_NO_PUBLISHED_ALLOCATION",
      reason: "RG-02: No published semester room allocation covers this date for R2 EDT booking.",
      kind: "FACULTY_ROOM_MANAGER",
      unitId: null,
      facultyId: params.facultyId,
      semesterId: null,
      allocationId: null,
      isPublishedAssigned: false,
    };
  }

  if (params.responsibleUnitId) {
    return {
      ok: true,
      kind: "DEPT_HEAD",
      unitId: params.responsibleUnitId,
      facultyId: params.facultyId,
      semesterId: null,
      allocationId: null,
      isPublishedAssigned: false,
    };
  }

  return {
    ok: true,
    kind: "FACULTY_ROOM_MANAGER",
    unitId: null,
    facultyId: params.facultyId,
    semesterId: null,
    allocationId: null,
    isPublishedAssigned: false,
  };
}

export async function listSemesterAllocations(params: {
  semesterId?: string;
  facultyId?: string;
}) {
  const { slots: timetableSlots } = await getTimetableGridConfig();

  const semesters = await prisma.academicSemester.findMany({
    orderBy: [{ startDate: "desc" }],
  });

  const activeSemesterId =
    params.semesterId ||
    semesters.find((s) => s.status === "PUBLISHED")?.id ||
    semesters[0]?.id;

  if (!activeSemesterId) {
    return { semesters: [], activeSemester: null, allocations: [], timetableSlots };
  }

  const activeSemester = semesters.find((s) => s.id === activeSemesterId) ?? null;

  const allocations = await prisma.semesterRoomAllocation.findMany({
    where: {
      semesterId: activeSemesterId,
      room: {
        ownerScope: "FACULTY",
        ...(params.facultyId ? { facultyId: params.facultyId } : {}),
      },
    },
    include: {
      room: {
        select: {
          id: true,
          code: true,
          name: true,
          nameEn: true,
          nameAr: true,
          type: true,
          facultyId: true,
          normalCapacity: true,
          examCapacity: true,
          responsibleUnitId: true,
          building: { select: { id: true, code: true, name: true } },
        },
      },
      assignedUnit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true, type: true } },
      preparedBy: { select: { id: true, fullName: true } },
      validatedBy: { select: { id: true, fullName: true } },
      sharedSlots: {
        include: {
          unit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
        },
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      },
    },
    orderBy: { room: { code: "asc" } },
  });

  return { semesters, activeSemester, allocations, timetableSlots };
}

export async function upsertDraftAllocation(
  actor: SessionUser,
  input: {
    semesterId: string;
    roomId: string;
    assignedUnitId: string | null;
    isShared: boolean;
    sharedSlots?: Array<{
      unitId: string;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
    }>;
    notes?: string;
  }
) {
  const [semester, room] = await Promise.all([
    prisma.academicSemester.findUnique({ where: { id: input.semesterId } }),
    prisma.room.findUnique({ where: { id: input.roomId } }),
  ]);

  if (!semester) return { ok: false as const, status: 404, message: "Semester not found." };
  if (!room) return { ok: false as const, status: 404, message: "Room not found." };
  if (room.ownerScope === "RECTORATE" || !room.facultyId) {
    return {
      ok: false as const,
      status: 400,
      message: "RG-01/RG-02: Central Rectorate rooms are not allocated to a faculty department semester.",
    };
  }
  if (!canPrepareSemesterDraft(actor, room.facultyId)) {
    return { ok: false as const, status: 403, message: "Forbidden for this faculty." };
  }

  const slots = input.isShared ? input.sharedSlots ?? [] : [];
  if (input.isShared) {
    if (input.assignedUnitId) {
      return {
        ok: false as const,
        status: 400,
        message: "RG-02: Shared allocations cannot have a single exclusive assignedUnitId.",
      };
    }

    const [buildingScheds, sysSettings, gridConfig] = await Promise.all([
      prisma.buildingOpeningSchedule.findMany({ where: { buildingId: room.buildingId } }),
      prisma.systemSettings.findUnique({ where: { id: 1 } }),
      getTimetableGridConfig(),
    ]);
    const schedByDow = new Map(buildingScheds.map((bs) => [bs.dayOfWeek, bs]));
    const defaultOpen = sysSettings?.openingHour ?? "07:30";
    const defaultClose = sysSettings?.closingHour ?? "18:30";
    const defaultClosedDays = sysSettings?.closedDays ?? [5, 6];

    // Check slot validity, building opening hours (RG-05), break (RG-TIMETABLE-BREAK), fixed grid (RG-TIMETABLE-GRID), and non-overlap
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (s.startTime >= s.endTime) {
        return { ok: false as const, status: 400, message: "Invalid shared slot time interval." };
      }
      const bSched = schedByDow.get(s.dayOfWeek);
      const isClosedDay = bSched ? bSched.isClosed : defaultClosedDays.includes(s.dayOfWeek);
      if (isClosedDay || s.dayOfWeek === 5 || s.dayOfWeek === 6) {
        return {
          ok: false as const,
          status: 400,
          message: "RG-05: Shared slots cannot be scheduled on a closed building day (Friday/Saturday).",
        };
      }
      const openTime = bSched?.openTime ?? defaultOpen;
      const closeTime = bSched?.closeTime ?? defaultClose;
      if (s.startTime < openTime || s.endTime > closeTime) {
        return {
          ok: false as const,
          status: 400,
          message: `RG-05: Shared slot ${s.startTime}-${s.endTime} falls outside building opening schedule (${openTime}-${closeTime}).`,
        };
      }
      const gridCheck = await validateAcademicTimetableInterval({
        startTime: s.startTime,
        endTime: s.endTime,
        mode: "SHARED_BLOCK",
        slots: gridConfig.slots,
      });
      if (!gridCheck.ok) {
        return {
          ok: false as const,
          status: 400,
          message: gridCheck.reason!,
        };
      }
      for (let j = i + 1; j < slots.length; j++) {
        const o = slots[j];
        if (s.dayOfWeek === o.dayOfWeek && s.startTime < o.endTime && s.endTime > o.startTime) {
          return {
            ok: false as const,
            status: 409,
            message: `RG-02: Overlapping shared slots on day ${s.dayOfWeek} (${s.startTime}-${s.endTime} vs ${o.startTime}-${o.endTime}).`,
          };
        }
      }
    }

    const unitIds = Array.from(new Set(slots.map((s) => s.unitId)));
    if (unitIds.length > 0) {
      const units = await prisma.organizationalUnit.findMany({ where: { id: { in: unitIds } } });
      if (
        units.length !== unitIds.length ||
        units.some((u) => u.facultyId !== room.facultyId || u.type !== "DEPARTMENT")
      ) {
        return {
          ok: false as const,
          status: 400,
          message: "RG-02: All shared slot units must be departments within the room's faculty.",
        };
      }
    }
  } else if (input.assignedUnitId) {
    const unit = await prisma.organizationalUnit.findUnique({ where: { id: input.assignedUnitId } });
    if (!unit || unit.facultyId !== room.facultyId || unit.type !== "DEPARTMENT") {
      return {
        ok: false as const,
        status: 400,
        message: "RG-02: Assigned unit must be a department within the room's faculty.",
      };
    }
  }

  const saved = await prisma.$transaction(async (tx) => {
    const allocation = await tx.semesterRoomAllocation.upsert({
      where: { semesterId_roomId: { semesterId: input.semesterId, roomId: input.roomId } },
      update: {
        assignedUnitId: input.isShared ? null : input.assignedUnitId,
        isShared: input.isShared,
        status: AllocationStatus.DRAFT,
        preparedById: actor.id,
        validatedById: null,
        publishedAt: null,
        notes: input.notes ?? null,
      },
      create: {
        semesterId: input.semesterId,
        roomId: input.roomId,
        assignedUnitId: input.isShared ? null : input.assignedUnitId,
        isShared: input.isShared,
        status: AllocationStatus.DRAFT,
        preparedById: actor.id,
        notes: input.notes ?? null,
      },
    });

    await tx.sharedAllocationSlot.deleteMany({ where: { allocationId: allocation.id } });
    if (slots.length > 0) {
      await tx.sharedAllocationSlot.createMany({
        data: slots.map((s) => ({
          allocationId: allocation.id,
          semesterId: input.semesterId,
          roomId: input.roomId,
          unitId: s.unitId,
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
        })),
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "SEMESTER_ALLOCATION_DRAFT_SAVED",
        entityType: "SemesterRoomAllocation",
        entityId: allocation.id,
        details: {
          semesterId: input.semesterId,
          roomId: input.roomId,
          roomCode: room.code,
          isShared: input.isShared,
          assignedUnitId: input.isShared ? null : input.assignedUnitId,
          sharedSlotsCount: slots.length,
        },
      },
    });

    return tx.semesterRoomAllocation.findUnique({
      where: { id: allocation.id },
      include: {
        room: { select: { id: true, code: true, name: true } },
        assignedUnit: { select: { id: true, code: true, name: true } },
        sharedSlots: {
          include: { unit: { select: { id: true, code: true, name: true } } },
        },
      },
    });
  });

  emitPatrexEvent({ type: "room.allocationUpdated", roomId: input.roomId });
  return { ok: true as const, status: 200, allocation: saved };
}

export async function copyPreviousSemesterAllocations(
  actor: SessionUser,
  input: { fromSemesterId: string; toSemesterId: string; facultyId: string }
) {
  if (!canPrepareSemesterDraft(actor, input.facultyId)) {
    return { ok: false as const, status: 403, message: "Forbidden for this faculty." };
  }
  if (input.fromSemesterId === input.toSemesterId) {
    return { ok: false as const, status: 400, message: "Source and target semesters must differ." };
  }

  const [fromSem, toSem] = await Promise.all([
    prisma.academicSemester.findUnique({ where: { id: input.fromSemesterId } }),
    prisma.academicSemester.findUnique({ where: { id: input.toSemesterId } }),
  ]);
  if (!fromSem || !toSem) {
    return { ok: false as const, status: 404, message: "Semester not found." };
  }

  const sourceAllocs = await prisma.semesterRoomAllocation.findMany({
    where: {
      semesterId: input.fromSemesterId,
      room: { facultyId: input.facultyId, ownerScope: "FACULTY" },
    },
    include: { sharedSlots: true },
  });

  let copiedCount = 0;
  await prisma.$transaction(async (tx) => {
    for (const src of sourceAllocs) {
      const target = await tx.semesterRoomAllocation.upsert({
        where: { semesterId_roomId: { semesterId: input.toSemesterId, roomId: src.roomId } },
        update: {
          assignedUnitId: src.assignedUnitId,
          isShared: src.isShared,
          status: AllocationStatus.DRAFT,
          preparedById: actor.id,
          validatedById: null,
          publishedAt: null,
          notes: src.notes,
        },
        create: {
          semesterId: input.toSemesterId,
          roomId: src.roomId,
          assignedUnitId: src.assignedUnitId,
          isShared: src.isShared,
          status: AllocationStatus.DRAFT,
          preparedById: actor.id,
          notes: src.notes,
        },
      });

      await tx.sharedAllocationSlot.deleteMany({ where: { allocationId: target.id } });
      if (src.sharedSlots.length > 0) {
        await tx.sharedAllocationSlot.createMany({
          data: src.sharedSlots.map((slot) => ({
            allocationId: target.id,
            semesterId: input.toSemesterId,
            roomId: src.roomId,
            unitId: slot.unitId,
            dayOfWeek: slot.dayOfWeek,
            startTime: slot.startTime,
            endTime: slot.endTime,
          })),
        });
      }
      copiedCount++;
    }

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "SEMESTER_ALLOCATIONS_COPIED",
        entityType: "AcademicSemester",
        entityId: input.toSemesterId,
        details: {
          fromSemesterId: input.fromSemesterId,
          toSemesterId: input.toSemesterId,
          facultyId: input.facultyId,
          copiedCount,
        },
      },
    });
  });

  emitPatrexEvent({ type: "room.allocationUpdated" });
  return { ok: true as const, status: 200, copiedCount };
}

/**
 * Impact analysis preview (M2 / W1) before N2 publishes draft semester allocations.
 */
export async function previewPublishConflicts(params: {
  semesterId: string;
  facultyId: string;
}) {
  const semester = await prisma.academicSemester.findUnique({ where: { id: params.semesterId } });
  if (!semester) return { ok: false as const, status: 404, message: "Semester not found." };

  const drafts = await prisma.semesterRoomAllocation.findMany({
    where: {
      semesterId: params.semesterId,
      room: { facultyId: params.facultyId, ownerScope: "FACULTY" },
    },
    include: {
      room: {
        select: {
          id: true,
          code: true,
          name: true,
          responsibleUnitId: true,
        },
      },
      assignedUnit: { select: { id: true, code: true, name: true } },
    },
  });

  const changedRooms = drafts.filter((d) => {
    const nextUnit = d.isShared ? null : d.assignedUnitId;
    return d.room.responsibleUnitId !== nextUnit;
  });

  const existingBookings =
    drafts.length > 0
      ? await prisma.reservation.findMany({
          where: {
            roomId: { in: drafts.map((d) => d.roomId) },
            status: { in: ["REQUESTED", "CONFIRMED"] },
            startTime: { gte: semester.startDate, lte: semester.endDate },
          },
          select: {
            id: true,
            referenceCode: true,
            roomId: true,
            status: true,
            startTime: true,
            endTime: true,
            requester: { select: { fullName: true } },
          },
        })
      : [];

  return {
    ok: true as const,
    status: 200,
    totalDrafts: drafts.filter((d) => d.status === "DRAFT").length,
    totalAllocations: drafts.length,
    changedRoomsCount: changedRooms.length,
    impactedBookingsCount: existingBookings.length,
    conflicts: existingBookings.slice(0, 50),
  };
}

/**
 * Validates and publishes all semester room allocations for a faculty (strictly FACULTY N2).
 */
export async function publishSemesterAllocations(
  actor: SessionUser,
  input: { semesterId: string; facultyId: string; reason?: string }
) {
  if (!canPublishSemesterAllocation(actor, input.facultyId)) {
    return {
      ok: false as const,
      status: 403,
      message: "RG-02: Only Faculty N2 of this faculty can validate and publish semester allocations.",
    };
  }

  const semester = await prisma.academicSemester.findUnique({ where: { id: input.semesterId } });
  if (!semester) return { ok: false as const, status: 404, message: "Semester not found." };

  const now = new Date();
  const unitIdsToNotify = new Set<string>();
  let publishedCount = 0;

  await prisma.$transaction(async (tx) => {
    const allocations = await tx.semesterRoomAllocation.findMany({
      where: {
        semesterId: input.semesterId,
        room: { facultyId: input.facultyId, ownerScope: "FACULTY" },
      },
      include: { room: true, sharedSlots: true },
    });

    for (const alloc of allocations) {
      await tx.semesterRoomAllocation.update({
        where: { id: alloc.id },
        data: {
          status: AllocationStatus.PUBLISHED,
          validatedById: actor.id,
          publishedAt: now,
        },
      });

      const nextRoomUnitId = alloc.isShared ? null : alloc.assignedUnitId;
      if (alloc.room.responsibleUnitId !== nextRoomUnitId) {
        await tx.room.update({
          where: { id: alloc.roomId },
          data: { responsibleUnitId: nextRoomUnitId },
        });
        await tx.roomAllocationHistory.create({
          data: {
            roomId: alloc.roomId,
            fromUnitId: alloc.room.responsibleUnitId,
            toUnitId: nextRoomUnitId,
            actorId: actor.id,
            reason:
              input.reason?.trim() ||
              `Semester ${semester.code} published${alloc.isShared ? " (shared amphitheater)" : ""}`,
          },
        });
      }

      if (alloc.assignedUnitId) unitIdsToNotify.add(alloc.assignedUnitId);
      for (const s of alloc.sharedSlots) unitIdsToNotify.add(s.unitId);
      publishedCount++;
    }

    if (semester.status !== "PUBLISHED") {
      await tx.academicSemester.update({
        where: { id: semester.id },
        data: { status: "PUBLISHED" },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "SEMESTER_ALLOCATIONS_PUBLISHED",
        entityType: "AcademicSemester",
        entityId: semester.id,
        details: {
          facultyId: input.facultyId,
          semesterCode: semester.code,
          publishedCount,
          reason: input.reason ?? null,
        },
      },
    });
  });

  if (unitIdsToNotify.size > 0) {
    const deptHeads = await prisma.user.findMany({
      where: {
        role: "DEPT_HEAD",
        unitId: { in: Array.from(unitIdsToNotify) },
        isActive: true,
      },
      select: { id: true },
    });

    await Promise.all(
      deptHeads.map((dh) =>
        createNotification({
          userId: dh.id,
          type: "SEMESTER_ALLOCATIONS_PUBLISHED",
          titleFr: `Affectations publiées (${semester.code})`,
          titleEn: `Semester allocations published (${semester.code})`,
          titleAr: `نشر توزيعات السداسي (${semester.code})`,
          bodyFr: `Les affectations semestrielles de votre département ont été validées et publiées.`,
          bodyEn: `Your department's semester room allocations have been validated and published.`,
          bodyAr: `تم اعتماد ونشر توزيعات القاعات لقسمكم لهذا السداسي.`,
          linkUrl: `/allocations?semesterId=${semester.id}`,
        })
      )
    );
  }

  emitPatrexEvent({ type: "room.allocationUpdated" });
  return { ok: true as const, status: 200, publishedCount, semesterId: semester.id };
}
