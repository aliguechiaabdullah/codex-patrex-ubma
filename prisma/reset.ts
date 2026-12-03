import { PrismaClient } from "@prisma/client";
import { runSeed } from "./seed";

const prisma = new PrismaClient();

runSeed()
  .catch((err) => {
    console.error("[reset] Error:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
