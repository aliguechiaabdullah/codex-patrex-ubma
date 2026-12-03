import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizeLocale } from "@/lib/i18n/types";

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const locale = normalizeLocale(body.locale);

  const cookieStore = await cookies();
  cookieStore.set("patrex_locale", locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });

  const user = await getSessionUser();
  if (user) {
    await prisma.user.update({
      where: { id: user.id },
      data: { locale },
    });
  }

  return NextResponse.json({ locale });
}
