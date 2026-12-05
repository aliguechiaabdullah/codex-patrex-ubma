export const CAMPUS_TIMEZONE_ID = "Africa/Algiers";

export interface TimetableGridSlot {
  id: string;
  slotOrder: number;
  code: string;
  label: string;
  startTime: string;
  endTime: string;
  isBreak: boolean;
  isActive: boolean;
}

/**
 * Fallback canonical seed matching the `timetable_slots` database table.
 * All dynamic server checks query `timetable_slots`; client UI receives `timetableSlots`
 * in API responses and falls back to this single source of truth only while loading.
 */
export const DEFAULT_TIMETABLE_SLOTS: TimetableGridSlot[] = [
  { id: "tt-slot-1", slotOrder: 1, code: "S1", label: "Créneau 1 (08:00-09:30)", startTime: "08:00", endTime: "09:30", isBreak: false, isActive: true },
  { id: "tt-slot-2", slotOrder: 2, code: "S2", label: "Créneau 2 (09:30-11:00)", startTime: "09:30", endTime: "11:00", isBreak: false, isActive: true },
  { id: "tt-slot-3", slotOrder: 3, code: "S3", label: "Créneau 3 (11:00-12:30)", startTime: "11:00", endTime: "12:30", isBreak: false, isActive: true },
  { id: "tt-break-1", slotOrder: 4, code: "BREAK", label: "Pause (12:30-13:00)", startTime: "12:30", endTime: "13:00", isBreak: true, isActive: true },
  { id: "tt-slot-4", slotOrder: 5, code: "S4", label: "Créneau 4 (13:00-14:30)", startTime: "13:00", endTime: "14:30", isBreak: false, isActive: true },
  { id: "tt-slot-5", slotOrder: 6, code: "S5", label: "Créneau 5 (14:30-16:00)", startTime: "14:30", endTime: "16:00", isBreak: false, isActive: true },
  { id: "tt-slot-6", slotOrder: 7, code: "S6", label: "Créneau 6 (16:00-17:30)", startTime: "16:00", endTime: "17:30", isBreak: false, isActive: true },
];

export function getTeachingSlots(slots: TimetableGridSlot[] = DEFAULT_TIMETABLE_SLOTS): TimetableGridSlot[] {
  return slots.filter((s) => s.isActive && !s.isBreak).sort((a, b) => a.slotOrder - b.slotOrder);
}

export function getBreakSlots(slots: TimetableGridSlot[] = DEFAULT_TIMETABLE_SLOTS): TimetableGridSlot[] {
  return slots.filter((s) => s.isActive && s.isBreak).sort((a, b) => a.slotOrder - b.slotOrder);
}

export function getTimetableEndBoundary(slots: TimetableGridSlot[] = DEFAULT_TIMETABLE_SLOTS): string {
  const teaching = getTeachingSlots(slots);
  return teaching.length > 0 ? teaching[teaching.length - 1].endTime : "17:30";
}

export function overlapsTimetableBreak(
  startTime: string,
  endTime: string,
  slots: TimetableGridSlot[] = DEFAULT_TIMETABLE_SLOTS
): TimetableGridSlot | null {
  const breaks = getBreakSlots(slots);
  for (const brk of breaks) {
    if (startTime < brk.endTime && endTime > brk.startTime) {
      return brk;
    }
  }
  return null;
}

/**
 * Checks whether `[startTime, endTime]` matches one exact teaching slot (e.g., 08:00-09:30).
 */
export function isExactTeachingSlot(
  startTime: string,
  endTime: string,
  slots: TimetableGridSlot[] = DEFAULT_TIMETABLE_SLOTS
): boolean {
  const teaching = getTeachingSlots(slots);
  return teaching.some((s) => s.startTime === startTime && s.endTime === endTime);
}

/**
 * Checks whether `[startTime, endTime]` is a contiguous block of >= 1 active teaching slots
 * on the same side of any break (e.g., 08:00-09:30 or shared block 08:00-12:30 or 13:00-17:30).
 */
export function isValidTimetableBlock(
  startTime: string,
  endTime: string,
  slots: TimetableGridSlot[] = DEFAULT_TIMETABLE_SLOTS
): boolean {
  if (startTime >= endTime) return false;
  if (overlapsTimetableBreak(startTime, endTime, slots)) return false;

  const teaching = getTeachingSlots(slots);
  const startIdx = teaching.findIndex((s) => s.startTime === startTime);
  if (startIdx === -1) return false;

  let cursor = teaching[startIdx].endTime;
  for (let i = startIdx + 1; i < teaching.length; i++) {
    if (cursor === endTime) return true;
    if (teaching[i].startTime !== cursor) break;
    cursor = teaching[i].endTime;
  }
  return cursor === endTime;
}

/**
 * Unambiguous dd/mm/yyyy date formatting in Africa/Algiers (avoids US mm/dd conversion bugs).
 */
export function formatDateDDMMYYYY(input: Date | string): string {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const [y, m, d] = input.split("-");
    return `${d}/${m}/${y}`;
  }
  const dt = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(dt.getTime())) return String(input);
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: CAMPUS_TIMEZONE_ID,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dt);
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Computes exact day of week (0 = Sun .. 6 = Sat) for a YYYY-MM-DD or Date in Africa/Algiers.
 */
export function getWeekdayIndexAlgiers(input: Date | string): number {
  const dateKey =
    typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input)
      ? input
      : new Intl.DateTimeFormat("en-CA", {
          timeZone: CAMPUS_TIMEZONE_ID,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(typeof input === "string" ? new Date(input) : input);
  return new Date(`${dateKey}T12:00:00Z`).getUTCDay();
}
