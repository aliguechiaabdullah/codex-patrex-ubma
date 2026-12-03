import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import EmbeddedPostgres from "embedded-postgres";
import { startMailCatcher } from "./mail-catcher.mjs";

const rootDir = process.cwd();
loadEnvFile(path.join(rootDir, ".env"));

const pgPort = Number(process.env.EMBEDDED_PG_PORT || 5432);
const pgDataDir = path.resolve(rootDir, process.env.EMBEDDED_PG_DATA || "./.pgdata");
const smtpPort = Number(process.env.SMTP_PORT || 1025);
const prodMode = process.argv.includes("--prod");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let val = trimmed.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function isPortOpen(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    socket.setTimeout(1000);
    socket.on("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
    socket.on("timeout", () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function ensurePostgres() {
  if (await isPortOpen(pgPort)) {
    console.log(`[patrex] PostgreSQL already listening on :${pgPort}`);
    return null;
  }

  console.log(`[patrex] Starting embedded PostgreSQL on :${pgPort} (${pgDataDir})...`);
  const isNewCluster = !fs.existsSync(path.join(pgDataDir, "PG_VERSION"));
  const pg = new EmbeddedPostgres({
    databaseDir: pgDataDir,
    user: "patrex",
    password: "patrex",
    port: pgPort,
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--no-locale"],
    onLog: (msg) => {
      if (String(msg).toLowerCase().includes("error")) {
        console.error("[pg]", msg);
      }
    },
  });

  if (isNewCluster) {
    await pg.initialise();
  }
  await pg.start();
  if (isNewCluster) {
    await pg.createDatabase("patrex");
  }
  console.log("[patrex] Embedded PostgreSQL ready.");
  return pg;
}

async function ensureMailCatcher() {
  if (await isPortOpen(smtpPort)) {
    console.log(`[patrex] SMTP server already listening on :${smtpPort}`);
    return null;
  }
  return startMailCatcher({ smtpPort, httpPort: 8025 });
}

function runSync(cmd) {
  execSync(cmd, { stdio: "inherit", env: process.env });
}

async function main() {
  const storageDir = path.resolve(rootDir, process.env.STORAGE_DIR || "./storage");
  fs.mkdirSync(storageDir, { recursive: true });

  const pg = await ensurePostgres();
  const mail = await ensureMailCatcher();

  console.log("[patrex] Generating Prisma client & applying migrations...");
  runSync("npx prisma generate");
  runSync("npx prisma migrate deploy");

  console.log("[patrex] Checking seed data...");
  runSync("npx tsx prisma/seed-if-empty.ts");

  const nextCmd = prodMode ? "start" : "dev";
  console.log(`[patrex] Starting Next.js (${nextCmd}) on http://localhost:3000 ...`);
  const child = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["next", nextCmd],
    { stdio: "inherit", env: process.env, shell: process.platform === "win32" }
  );

  const shutdown = async () => {
    console.log("\n[patrex] Shutting down...");
    child.kill("SIGTERM");
    if (mail) await mail.stop();
    if (pg) await pg.stop();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  child.on("exit", async (code) => {
    if (mail) await mail.stop();
    if (pg) await pg.stop();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error("[patrex] Fatal startup error:", err);
  process.exit(1);
});
