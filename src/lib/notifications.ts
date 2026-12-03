import { prisma } from "./prisma";
import { sendDevEmail } from "./mailer";
import { emitPatrexEvent } from "./events";

export interface NotificationInput {
  userId: string;
  type: string;
  titleFr: string;
  titleEn: string;
  titleAr: string;
  bodyFr: string;
  bodyEn: string;
  bodyAr: string;
  linkUrl?: string;
}

export async function createNotification(input: NotificationInput) {
  const notification = await prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      titleFr: input.titleFr,
      titleEn: input.titleEn,
      titleAr: input.titleAr,
      bodyFr: input.bodyFr,
      bodyEn: input.bodyEn,
      bodyAr: input.bodyAr,
      linkUrl: input.linkUrl ?? null,
    },
    include: {
      user: { select: { email: true, locale: true, fullName: true } },
    },
  });

  const loc = notification.user.locale;
  const subject =
    loc === "ar"
      ? `[Patrex] ${input.titleAr}`
      : loc === "en"
        ? `[Patrex] ${input.titleEn}`
        : `[Patrex] ${input.titleFr}`;
  const text =
    loc === "ar"
      ? `${input.bodyAr}\n\n${input.linkUrl ? `Link: ${input.linkUrl}` : ""}`
      : loc === "en"
        ? `${input.bodyEn}\n\n${input.linkUrl ? `Link: ${input.linkUrl}` : ""}`
        : `${input.bodyFr}\n\n${input.linkUrl ? `Lien : ${input.linkUrl}` : ""}`;

  const sent = await sendDevEmail({
    to: notification.user.email,
    subject,
    text,
  });

  if (sent) {
    await prisma.notification.update({
      where: { id: notification.id },
      data: { emailSent: true },
    });
  }

  emitPatrexEvent({
    type: "notification.created",
    userId: input.userId,
  });

  return notification;
}
