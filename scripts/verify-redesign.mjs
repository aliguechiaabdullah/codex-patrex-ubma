import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = process.env.PATREX_TEST_URL || "http://localhost:3000";
const SHOTS_DIR =
  process.env.PATREX_SHOTS_DIR ||
  path.resolve(process.cwd(), "storage", "verification-shots");

async function waitForPageReady(page) {
  await page.waitForSelector("h1", { timeout: 15000 });
  await page.waitForFunction(
    () => {
      const imgs = [...document.querySelectorAll('img[src*="ubma-logo.png"]')];
      return imgs.length > 0 && imgs.some((img) => img.complete && img.naturalWidth > 0);
    },
    { timeout: 10000 }
  );
  await page.waitForTimeout(250);
}

async function login(page, email, password = "Patrex2026!") {
  await page.context().clearCookies();
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('input[name="email"]', { timeout: 10000 });
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await Promise.all([
    page.waitForURL(`${BASE_URL}/`, { timeout: 15000 }),
    page.click('button[type="submit"]'),
  ]);
  await waitForPageReady(page);
}

async function assertBrandAndNoPatrexLogo(page, label) {
  const check = await page.evaluate(() => {
    const html = document.documentElement.outerHTML;
    const imgs = [...document.querySelectorAll('img[src*="ubma-logo.png"]')];
    const iconLink = document.querySelector('link[rel*="icon"]');
    const overflow =
      document.documentElement.scrollWidth > document.documentElement.clientWidth;
    const hasOldMonogram = html.includes("M10 4H27V20H21.5V15H22V9H10V4Z");
    const hasOldSvgRef =
      html.includes("patrex-lockup") || html.includes("patrex-icon") || html.includes("patrex-mono");
    return {
      overflow,
      imgCount: imgs.length,
      imgComplete: imgs.some((img) => img.complete && img.naturalWidth > 0),
      iconHref: iconLink ? iconLink.getAttribute("href") : null,
      hasOldMonogram,
      hasOldSvgRef,
      title: document.title,
    };
  });
  if (check.overflow) throw new Error(`Horizontal overflow at ${label}`);
  if (!check.imgComplete) throw new Error(`UBMA logo image failed to load at ${label}: ${JSON.stringify(check)}`);
  if (check.hasOldMonogram || check.hasOldSvgRef) {
    throw new Error(`Old Patrex monogram/SVG still detected at ${label}: ${JSON.stringify(check)}`);
  }
  if (!check.iconHref || !check.iconHref.includes("ubma-logo")) {
    throw new Error(`Favicon not pointing to ubma-logo.png at ${label}: ${check.iconHref}`);
  }
}

async function main() {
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
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await deskCtx.newPage();

    // 1. Sign-in page + Keyboard focus check
    await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
    await waitForPageReady(page);
    await assertBrandAndNoPatrexLogo(page, "login-1440");
    await page.screenshot({ path: path.join(SHOTS_DIR, "01-login-desktop.png"), fullPage: true });

    await page.keyboard.press("Tab");
    const hasFocus = await page.evaluate(() => {
      const a = document.activeElement;
      return Boolean(a && a.tagName !== "BODY");
    });
    if (!hasFocus) throw new Error("Keyboard focus did not move on Tab on /login");

    // 2. Teacher dashboard + submits booking request on allocated room A1-101 -> stays REQUESTED
    await login(page, "teacher@patrex.local");
    await assertBrandAndNoPatrexLogo(page, "teacher-dash-1440");
    await page.screenshot({ path: path.join(SHOTS_DIR, "02-teacher-dashboard.png"), fullPage: true });

    const reqRes = await page.evaluate(async () => {
      const roomsRes = await fetch("/api/rooms?bookable=true&q=A1-101");
      const roomsJson = await roomsRes.json();
      const a1101 = roomsJson.rooms.find((r) => r.code === "A1-101");
      const day = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId: a1101.id,
          startTime: `${day}T15:00:00+01:00`,
          endTime: `${day}T16:30:00+01:00`,
          purpose: "Browser Policy Verification Request",
          usageType: "REGULAR_CLASS",
          headcount: 30,
          requiredEquipment: ["projector"],
        }),
      });
      return { status: res.status, body: await res.json() };
    });
    if (reqRes.status !== 201 || reqRes.body.reservation?.status !== "REQUESTED") {
      throw new Error(`Expected Teacher booking to start REQUESTED (no auto-approve), got ${JSON.stringify(reqRes)}`);
    }
    const createdReqId = reqRes.body.reservation.id;

    // Calendar check
    await page.goto(`${BASE_URL}/calendar`, { waitUntil: "domcontentloaded" });
    await waitForPageReady(page);
    await assertBrandAndNoPatrexLogo(page, "calendar-1440");
    await page.screenshot({ path: path.join(SHOTS_DIR, "03-calendar-desktop.png"), fullPage: true });

    // Student check
    await login(page, "student@patrex.local");
    await assertBrandAndNoPatrexLogo(page, "student-dash-1440");

    // ATS check
    await login(page, "ats@patrex.local");
    await assertBrandAndNoPatrexLogo(page, "ats-dash-1440");
    await page.screenshot({ path: path.join(SHOTS_DIR, "04-ats-dashboard.png"), fullPage: true });

    // 3. Faculty A dashboard (room allocation) & open SAME request -> read-only, ZERO decision buttons!
    await login(page, "faculty@patrex.local");
    await assertBrandAndNoPatrexLogo(page, "faculty-dash-1440");
    await page.screenshot({ path: path.join(SHOTS_DIR, "05-faculty-allocation.png"), fullPage: true });

    await page.goto(`${BASE_URL}/reservations/${createdReqId}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("text=Browser Policy Verification Request", { timeout: 10000 });
    const facButtonsCount = await page
      .locator("button:has-text('Confirmer'), button:has-text('Confirm'), button:has-text('Refuser'), button:has-text('Refuse')")
      .count();
    if (facButtonsCount > 0) {
      throw new Error(`Faculty MUST NOT see decision controls on reservation detail! Found ${facButtonsCount}`);
    }

    // 4. Rectorate dashboard (aggregate analytics only) & open SAME request -> Access Denied
    await login(page, "rectorate@patrex.local");
    await assertBrandAndNoPatrexLogo(page, "rectorate-dash-1440");
    const recDashTxt = await page.textContent("body");
    if (!recDashTxt.includes("FAC-SI") || recDashTxt.includes("Dr. Samira Khelifi")) {
      throw new Error("Rectorate analytics must show faculties and NEVER individual requester identities");
    }
    await page.screenshot({ path: path.join(SHOTS_DIR, "06-rectorate-analytics.png"), fullPage: true });

    await page.goto(`${BASE_URL}/reservations/${createdReqId}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    const recDeniedTxt = await page.textContent("body");
    if (recDeniedTxt.includes("Browser Policy Verification Request") || (!recDeniedTxt.includes("Accès refusé") && !recDeniedTxt.includes("Access Denied"))) {
      throw new Error("Rectorate MUST be denied opening individual reservation detail");
    }

    // 5. Mathematics Head CANNOT open that request either
    await login(page, "dept.math@patrex.local");
    await page.goto(`${BASE_URL}/reservations/${createdReqId}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    const mathDeniedTxt = await page.textContent("body");
    if (mathDeniedTxt.includes("Browser Policy Verification Request")) {
      throw new Error("Math Head MUST NOT see Computer Science room request");
    }

    // 6. Assigned CS Dept Head opens SAME request -> CAN accept/refuse!
    await login(page, "dept.info@patrex.local");
    await assertBrandAndNoPatrexLogo(page, "depthead-dash-1440");
    await page.screenshot({ path: path.join(SHOTS_DIR, "07-depthead-dashboard.png"), fullPage: true });

    await page.goto(`${BASE_URL}/reservations/${createdReqId}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("text=Browser Policy Verification Request", { timeout: 10000 });
    const approveBtn = page.locator("button:has-text('Confirmer'), button:has-text('Confirm')").first();
    if ((await approveBtn.count()) === 0) {
      throw new Error("Assigned CS Dept Head must have Confirm button on pending request");
    }
    await approveBtn.click();
    await page.waitForTimeout(700);
    const afterConfirmTxt = await page.textContent("body");
    if (!afterConfirmTxt.includes("Confirmée") && !afterConfirmTxt.includes("Confirmed")) {
      throw new Error("CS Dept Head approval did not confirm reservation in browser");
    }

    // Cleanup test reservation via CS Head cancellation
    await page.evaluate(async (id) => {
      await fetch(`/api/reservations/${id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "CANCEL", reason: "Verify script cleanup" }),
      });
    }, createdReqId);

    // 7. Arabic RTL layout verification at 1440x900
    await page.click('[data-testid="lang-btn-ar"]');
    await page.waitForTimeout(450);
    const rtlCheck = await page.evaluate(() => {
      const dir = document.documentElement.dir;
      const img = document.querySelector('img[src*="ubma-logo.png"]');
      const imgDir = img ? getComputedStyle(img.parentElement).direction : "";
      const aside = document.querySelector("aside");
      const asideRect = aside ? aside.getBoundingClientRect() : null;
      return {
        dir,
        imgDir,
        asideLeft: asideRect ? asideRect.left : 0,
        innerWidth: window.innerWidth,
      };
    });
    if (rtlCheck.dir !== "rtl" || rtlCheck.imgDir !== "ltr" || rtlCheck.asideLeft < rtlCheck.innerWidth / 2) {
      throw new Error(`Arabic RTL layout verification failed: ${JSON.stringify(rtlCheck)}`);
    }
    await page.screenshot({ path: path.join(SHOTS_DIR, "08-arabic-rtl-desktop.png"), fullPage: true });
    await page.click('[data-testid="lang-btn-fr"]');
    await page.waitForTimeout(250);
    await deskCtx.close();

    // 8. Mobile 360x780 & Tablet 768x1024 responsive overflow checks (login, dashboard, maintenance/report)
    for (const vp of [
      { name: "mobile-360", width: 360, height: 780 },
      { name: "tablet-768", width: 768, height: 1024 },
    ]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const mp = await ctx.newPage();
      await login(mp, "student@patrex.local");
      await assertBrandAndNoPatrexLogo(mp, `${vp.name}-dash`);
      await mp.goto(`${BASE_URL}/maintenance/report`, { waitUntil: "domcontentloaded" });
      await waitForPageReady(mp);
      await assertBrandAndNoPatrexLogo(mp, `${vp.name}-maintenance-report`);
      if (vp.name === "mobile-360") {
        await mp.screenshot({
          path: path.join(SHOTS_DIR, "09-mobile-360-maintenance-report.png"),
          fullPage: true,
        });
      }
      await ctx.close();
    }

    console.log(`[VERIFY PASS] All roles, cross-faculty/dept UI enforcement, UBMA brand, RTL, and 360/768/1440 checks passed. Screenshots saved to ${SHOTS_DIR}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[VERIFY FAILED]", err);
  process.exit(1);
});
