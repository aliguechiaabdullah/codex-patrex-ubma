import { prisma } from "../prisma";
import {
  DEFAULT_TIMETABLE_SLOTS,
  getBreakSlots,
  getTeachingSlots,
  getTimetableEndBoundary,
  isExactTeachingSlot,
  isValidTimetableBlock,
  overlapsTimetableBreak,
  type TimetableGridSlot,
} from "../timetable-slots";

export async function ensureTimetableSlotsSeeded(): Promise<TimetableGridSlot[]> {
  const existing = await prisma.timetableSlot.findMany({
    where: { isActive: true },
    orderBy: { slotOrder: "asc" },
  });
  if (existing.length > 0) {
    return existing.map((s) => ({
      id: s.id,
      slotOrder: s.slotOrder,
      code: s.code,
      label: s.label,
      startTime: s.startTime,
      endTime: s.endTime,
      isBreak: s.isBreak,
      isActive: s.isActive,
    }));
  }

  await prisma.timetableSlot.createMany({
    data: DEFAULT_TIMETABLE_SLOTS.map((s) => ({
      id: s.id,
      slotOrder: s.slotOrder,
      code: s.code,
      label: s.label,
      startTime: s.startTime,
      endTime: s.endTime,
      isBreak: s.isBreak,
      isActive: s.isActive,
    })),
    skipDuplicates: true,
  });

  const seeded = await prisma.timetableSlot.findMany({
    where: { isActive: true },
    orderBy: { slotOrder: "asc" },
  });
  return seeded.map((s) => ({
    id: s.id,
    slotOrder: s.slotOrder,
    code: s.code,
    label: s.label,
    startTime: s.startTime,
    endTime: s.endTime,
    isBreak: s.isBreak,
    isActive: s.isActive,
  }));
}

export async function getTimetableGridConfig() {
  const slots = await ensureTimetableSlotsSeeded();
  const teachingSlots = getTeachingSlots(slots);
  const breakSlots = getBreakSlots(slots);
  const endBoundary = getTimetableEndBoundary(slots);
  return { slots, teachingSlots, breakSlots, endBoundary };
}

export interface TimetableValidationResult {
  ok: boolean;
  ruleId?: "RG-TIMETABLE-BREAK" | "RG-TIMETABLE-GRID";
  code?: string;
  reason?: string;
}

/**
 * Validates academic timetable sessions (REGULAR_CLASS & shared dept weekly timetable slots)
 * against the active database timetable configuration in Africa/Algiers.
 */
export async function validateAcademicTimetableInterval(params: {
  startTime: string;
  endTime: string;
  mode: "SINGLE_CLASS" | "SHARED_BLOCK";
  slots?: TimetableGridSlot[];
}): Promise<TimetableValidationResult> {
  const slots = params.slots ?? (await ensureTimetableSlotsSeeded());
  const brk = overlapsTimetableBreak(params.startTime, params.endTime, slots);
  if (brk) {
    return {
      ok: false,
      ruleId: "RG-TIMETABLE-BREAK",
      code: "TIMETABLE_BREAK_OVERLAP",
      reason: `RG-TIMETABLE-BREAK: Academic timetable sessions cannot fall inside or overlap the break (${brk.startTime}-${brk.endTime}).`,
    };
  }

  const teaching = getTeachingSlots(slots);
  const slotListText = teaching.map((s) => `${s.startTime}-${s.endTime}`).join(", ");
  const endBound = getTimetableEndBoundary(slots);

  if (params.mode === "SINGLE_CLASS") {
    if (!isExactTeachingSlot(params.startTime, params.endTime, slots)) {
      return {
        ok: false,
        ruleId: "RG-TIMETABLE-GRID",
        code: "INVALID_TIMETABLE_SLOT",
        reason: `RG-TIMETABLE-GRID: Class interval ${params.startTime}-${params.endTime} does not match an active timetable slot (${slotListText}; ends at ${endBound}).`,
      };
    }
    return { ok: true };
  }

  if (!isValidTimetableBlock(params.startTime, params.endTime, slots)) {
    return {
      ok: false,
      ruleId: "RG-TIMETABLE-GRID",
      code: "INVALID_TIMETABLE_SLOT",
      reason: `RG-TIMETABLE-GRID: Shared timetable assignment ${params.startTime}-${params.endTime} must align with consecutive fixed grid slots (${slotListText}; ends at ${endBound}).`,
    };
  }

  return { ok: true };
}
