import { EventEmitter } from "node:events";

export interface PatrexRealtimeEvent {
  type:
    | "reservation.created"
    | "reservation.updated"
    | "maintenance.updated"
    | "notification.created"
    | "settings.updated"
    | "room.allocationUpdated"
    | "inventory.moved"
    | "calendar.updated";
  roomId?: string;
  reservationId?: string;
  ticketId?: string;
  userId?: string;
  timestamp: string;
}

const globalForEvents = globalThis as unknown as {
  patrexEventBus?: EventEmitter;
};

export const patrexEvents: EventEmitter =
  globalForEvents.patrexEventBus ?? new EventEmitter();

patrexEvents.setMaxListeners(200);

if (process.env.NODE_ENV !== "production") {
  globalForEvents.patrexEventBus = patrexEvents;
}

export function emitPatrexEvent(event: Omit<PatrexRealtimeEvent, "timestamp">) {
  const payload: PatrexRealtimeEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };
  patrexEvents.emit("patrex", payload);
}
