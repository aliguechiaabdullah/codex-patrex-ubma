import React from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AppShell } from "./AppShell";
import type { SessionUser } from "@/lib/permissions";

export async function requireAuthenticatedUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}

export async function AuthenticatedPage({
  children,
  user: providedUser,
}: {
  children: React.ReactNode;
  user?: SessionUser;
}) {
  const user = providedUser ?? (await requireAuthenticatedUser());
  const unreadNotifications = await prisma.notification.count({
    where: { userId: user.id, isRead: false },
  });

  return (
    <AppShell user={user} unreadNotifications={unreadNotifications}>
      {children}
    </AppShell>
  );
}
