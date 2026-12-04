import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = process.env.PATREX_TEST_URL || "http://localhost:3000";
const SHOTS_DIR =
  process.env.PATREX_SHOTS_DIR ||
  path.resolve(process.cwd(), "storage", "verification-shots");

async function login(page, email, password = "Patrex2026!") {
  await page.context().clearCookies();
  await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
  await page.waitForSelector('input[name="email"]', { timeout: 10000 });
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await Promise.all([
    page.waitForURL(`${BASE_URL}/`, { timeout: 15000 }),
    page.click('button[type="submit"]'),
  ]);
}

async function waitReportsReady(page) {
  await page.waitForSelector('[data-testid="kpi-occupancy"]', { timeout: 15000 });
  await page.waitForTimeout(300);
}

async function run() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const executablePath = fs.existsSync(
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
  )
    ? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
    : undefined;
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  try {
    // 1. ATS Staff on /reports (French Desktop 1440x900)
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    await login(page, "ats@patrex.local");
    await page.goto(`${BASE_URL}/reports`, { waitUntil: "domcontentloaded" });
    await waitReportsReady(page);

    const h1Text = (await page.locator("h1").textContent())?.trim();
    if (h1Text !== "Occupation et valorisation des salles") {
      throw new Error(`Expected French title 'Occupation et valorisation des salles', got '${h1Text}'`);
    }

    const atsBody = await page.locator("body").innerText();
    if (!atsBody.includes("Occupation réservée") || !atsBody.includes("Revenu potentiel estimé")) {
      throw new Error("Missing required reserved occupancy or valorization disclaimers on /reports");
    }

    // Verify full screenshot before filtering
    await page.screenshot({
      path: path.join(SHOTS_DIR, "10-analytics-fr-desktop.png"),
      fullPage: true,
    });

    // Test building filter updates KPI / export URL and CSV / PDF return 200
    const bldSelect = page.locator('[data-testid="filter-building"]');
    const bldOptions = await bldSelect.locator("option").all();
    if (bldOptions.length > 1) {
      const firstVal = await bldOptions[1].getAttribute("value");
      if (firstVal) {
        await bldSelect.selectOption(firstVal);
        await waitReportsReady(page);
      }
    }

    const csvHref = await page.locator('[data-testid="export-csv-btn"]').getAttribute("href");
    const pdfHref = await page.locator('[data-testid="export-pdf-btn"]').getAttribute("href");
    if (!csvHref || !pdfHref) throw new Error("Export links missing on /reports");

    const csvCheck = await page.evaluate(async (href) => {
      const res = await fetch(href);
      const txt = await res.text();
      return { status: res.status, ct: res.headers.get("content-type"), head: txt.slice(0, 80) };
    }, csvHref);
    if (csvCheck.status !== 200 || !csvCheck.head.includes("UBMA")) {
      throw new Error(`CSV export failed: ${JSON.stringify(csvCheck)}`);
    }

    const pdfCheck = await page.evaluate(async (href) => {
      const res = await fetch(href);
      const buf = await res.arrayBuffer();
      const head = String.fromCharCode(...new Uint8Array(buf).slice(0, 5));
      return { status: res.status, head };
    }, pdfHref);
    if (pdfCheck.status !== 200 || pdfCheck.head !== "%PDF-") {
      throw new Error(`PDF export failed: ${JSON.stringify(pdfCheck)}`);
    }

    // Reset building filter before mobile check
    await bldSelect.selectOption("");
    await waitReportsReady(page);

    // 2. Mobile 360x780 in French
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForTimeout(250);
    const frMobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    if (frMobileOverflow) {
      throw new Error("Horizontal page overflow detected on /reports at 360px French mobile");
    }
    await page.screenshot({
      path: path.join(SHOTS_DIR, "13-analytics-fr-mobile-360.png"),
      fullPage: false,
    });

    // 3. Switch to Arabic (RTL) at Mobile 360x780 and Desktop 1440x900
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator("header button").filter({ hasText: "AR" }).first().click();
    await page.waitForFunction(() => document.documentElement.dir === "rtl", { timeout: 10000 });
    await waitReportsReady(page);

    const rtlCheck = await page.evaluate(() => {
      const h1 = document.querySelector("h1")?.textContent?.trim() || "";
      const aside = document.querySelector("aside");
      const asideRect = aside ? aside.getBoundingClientRect() : null;
      const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
      return { dir: document.documentElement.dir, h1, asideLeft: asideRect?.left ?? 0, overflow };
    });
    if (rtlCheck.dir !== "rtl" || !rtlCheck.h1.includes("إشغال") || rtlCheck.overflow) {
      throw new Error(`Arabic RTL /reports desktop check failed: ${JSON.stringify(rtlCheck)}`);
    }
    await page.screenshot({
      path: path.join(SHOTS_DIR, "12-analytics-ar-desktop.png"),
      fullPage: true,
    });

    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForTimeout(250);
    const arMobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    if (arMobileOverflow) {
      throw new Error("Horizontal page overflow detected on /reports at 360px Arabic mobile");
    }
    await page.screenshot({
      path: path.join(SHOTS_DIR, "14-analytics-ar-mobile-360.png"),
      fullPage: false,
    });

    // Switch back to FR before testing Rectorate
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator("header button").filter({ hasText: "FR" }).first().click();
    await page.waitForFunction(() => document.documentElement.dir === "ltr", { timeout: 10000 });

    // 4. Rectorate aggregate isolation verification
    await login(page, "rectorate@patrex.local");
    await page.goto(`${BASE_URL}/reports`, { waitUntil: "domcontentloaded" });
    await waitReportsReady(page);

    const rectCheck = await page.evaluate(async () => {
      const text = document.body.innerText;
      const directRoomRes = await fetch("/api/reports/occupancy?roomId=test-room-id");
      const directRoomsList = await fetch("/api/rooms");
      return {
        hasReadOnly: text.includes("Lecture seule"),
        hasRoomCostTitle: text.includes("Historique des coûts par salle"),
        roomDrillStatus: directRoomRes.status,
        roomsApiStatus: directRoomsList.status,
      };
    });
    if (
      !rectCheck.hasReadOnly ||
      rectCheck.hasRoomCostTitle ||
      rectCheck.roomDrillStatus !== 403 ||
      rectCheck.roomsApiStatus !== 403
    ) {
      throw new Error(`Rectorate isolation check failed: ${JSON.stringify(rectCheck)}`);
    }
    await page.screenshot({
      path: path.join(SHOTS_DIR, "11-analytics-rectorate-desktop.png"),
      fullPage: true,
    });

    console.log(`[ANALYTICS VERIFY PASS] FR/AR desktop+mobile, exports, filters & Rectorate scope passed. Screenshots saved to ${SHOTS_DIR}`);
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error("[ANALYTICS VERIFY FAIL]", err);
  process.exit(1);
});
