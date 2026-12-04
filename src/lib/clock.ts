import { prisma } from "./prisma";

/**
 * Returns the current operational timestamp, applying any demo virtual clock offset
 * stored in SystemSettings.demoClockOffsetHours (strictly for demo escalation testing).
 */
export async function getCampusNow(): Promise<Date> {
  const settings = await prisma.systemSettings.findUnique({
    where: { id: 1 },
    select: { demoClockOffsetHours: true },
  });
  const offsetHours = settings?.demoClockOffsetHours ?? 0;
  return new Date(Date.now() + offsetHours * 3600000);
}
