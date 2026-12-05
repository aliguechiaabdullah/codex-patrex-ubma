import { prisma } from "../prisma";
import type { PatrexRealtimeEvent } from "../events";
import { canAccessOrBookRoom, type UserScope } from "./scope";

/**
 * Filters real-time SSE events per subscriber scope so hidden rooms, tickets,
 * reservations, and notifications never leak across departments or faculties.
 */
export async function isRealtimeEventVisibleToScope(
  event: PatrexRealtimeEvent,
  scope: UserScope
): Promise<boolean> {
  const role = scope.role;
  if (role === "DEVELOPER") return false;

  if (event.type === "calendar.updated" || event.type === "settings.updated") {
    return true;
  }

  if (event.type === "notification.created") {
    return event.userId === scope.user.id;
  }

  // Students only receive public calendar refreshes & their own notification updates
  if (role === "STUDENT") {
    if (event.type === "maintenance.updated" && event.ticketId) {
      const tk = await prisma.maintenanceTicket.findUnique({
        where: { id: event.ticketId },
        select: { reporterId: true },
      });
      return tk?.reporterId === scope.user.id;
    }
    return false;
  }

  if (event.type === "inventory.moved") {
    if (role === "TEACHER" || role === "MAINTENANCE_AGENT") return false;
    if (!event.roomId) return false;
    const room = await prisma.room.findUnique({
      where: { id: event.roomId },
      select: { id: true, ownerScope: true, facultyId: true, responsibleUnitId: true, type: true },
    });
    if (!room) return false;
    const check = await canAccessOrBookRoom(scope, room);
    return check.allowed;
  }

  if (event.type === "maintenance.updated") {
    if (event.ticketId) {
      const tk = await prisma.maintenanceTicket.findUnique({
        where: { id: event.ticketId },
        select: {
          reporterId: true,
          assignedAgentId: true,
          room: { select: { id: true, ownerScope: true, facultyId: true, responsibleUnitId: true, type: true } },
        },
      });
      if (!tk) return false;
      if (role === "TEACHER") return tk.reporterId === scope.user.id;
      if (role === "MAINTENANCE_AGENT") return tk.assignedAgentId === scope.user.id;
      if (role === "RECTORATE") return tk.room.ownerScope === "RECTORATE" || tk.reporterId === scope.user.id;
      const check = await canAccessOrBookRoom(scope, tk.room);
      return check.allowed || tk.reporterId === scope.user.id;
    }
    return false;
  }

  if (event.type === "room.allocationUpdated") {
    if (role === "MAINTENANCE_AGENT" || role === "MAINTENANCE_MANAGER") return false;
    if (!event.roomId) return false;
    const room = await prisma.room.findUnique({
      where: { id: event.roomId },
      select: { id: true, ownerScope: true, facultyId: true, responsibleUnitId: true, type: true },
    });
    if (!room) return false;
    return (await canAccessOrBookRoom(scope, room)).allowed;
  }

  if (event.type === "reservation.created" || event.type === "reservation.updated") {
    if (role === "MAINTENANCE_AGENT" || role === "MAINTENANCE_MANAGER") return false;
    if (event.reservationId) {
      const res = await prisma.reservation.findUnique({
        where: { id: event.reservationId },
        select: {
          requesterId: true,
          room: { select: { id: true, ownerScope: true, facultyId: true, responsibleUnitId: true, type: true } },
        },
      });
      if (!res) return false;
      if (res.requesterId === scope.user.id) return true;
      if (role === "TEACHER") return false;
      return (await canAccessOrBookRoom(scope, res.room)).allowed;
    }
    return false;
  }

  return false;
}

export function sanitizeRealtimeEventPayload(event: PatrexRealtimeEvent): PatrexRealtimeEvent {
  // Never emit other users' userId over SSE payloads
  const out: PatrexRealtimeEvent = {
    type: event.type,
    timestamp: event.timestamp,
  };
  if (event.roomId) out.roomId = event.roomId;
  if (event.reservationId) out.reservationId = event.reservationId;
  if (event.ticketId) out.ticketId = event.ticketId;
  return out;
}
