import { NextRequest, NextResponse } from "next/server";

/**
 * PROVISIONAL M6 External API Specification (AP-01 .. AP-04).
 * Organizers' official shared OpenAPI file was not supplied in the workspace;
 * this specification documents Patrex's provisional v2.0 contract accurately.
 */
export async function GET(req: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;

  const spec = {
    openapi: "3.0.3",
    "x-provisional": true,
    "x-provisional-notice":
      "PROVISIONAL CONTRACT: Official organizers' shared OpenAPI file for R2/R6/R13 was missing from workspace inputs. Routes match R13 v2.0 CDC AP-01..AP-04 provisionally.",
    info: {
      title: "Patrex (R13 v2.0) Integration API — PROVISIONAL",
      version: "2.0.0-provisional",
      description:
        "Provisional REST API for R2 (Emploi du temps) and R6 (Événements scientifiques): AP-01 rooms catalog, AP-02 availability checks (RG-02..RG-07), AP-03 idempotent single/series bookings & cancellation, R2 attendance import, and AP-04 unavailability webhooks.",
    },
    servers: [{ url: `${origin}/api/v1` }],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
          description: "Trusted API key issued to R2 or R6",
        },
      },
    },
    security: [{ ApiKeyAuth: [] }],
    paths: {
      "/rooms": {
        get: {
          summary: "AP-01 (Provisional): Search rooms catalog with nominal, max, and exam capacities",
          parameters: [
            { name: "facultyCode", in: "query", schema: { type: "string" } },
            { name: "type", in: "query", schema: { type: "string" } },
            { name: "minCapacity", in: "query", schema: { type: "integer" } },
            { name: "minExamCapacity", in: "query", schema: { type: "integer" } },
            { name: "wheelchairAccess", in: "query", schema: { type: "boolean" } },
          ],
          responses: { "200": { description: "Filtered catalog of active rooms" } },
        },
      },
      "/rooms/availability": {
        get: {
          summary: "AP-02 (Provisional): Check room availability evaluating RG-02..RG-07",
          parameters: [
            { name: "roomCodes", in: "query", schema: { type: "string" } },
            { name: "start", in: "query", required: true, schema: { type: "string", format: "date-time" } },
            { name: "end", in: "query", required: true, schema: { type: "string", format: "date-time" } },
          ],
          responses: {
            "200": {
              description: "Statuses AVAILABLE | BOOKED | MAINTENANCE | CLOSED | UNASSIGNED with ruleId",
            },
          },
        },
      },
      "/reservations": {
        post: {
          summary: "AP-03 (Provisional): Create a single reservation idempotently (R2/R6 exempt from manual 24h lead limit)",
          parameters: [{ name: "Idempotency-Key", in: "header", schema: { type: "string" } }],
          responses: {
            "201": { description: "Created or auto-confirmed (R2 published slot)" },
            "200": { description: "Idempotent replay returned without duplicate" },
            "400": { description: "Business rule rejection with explicit ruleId (RG-04..RG-07)" },
            "409": { description: "Overlap, blocking maintenance, or RG-02 assignment error + 3 alternatives" },
          },
        },
      },
      "/reservations/series": {
        post: {
          summary: "W4 / AP-03 (Provisional): R2 weekly recurring EDT booking",
          description:
            "Auto-confirms eligible free occurrences in published semester, skips holidays (RG-04) without rollback, and returns per-occurrence conflicts.",
          parameters: [{ name: "Idempotency-Key", in: "header", schema: { type: "string" } }],
          responses: { "201": { description: "Series result with booked[], skippedHolidays[], conflicts[]" } },
        },
      },
      "/reservations/{id}": {
        delete: {
          summary: "AP-03 (Provisional): Cancel external reservation by id or referenceCode",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Cancelled immediately releasing slot" } },
        },
      },
      "/attendance/import": {
        post: {
          summary: "RG-11 / CA-04 (Provisional): Import R2 attendance open/closed evidence",
          responses: { "200": { description: "Updated reservation usageStatus (USED/NOT_USED)" } },
        },
      },
      "/webhooks": {
        get: {
          summary: "AP-04 (Provisional): Inspect webhook unavailability dispatch history",
          responses: { "200": { description: "Webhook delivery logs" } },
        },
      },
    },
  };

  return NextResponse.json(spec);
}
