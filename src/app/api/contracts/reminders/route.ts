import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canManageContracts } from "@/lib/permissions";
import { createNotification } from "@/lib/notifications";

export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageContracts(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const contracts = await prisma.maintenanceContract.findMany({
    where: {
      isActive: true,
      rooms: { some: { room: { facultyId: user.facultyId || "__none__" } } },
    },
  });

  const now = Date.now();
  const due = contracts.filter(
    (c) => now >= c.nextInspectionDate.getTime() - c.reminderDaysBefore * 86400000
  );

  const recipients = await prisma.user.findMany({
    where: {
      role: "ATS_STAFF",
      unit: { facultyId: user.facultyId || "__none__" },
      isActive: true,
    },
    select: { id: true },
  });

  for (const contract of due) {
    await prisma.maintenanceContract.update({
      where: { id: contract.id },
      data: { lastReminderSentAt: new Date() },
    });
    for (const r of recipients) {
      await createNotification({
        userId: r.id,
        type: "PREVENTIVE_INSPECTION_DUE",
        titleFr: `Rappel inspection préventive — ${contract.contractCode}`,
        titleEn: `Preventive inspection due — ${contract.contractCode}`,
        titleAr: `تذكير بفحص صيانة وقائية — ${contract.contractCode}`,
        bodyFr: `Le contrat "${contract.title}" (${contract.providerName}) a une inspection prévue le ${contract.nextInspectionDate.toISOString().slice(0, 10)}.`,
        bodyEn: `Contract "${contract.title}" (${contract.providerName}) has an inspection due on ${contract.nextInspectionDate.toISOString().slice(0, 10)}.`,
        bodyAr: `العقد "${contract.title}" (${contract.providerName}) لديه فحص مستحق بتاريخ ${contract.nextInspectionDate.toISOString().slice(0, 10)}.`,
        linkUrl: `/contracts`,
      });
    }
  }

  return NextResponse.json({ remindedCount: due.length, contracts: due.map((d) => d.contractCode) });
}
