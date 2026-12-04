import Link from "next/link";
import { LiveCalendarClient } from "@/components/LiveCalendarClient";
import { UbmaBrand } from "@/components/UbmaBrand";
import { LanguageSwitcher } from "@/components/AppShell";

export default function PublicCalendarPage() {
  return (
    <div className="min-h-screen bg-[#F5F6F8] p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        <div className="surface-card rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-t-4 border-t-[#B91C1C]">
          <UbmaBrand size={34} />
          <div className="flex items-center gap-3">
            <LanguageSwitcher compact />
            <Link
              href="/login"
              className="px-3.5 py-2 rounded-lg bg-[var(--ubma-button)] hover:bg-[var(--ubma-button-hover)] text-white text-xs font-semibold ui-transition"
            >
              Connexion UBMA
            </Link>
          </div>
        </div>
        <LiveCalendarClient publicAnonymous />
      </div>
    </div>
  );
}
