"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarCheck, CheckCircle2, Edit3, Users, Wrench } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";

interface RoomDetail {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  type: string;
  normalCapacity: number;
  maxCapacity: number;
  facilities: string[];
  wheelchairAccess: boolean;
  freeUseEligible: boolean;
  status: string;
  areaSqm: number;
  constructionYear: number;
  condition: string;
  estimatedValue: number;
  notes: string | null;
  canViewCosts: boolean;
  canEdit: boolean;
  building: { id: string; code: string; name: string; nameEn: string; nameAr: string };
  block: { name: string };
  floor: { label: string };
  responsibleUnit: { code: string; name: string; nameEn: string; nameAr: string };
  responsibleStaff: { fullName: string; email: string } | null;
  reservations: Array<{
    id: string;
    referenceCode: string;
    purpose: string;
    usageType: string;
    status: string;
    startTime: string;
    endTime: string;
    requester: { fullName: string };
  }>;
  maintenanceTickets: Array<{
    id: string;
    ticketNumber: string;
    description: string;
    urgency: string;
    status: string;
    quoteAmount: number | null;
    actualCost: number | null;
    createdAt: string;
  }>;
}

export function RoomDetailClient({ roomId }: { roomId: string }) {
  const { t, pickName, locale } = useI18n();
  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editStatus, setEditStatus] = useState("AVAILABLE");
  const [editMaxCap, setEditMaxCap] = useState(0);

  async function load() {
    setLoading(true);
    const res = await fetch(`/api/rooms/${roomId}`);
    if (res.ok) {
      const data = await res.json();
      setRoom(data.room);
      setEditStatus(data.room.status);
      setEditMaxCap(data.room.maxCapacity);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, [roomId]);

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/rooms/${roomId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: editStatus, maxCapacity: editMaxCap }),
    });
    if (res.ok) {
      setEditing(false);
      load();
    }
  }

  if (loading) return <div className="h-48 bg-white rounded-xl border border-slate-200 animate-pulse" />;
  if (!room) return <div className="p-8 bg-white rounded-xl border text-center">{t("errors.roomNotFound")}</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/rooms" className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50">
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-xs font-bold ltr-code">
                {room.code}
              </span>
              <StatusBadge kind="room" value={room.status} />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">{pickName(room)}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {room.canEdit && (
            <button
              type="button"
              onClick={() => setEditing(!editing)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
              <span>{t("rooms.editRoom")}</span>
            </button>
          )}
          <Link
            href={`/reservations/new?roomId=${room.id}`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
          >
            <CalendarCheck className="w-4 h-4" />
            <span>{t("rooms.bookThisRoom")}</span>
          </Link>
        </div>
      </div>

      {editing && (
        <form onSubmit={saveEdit} className="bg-white rounded-xl border border-blue-200 p-4 flex flex-wrap items-end gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">{t("common.status")}</label>
            <select
              value={editStatus}
              onChange={(e) => setEditStatus(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="AVAILABLE">{t("roomStatus.AVAILABLE")}</option>
              <option value="MAINTENANCE">{t("roomStatus.MAINTENANCE")}</option>
              <option value="INACTIVE">{t("roomStatus.INACTIVE")}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">{t("common.maxCapacity")}</label>
            <input
              type="number"
              min={1}
              value={editMaxCap}
              onChange={(e) => setEditMaxCap(Number(e.target.value))}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm w-28"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold cursor-pointer">
            {t("common.save")}
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 text-sm">
          <h2 className="font-semibold text-slate-900">{t("common.details")}</h2>
          <div className="grid grid-cols-2 gap-y-2 text-xs">
            <span className="text-slate-500">{t("rooms.type")}</span>
            <span className="font-medium">{t(`roomType.${room.type}`)}</span>
            <span className="text-slate-500">{t("common.building")}</span>
            <span className="font-medium">{pickName(room.building)}</span>
            <span className="text-slate-500">{t("common.block")} / {t("common.floor")}</span>
            <span className="font-medium">{room.block.name} · {room.floor.label}</span>
            <span className="text-slate-500">{t("common.capacity")}</span>
            <span className="font-medium inline-flex items-center gap-1">
              <Users className="w-3.5 h-3.5" /> {room.normalCapacity} / {room.maxCapacity}
            </span>
            <span className="text-slate-500">{t("common.unit")}</span>
            <span className="font-medium">{pickName(room.responsibleUnit)}</span>
            <span className="text-slate-500">{t("common.staff")}</span>
            <span className="font-medium">{room.responsibleStaff?.fullName || "—"}</span>
            <span className="text-slate-500">{t("prop.area")}</span>
            <span className="font-medium">{room.areaSqm} m²</span>
            <span className="text-slate-500">{t("prop.condition")}</span>
            <span className="font-medium">{room.condition}</span>
          </div>
          <div className="pt-2 border-t border-slate-100">
            <div className="text-xs text-slate-500 mb-1.5">{t("common.equipment")}</div>
            <div className="flex flex-wrap gap-1.5">
              {room.facilities.map((f) => (
                <span key={f} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-xs">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  {t(`facility.${f}`)}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="font-semibold text-slate-900 mb-3">{t("rooms.upcomingReservations")}</h2>
            {room.reservations.length === 0 ? (
              <p className="text-sm text-slate-500">{t("common.noResults")}</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {room.reservations.map((r) => (
                  <li key={r.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <Link href={`/reservations/${r.id}`} className="font-semibold text-slate-900 hover:text-blue-600">
                        {r.purpose}
                      </Link>
                      <div className="text-xs text-slate-500">
                        <span className="ltr-code">{r.referenceCode}</span> · {r.requester.fullName} ·{" "}
                        {new Date(r.startTime).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })} →{" "}
                        {new Date(r.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                      </div>
                    </div>
                    <StatusBadge kind="reservation" value={r.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="font-semibold text-slate-900 mb-3 flex items-center gap-2">
              <Wrench className="w-4 h-4 text-orange-600" />
              <span>{t("rooms.maintenanceHistory")}</span>
            </h2>
            {room.maintenanceTickets.length === 0 ? (
              <p className="text-sm text-slate-500">{t("common.noResults")}</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {room.maintenanceTickets.map((mt) => (
                  <li key={mt.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <Link href={`/maintenance/${mt.id}`} className="font-semibold text-slate-900 hover:text-blue-600">
                        <span className="ltr-code">{mt.ticketNumber}</span> — {mt.description}
                      </Link>
                      {room.canViewCosts && (mt.quoteAmount || mt.actualCost) && (
                        <div className="text-xs text-slate-500">
                          Quote: {mt.quoteAmount ?? 0} DZD · Actual: {mt.actualCost ?? 0} DZD
                        </div>
                      )}
                    </div>
                    <StatusBadge kind="maintenance" value={mt.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
