#!/usr/bin/env node
/**
 * Patrex (R13 v2.0) External Integration Demo CLI (R2 & R6 Clients)
 * Calls the PROVISIONAL M6 endpoints (AP-01, AP-02, AP-03 single/series/cancel).
 * Usage: node scripts/r2-r6-client.mjs [--base http://127.0.0.1:3000]
 */
const base = process.argv.includes("--base")
  ? process.argv[process.argv.indexOf("--base") + 1]
  : "http://127.0.0.1:3000";

const R2_KEY = process.env.R2_API_KEY || "patrex-r2-dev-key-2026";
const R6_KEY = process.env.R6_API_KEY || "patrex-r6-dev-key-2026";

async function callApi(path, opts = {}) {
  const res = await fetch(`${base}${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function main() {
  console.log(`\n=== UBMA Patrex v2.0 External Client Demo (${base}) ===`);

  // 1. AP-01 Rooms catalog
  const catalog = await callApi(`/api/v1/rooms?minExamCapacity=20`, {
    headers: { "X-API-Key": R2_KEY },
  });
  console.log(`1) AP-01 Rooms Catalog: HTTP ${catalog.status} | count=${catalog.json.count} | provisional=${catalog.json.provisional}`);

  // Next Sunday 08:30-10:00 +01:00
  const now = new Date();
  const daysToSun = (7 - now.getUTCDay()) % 7 || 7;
  const sun = new Date(now.getTime() + daysToSun * 86400 * 1000);
  const dateStr = sun.toISOString().slice(0, 10);
  const start = `${dateStr}T08:30:00+01:00`;
  const end = `${dateStr}T10:00:00+01:00`;

  // 2. AP-02 Availability Check
  const avail = await callApi(
    `/api/v1/rooms/availability?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
    { headers: { "X-API-Key": R2_KEY } }
  );
  console.log(`2) AP-02 Availability: HTTP ${avail.status} | rooms=${avail.json.results?.length ?? 0}`);

  const freeRoom = avail.json.results?.find((r) => r.status === "AVAILABLE")?.roomCode || "INFO-TD-01";
  const idemKey = `r2-demo-${Date.now()}`;

  // 3. AP-03 Idempotent Single Create + Replay
  const body = {
    roomCode: freeRoom,
    startTime: start,
    endTime: end,
    purpose: "Cours Architecture Distribuée (Synchro R2 v2)",
    usageType: "REGULAR_CLASS",
    headcount: 25,
    requiredEquipment: [],
    idempotencyKey: idemKey,
  };

  const c1 = await callApi(`/api/v1/reservations`, {
    method: "POST",
    headers: { "X-API-Key": R2_KEY, "Idempotency-Key": idemKey },
    body: JSON.stringify(body),
  });
  console.log(`3a) AP-03 Create 1 (${freeRoom}): HTTP ${c1.status} | ref=${c1.json?.reservation?.referenceCode || c1.json?.code}`);

  const c2 = await callApi(`/api/v1/reservations`, {
    method: "POST",
    headers: { "X-API-Key": R2_KEY, "Idempotency-Key": idemKey },
    body: JSON.stringify(body),
  });
  console.log(`3b) AP-03 Idempotency Replay: HTTP ${c2.status} | sameId=${c1.json?.reservation?.id === c2.json?.reservation?.id}`);

  // 4. R6 Event Request
  const r6Start = `${dateStr}T14:00:00+01:00`;
  const r6End = `${dateStr}T16:30:00+01:00`;
  const ev = await callApi(`/api/v1/reservations`, {
    method: "POST",
    headers: { "X-API-Key": R6_KEY },
    body: JSON.stringify({
      roomCode: freeRoom,
      startTime: r6Start,
      endTime: r6End,
      purpose: "Séminaire Scientifique R6",
      usageType: "EVENT",
      headcount: 20,
      idempotencyKey: `r6-demo-${Date.now()}`,
    }),
  });
  console.log(`4) R6 Event Request: HTTP ${ev.status} | status=${ev.json?.reservation?.status || ev.json?.code}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
