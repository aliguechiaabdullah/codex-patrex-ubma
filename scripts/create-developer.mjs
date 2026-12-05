import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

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

loadEnvFile(path.join(process.cwd(), ".env"));

function readArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const eq = process.argv.find((a) => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : undefined;
}

async function main() {
  const email = (readArg("--email") || process.env.DEV_ADMIN_EMAIL || "").trim().toLowerCase();
  const password = readArg("--password") || process.env.DEV_ADMIN_PASSWORD || "";
  const fullName = (readArg("--name") || process.env.DEV_ADMIN_NAME || "Patrex Developer").trim();

  if (!email || !email.includes("@")) {
    console.error("Usage: node scripts/create-developer.mjs --email <email> --password <min-12-chars> [--name <name>]");
    console.error("Or set DEV_ADMIN_EMAIL and DEV_ADMIN_PASSWORD environment variables.");
    process.exit(1);
  }
  if (!password || password.length < 12) {
    console.error("Error: Developer password must be at least 12 characters long.");
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const dev = await prisma.user.upsert({
      where: { email },
      update: {
        passwordHash,
        fullName,
        role: "DEVELOPER",
        unitId: null,
        isActive: true,
      },
      create: {
        email,
        passwordHash,
        fullName,
        fullNameAr: fullName,
        role: "DEVELOPER",
        unitId: null,
        locale: "fr",
        isActive: true,
      },
      select: { id: true, email: true, role: true, isActive: true },
    });
    console.log(`[create-developer] Ready: ${dev.email} (id=${dev.id}, role=${dev.role}, active=${dev.isActive})`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[create-developer] Failed:", err);
  process.exit(1);
});
