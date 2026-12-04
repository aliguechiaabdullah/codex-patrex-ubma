import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;

  const spec = {
    openapi: "3.0.3",
    info: {
      title: "Patrex (R13) Integration API — R2 Timetable & R6 Scientific Events",
      version: "1.0.0",
      description:
        "Versioned REST API for checking university room availability and creating idempotent reservations using Patrex's conflict, priority, and maintenance rules.",
    },
    servers: [{ url: `${origin}/api/v1` }],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
          description: "Integration credential issued to R2 (Timetable) or R6 (Scientific Events)",
        },
      },
      schemas: {
        AvailabilityRoomResult: {
          type: "object",
          properties: {
            roomId: { type: "string" },
            roomCode: { type: "string" },
            roomName: { type: "string" },
            status: { type: "string", enum: ["AVAILABLE", "BOOKED", "MAINTENANCE"] },
            capacity: { type: "integer" },
            facilities: { type: "array", items: { type: "string" } },
            details: { type: "object", nullable: true },
          },
        },
        CreateReservationRequest: {
          type: "object",
          required: ["roomCode", "startTime", "endTime", "purpose", "usageType", "headcount"],
          properties: {
            roomCode: { type: "string", example: "AMPHI-A" },
            roomId: { type: "string" },
            startTime: { type: "string", format: "date-time" },
            endTime: { type: "string", format: "date-time" },
            purpose: { type: "string", example: "Cours Algorithmique L2 (R2 Sync)" },
            usageType: {
              type: "string",
              enum: ["REGULAR_CLASS", "EXAM", "EVENT", "MEETING", "FREE_USE", "EXTERNAL_RENTAL"],
            },
            headcount: { type: "integer", minimum: 1 },
            requiredEquipment: { type: "array", items: { type: "string" } },
            idempotencyKey: { type: "string" },
          },
        },
      },
    },
    security: [{ ApiKeyAuth: [] }],
    paths: {
      "/rooms/availability": {
        get: {
          summary: "Check room availability for one or more rooms over [start, end)",
          parameters: [
            {
              name: "roomCodes",
              in: "query",
              required: false,
              schema: { type: "string" },
              description: "Comma-separated room codes (e.g. AMPHI-A,TD-101). Omit to check all rooms.",
            },
            {
              name: "start",
              in: "query",
              required: true,
              schema: { type: "string", format: "date-time" },
            },
            {
              name: "end",
              in: "query",
              required: true,
              schema: { type: "string", format: "date-time" },
            },
          ],
          responses: {
            "200": {
              description: "Availability status per room (AVAILABLE, BOOKED, or MAINTENANCE)",
            },
            "401": { description: "Missing or invalid API key" },
          },
        },
      },
      "/reservations": {
        post: {
          summary: "Create a reservation idempotently from R2 or R6",
          parameters: [
            {
              name: "Idempotency-Key",
              in: "header",
              required: false,
              schema: { type: "string" },
              description: "Unique request key to guarantee idempotent retries",
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CreateReservationRequest" },
              },
            },
          },
          responses: {
            "201": { description: "Reservation created (or arbitration started)" },
            "200": { description: "Idempotent replay returned existing reservation" },
            "409": { description: "Slot conflict or maintenance overlap with compatible alternatives" },
            "401": { description: "Missing or invalid API key" },
          },
        },
      },
    },
  };

  return NextResponse.json(spec);
}
