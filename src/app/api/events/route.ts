import { NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { patrexEvents, type PatrexRealtimeEvent } from "@/lib/events";
import {
  isRealtimeEventVisibleToScope,
  PRIVATE_NO_STORE_HEADERS,
  resolveUserScope,
  sanitizeRealtimeEventPayload,
} from "@/lib/policy";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const scope = await resolveUserScope(user);
  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;
  let closed = false;

  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          closed = true;
        }
      };

      send("connected", { ok: true, userId: user.id, timestamp: new Date().toISOString() });

      const handler = (payload: PatrexRealtimeEvent) => {
        void (async () => {
          if (closed) return;
          const visible = await isRealtimeEventVisibleToScope(payload, scope);
          if (!visible || closed) return;
          send("update", sanitizeRealtimeEventPayload(payload));
        })();
      };

      patrexEvents.on("patrex", handler);

      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: ping ${Date.now()}\n\n`));
        } catch {
          closed = true;
          clearInterval(heartbeat);
        }
      }, 15000);

      cleanup = () => {
        closed = true;
        clearInterval(heartbeat);
        patrexEvents.off("patrex", handler);
      };

      req.signal.addEventListener("abort", () => {
        if (cleanup) cleanup();
      });
    },
    cancel() {
      if (cleanup) cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      ...PRIVATE_NO_STORE_HEADERS,
      Connection: "keep-alive",
    },
  });
}
