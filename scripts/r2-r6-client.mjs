#!/usr/bin/env node

const BASE_URL = process.env.PATREX_URL || "http://localhost:3000";
const R2_KEY = process.env.PATREX_R2_KEY || "patrex-r2-timetable-dev-key-2026";
const R6_KEY = process.env.PATREX_R6_KEY || "patrex-r6-events-dev-key-2026";

function tomorrowDate() {
  const d = new Date(Date.now() + 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

async function main() {
  const date = tomorrowDate();
  const start = `${date}T14:00:00+01:00`;
  const end = `${date}T16:00:00+01:00`;

  console.log(`\n=== Patrex R2/R6 Integration Client (${BASE_URL}) ===`);

  // 1. Check availability for C1-102 (under maintenance) and A1-103
  const availRes = await fetch(
    `${BASE_URL}/api/v1/rooms/availability?roomCodes=C1-102,A1-103&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
    { headers: { "X-API-Key": R2_KEY } }
  );
  const availJson = await availRes.json();
  console.log("[1] GET /api/v1/rooms/availability =>", availRes.status);
  console.log(JSON.stringify(availJson, null, 2));

  // 2. Create reservation via R6 with Idempotency-Key
  const idemKey = `r6-client-${date}-amphi-b`;
  const payload = {
    roomCode: "AMPHI-B",
    startTime: `${date}T16:00:00+01:00`,
    endTime: `${date}T18:00:00+01:00`,
    purpose: "Colloque Scientifique IA (Client R6)",
    usageType: "EVENT",
    headcount: 100,
    requiredEquipment: ["projector"],
  };

  const first = await fetch(`${BASE_URL}/api/v1/reservations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": R6_KEY,
      "Idempotency-Key": idemKey,
    },
    body: JSON.stringify(payload),
  });
  const firstJson = await first.json();
  console.log("\n[2] POST /api/v1/reservations (1st call) =>", first.status);
  console.log(JSON.stringify(firstJson, null, 2));

  // 3. Retry identical request with same Idempotency-Key
  const retry = await fetch(`${BASE_URL}/api/v1/reservations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": R6_KEY,
      "Idempotency-Key": idemKey,
    },
    body: JSON.stringify(payload),
  });
  const retryJson = await retry.json();
  console.log("\n[3] POST /api/v1/reservations (idempotent retry) =>", retry.status);
  console.log(JSON.stringify(retryJson, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
