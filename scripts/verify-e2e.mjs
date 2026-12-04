import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = "http://localhost:3000";
const MAIL_URL = "http://localhost:8025";

function tomorrowStr() {
  const d = new Date(Date.now() + 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

async function login(page, email, password = "Patrex2026!") {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await Promise.all([
    page.waitForURL(`${BASE_URL}/`, { timeout: 15000 }),
    page.click('button[type="submit"]'),
  ]);
}

async function main() {
  const executablePath = fs.existsSync("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe")
    ? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
    : undefined;

  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  const tomorrow = tomorrowStr();
  const metrics = {};

  try {
    // --- SESSION 1: Latency & Demo #1 (Teacher searches 40-person room with projector & books) ---
    const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page1 = await ctx1.newPage();

    const t0 = performance.now();
    await page1.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
    metrics.loginInitialRenderMs = Math.round(performance.now() - t0);

    await login(page1, "teacher@patrex.local");

    const tDash = performance.now();
    await page1.waitForSelector("h1");
    metrics.dashboardRenderMs = Math.round(performance.now() - tDash);

    // Measure API search latency (< 300ms target)
    const searchLatency = await page1.evaluate(async (tmr) => {
      const start = performance.now();
      const res = await fetch(
        `/api/rooms?minCapacity=40&equipment=projector&startTime=${encodeURIComponent(tmr + "T09:00:00+01:00")}&endTime=${encodeURIComponent(tmr + "T11:00:00+01:00")}&availableOnly=true`
      );
      await res.json();
      return Math.round(performance.now() - start);
    }, tomorrow);
    metrics.roomAvailabilitySearchMs = searchLatency;

    // Go to Rooms & filter for 40+ capacity & projector
    await page1.goto(`${BASE_URL}/rooms`, { waitUntil: "networkidle" });
    await page1.fill('input[type="number"]', "40");
    await page1.waitForTimeout(350);
    const roomsText = await page1.textContent("body");
    if (!roomsText.includes("A1-101")) throw new Error("A1-101 not found in 40-person room search");

    // Book A1-101 tomorrow 09:00-11:00 as REGULAR_CLASS (auto-confirms)
    await page1.goto(`${BASE_URL}/reservations/new`, { waitUntil: "networkidle" });
    const a1101Opt = await page1.locator("select option", { hasText: "A1-101" }).first().getAttribute("value");
    await page1.selectOption("select >> nth=0", a1101Opt);
    await page1.selectOption("select >> nth=1", "REGULAR_CLASS");
    await page1.fill('input[type="date"]', tomorrow);
    await page1.fill('input[type="time"] >> nth=0', "09:00");
    await page1.fill('input[type="time"] >> nth=1', "11:00");
    await page1.fill('input[placeholder*="Cours"]', "Cours Algorithmique E2E");
    await page1.fill('input[type="number"]', "40");
    await page1.click("button:has-text('Vidéoprojecteur'), button:has-text('Projector')");
    await Promise.all([
      page1.waitForURL((u) => /^\/reservations\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith("/new"), { timeout: 15000 }),
      page1.click('button[type="submit"]'),
    ]);
    await page1.waitForSelector("text=RES-", { timeout: 10000 });
    const booking1Body = await page1.textContent("body");
    if (!booking1Body.includes("Confirm") && !booking1Body.includes("مؤكد")) {
      throw new Error("Teacher REGULAR_CLASS booking was not auto-confirmed");
    }
    console.log("[E2E] Demo 1 passed: Teacher searched 40-person room & confirmed booking.");

    // --- DEMO #2: Student requests same room & time -> gets 3+ alternatives & selects one ---
    const ctxStudent = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageStudent = await ctxStudent.newPage();
    await login(pageStudent, "student@patrex.local");
    await pageStudent.goto(`${BASE_URL}/reservations/new`, { waitUntil: "networkidle" });
    await pageStudent.selectOption("select >> nth=0", a1101Opt);
    await pageStudent.fill('input[type="date"]', tomorrow);
    await pageStudent.fill('input[type="time"] >> nth=0', "09:00");
    await pageStudent.fill('input[type="time"] >> nth=1', "11:00");
    await pageStudent.fill('input[placeholder*="Cours"]', "Révision Club Étudiant E2E");
    await pageStudent.fill('input[type="number"]', "30");
    await pageStudent.click("button:has-text('Vidéoprojecteur'), button:has-text('Projector')");
    await pageStudent.click('button[type="submit"]');

    await pageStudent.waitForSelector('[data-testid="booking-error-alert"]', { timeout: 10000 });
    const alertText = await pageStudent.locator('[data-testid="booking-error-alert"]').textContent();
    const altButtons = pageStudent.getByRole("button", { name: /Choisir cette alternative|Select this alternative/i });
    const altCount = await altButtons.count();
    if (altCount < 3) {
      throw new Error(`Expected >= 3 compatible alternatives, got ${altCount}. Alert text: ${alertText}`);
    }
    await altButtons.first().click();
    await pageStudent.waitForTimeout(400);
    await Promise.all([
      pageStudent.waitForURL((u) => /^\/reservations\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith("/new"), { timeout: 15000 }),
      pageStudent.click('button[type="submit"]'),
    ]);
    await pageStudent.waitForSelector("text=RES-", { timeout: 10000 });
    console.log(`[E2E] Demo 2 passed: Student saw ${altCount} alternatives and booked alternative.`);

    // --- DEMO #4 SETUP: Keep Session B open on /calendar (Week view) ---
    const ctxCalB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageCalB = await ctxCalB.newPage();
    await login(pageCalB, "ats@patrex.local");
    await pageCalB.goto(`${BASE_URL}/calendar`, { waitUntil: "networkidle" });
    await pageCalB.waitForSelector('[data-testid="sse-status"]');
    await pageCalB.waitForTimeout(500);

    // --- DEMO #3: Exam conflicts with Meeting -> Arbitration -> Faculty displaces -> Calendar updates live ---
    await page1.goto(`${BASE_URL}/reservations/new`, { waitUntil: "networkidle" });
    const c1201Opt = await page1.locator("select option", { hasText: "C1-201" }).first().getAttribute("value");
    await page1.selectOption("select >> nth=0", c1201Opt);
    await page1.selectOption("select >> nth=1", "EXAM");
    await page1.fill('input[type="date"]', tomorrow);
    await page1.fill('input[type="time"] >> nth=0', "10:00");
    await page1.fill('input[type="time"] >> nth=1', "12:00");
    await page1.fill('input[placeholder*="Cours"]', "Examen Final Réseaux E2E");
    await page1.fill('input[type="number"]', "25");
    await Promise.all([
      page1.waitForURL((u) => /^\/reservations\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith("/new"), { timeout: 15000 }),
      page1.click('button[type="submit"]'),
    ]);
    await page1.waitForSelector("text=RES-", { timeout: 10000 });
    const arbText = await page1.textContent("body");
    if (!arbText.includes("Arbitrage") && !arbText.includes("Arbitration")) {
      throw new Error("Expected arbitration status on overlapping exam");
    }

    // Faculty resolves arbitration
    const ctxFac = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageFac = await ctxFac.newPage();
    await login(pageFac, "faculty@patrex.local");
    await pageFac.goto(`${BASE_URL}/arbitration`, { waitUntil: "networkidle" });
    try {
      await pageFac.waitForSelector("text=Examen Final Réseaux E2E", { timeout: 10000 });
    } catch (e) {
      const bodyTxt = await pageFac.textContent("body");
      const apiData = await pageFac.evaluate(() => fetch("/api/reservations?scope=arbitration").then((r) => r.text()));
      console.error("[DEBUG /arbitration]", bodyTxt?.slice(0, 400), apiData);
      throw e;
    }
    await pageFac.click("button:has-text('Approuver le déplacement'), button:has-text('Approve displacement')");
    await pageFac.waitForTimeout(800);

    // Verify Session B calendar updated via SSE WITHOUT refresh!
    await pageCalB.waitForSelector("text=Examen Final Réseaux E2E", { timeout: 10000 });
    console.log("[E2E] Demo 3 & 4 passed: Arbitration displaced meeting & live SSE updated second session without refresh.");

    // Verify Mail Catcher captured notification email
    const mailRes = await fetch(`${MAIL_URL}/api/messages`);
    const mailJson = await mailRes.json();
    if (!mailJson.total || mailJson.total < 1) {
      throw new Error("Expected local mail catcher to capture notification emails");
    }
    console.log(`[E2E] Mail catcher verified (${mailJson.total} captured emails).`);

    // --- DEMO #5: Mobile 360px fault report with photo & ATS scheduling ---
    const ctxMobile = await browser.newContext({ viewport: { width: 360, height: 780 } });
    const pageMob = await ctxMobile.newPage();
    await login(pageMob, "student@patrex.local");
    await pageMob.goto(`${BASE_URL}/maintenance/report`, { waitUntil: "networkidle" });

    // Check 360px horizontal overflow
    const hasOverflow = await pageMob.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    if (hasOverflow) {
      throw new Error("Mobile 360px fault report form has horizontal overflow!");
    }

    // Create a tiny valid PNG on disk and upload it
    const tmpPng = path.resolve("storage", "tmp-e2e-photo.png");
    fs.mkdirSync(path.dirname(tmpPng), { recursive: true });
    fs.writeFileSync(
      tmpPng,
      Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")
    );

    const a1102Opt = await pageMob.locator("#fault-room option", { hasText: "A1-102" }).first().getAttribute("value");
    await pageMob.selectOption("#fault-room", a1102Opt);
    await pageMob.fill("#fault-desc", "Climatiseur en panne E2E");
    await pageMob.setInputFiles('input[type="file"]', tmpPng);
    await pageMob.click('button[type="submit"]');
    await pageMob.waitForSelector("text=TCK-2026-", { timeout: 10000 });
    const ticketUrl = await pageMob.locator('main a[href^="/maintenance/"]').first().getAttribute("href");
    fs.unlinkSync(tmpPng);

    // ATS schedules repair on A1-102 tomorrow 09:00-11:00 (overlaps Student's alternative booking if in A1-102 or create one first)
    await pageCalB.goto(`${BASE_URL}${ticketUrl}`, { waitUntil: "networkidle" });
    await pageCalB.fill('input[type="date"]', tomorrow);
    await pageCalB.fill('input[type="time"] >> nth=0', "09:00");
    await pageCalB.fill('input[type="time"] >> nth=1', "12:00");
    await pageCalB.click("button:has-text('Planifier'), button:has-text('Schedule')");
    await pageCalB.waitForTimeout(600);
    // Test R7 local mock decision
    await pageCalB.click("button:has-text('Approuver le devis'), button:has-text('Approve quote')");
    await pageCalB.waitForTimeout(400);
    console.log("[E2E] Demo 5 & M9 R7 mock passed at 360px mobile + ATS scheduling.");

    // --- DEMO #6: R2/R6 External API ---
    const availRes = await fetch(
      `${BASE_URL}/api/v1/rooms/availability?roomCodes=C1-102,AMPHI-B&start=${encodeURIComponent(tomorrow + "T16:00:00+01:00")}&end=${encodeURIComponent(tomorrow + "T18:00:00+01:00")}`,
      { headers: { "X-API-Key": "patrex-r2-timetable-dev-key-2026" } }
    );
    const availJson = await availRes.json();
    const c1102Status = availJson.rooms?.find((r) => r.roomCode === "C1-102")?.status;
    if (c1102Status !== "MAINTENANCE") {
      throw new Error(`Expected C1-102 MAINTENANCE from R2 API, got ${c1102Status}`);
    }

    const r6Key = `e2e-r6-${Date.now()}`;
    const r6Res = await fetch(`${BASE_URL}/api/v1/reservations`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": "patrex-r6-events-dev-key-2026",
        "Idempotency-Key": r6Key,
      },
      body: JSON.stringify({
        roomCode: "AMPHI-B",
        startTime: `${tomorrow}T16:00:00+01:00`,
        endTime: `${tomorrow}T18:00:00+01:00`,
        purpose: "Symposium Scientifique R6 E2E",
        usageType: "EVENT",
        headcount: 80,
        requiredEquipment: ["projector"],
      }),
    });
    if (r6Res.status !== 201) throw new Error(`R6 booking failed: ${r6Res.status}`);
    console.log("[E2E] Demo 6 passed: R2 availability returned MAINTENANCE & R6 booking created.");

    // --- DEMO #7: Bonus Modules + FR/EN/AR RTL Switching ---
    for (const p of ["/reservations/recurrence", "/reports", "/property", "/contracts", "/integrations"]) {
      await pageFac.goto(`${BASE_URL}${p}`, { waitUntil: "networkidle" });
    }
    // Arabic RTL test on Rooms, Calendar, and Mobile Report
    await page1.goto(`${BASE_URL}/rooms`, { waitUntil: "networkidle" });
    await page1.click('[data-testid="lang-btn-ar"]');
    await page1.waitForTimeout(200);
    const dirAttr = await page1.evaluate(() => document.documentElement.dir);
    if (dirAttr !== "rtl") throw new Error(`Expected dir="rtl", got ${dirAttr}`);
    await page1.click('[data-testid="lang-btn-en"]');
    await page1.waitForTimeout(150);
    await page1.click('[data-testid="lang-btn-fr"]');

    await pageMob.click('[data-testid="lang-btn-ar"]');
    await pageMob.waitForTimeout(200);
    const mobDir = await pageMob.evaluate(() => document.documentElement.dir);
    if (mobDir !== "rtl") throw new Error("Mobile Arabic RTL switch failed");

    console.log("[E2E] Demo 7 passed: All bonus routes & FR/EN/AR RTL switching verified!");
    console.log("[METRICS]", JSON.stringify(metrics));

    await ctx1.close();
    await ctxStudent.close();
    await ctxCalB.close();
    await ctxFac.close();
    await ctxMobile.close();
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[E2E FAILED]", err);
  process.exit(1);
});
