import { PrismaClient } from "@prisma/client";
import { runSeed } from "./seed";

const prisma = new PrismaClient();

async function main() {
  const userCount = await prisma.user.count();
  if (userCount === 0) {
    if (
      process.env.NODE_ENV === "production" &&
      process.env.ALLOW_PROD_SEED !== "true" &&
      process.env.ENABLE_DEMO_ACCOUNTS !== "true"
    ) {
      console.log("[patrex] Production DB is empty and demo seeding is disabled; skipping seed.");
      return;
    }
    process.env.ALLOW_PROD_SEED = "true";
    console.log("[patrex] Empty database detected — running initial seed...");
    await runSeed();
  } else {
    await prisma.user.updateMany({
      where: {
        email: "faculty@patrex.local",
        fullName: "Dr. Samira Khelifi (Doyen/SG FAC-TEC N2)",
      },
      data: {
        fullName: "Pr. Samir Benmoussa (Doyen/SG FAC-TEC N2)",
        fullNameAr: "أ. سمير بن موسى (عميد كلية التكنولوجيا)",
      },
    });
    console.log(`[patrex] Database already has ${userCount} user(s); skipping seed.`);
  }
}

main()
  .catch((err) => {
    console.error("[seed-if-empty] Error:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
