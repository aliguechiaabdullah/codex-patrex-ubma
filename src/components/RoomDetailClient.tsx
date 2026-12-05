"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Building2, CalendarCheck, CheckCircle2, Edit3, Users, Wrench } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";
import { AccessDeniedCard } from "./AccessDeniedCard";
import {
  AlertBanner,
  Button,
  ButtonLink,
  compactInputCls,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";
import type { SessionUser } from "@/lib/permissions";

interface LocalizedUnit {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
}

interface RoomDetail {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  type: string;
  normalCapacity: number;
  maxCapacity: number;
  examCapacity: number;
  ownerScope?: string;
  facilities: string[];
  wheelchairAccess: boolean;
  freeUseEligible: boolean;
  status: string;
  areaSqm: number;
  constructionYear: number | null;
  condition: string | null;
  estimatedValue: number | null;
  notes: string | null;
  canViewCosts: boolean;
  canEdit: boolean;
  canAllocate: boolean;
  canBook: boolean;
  facultyDepartments: LocalizedUnit[];
  faculty: { id: string; code: string; name: string; nameEn: string; nameAr: string } | null;
  building: { id: string; code: string; name: string; nameEn: string; nameAr: string };
  block: { name: string };
  floor: { label: string };
  responsibleUnit: LocalizedUnit | null;
  responsibleStaff: { fullName: string; email: string } | null;
  allocationHistories: Array<{
    id: string;
    reason: string | null;
    createdAt: string;
    fromUnit: LocalizedUnit | null;
    toUnit: LocalizedUnit | null;
    actor: { fullName: string; role: string };
  }>;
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

export function RoomDetailClient({ roomId, user }: { roomId: string; user?: SessionUser }) {
  const { t, pickName, locale } = useI18n();
  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editStatus, setEditStatus] = useState("AVAILABLE");
  const [editMaxCap, setEditMaxCap] = useState(0);
  const [editError, setEditError] = useState("");

  // Allocation panel state (Faculty only)
  const [allocUnitId, setAllocUnitId] = useState("");
  const [allocReason, setAllocReason] = useState("");
  const [allocSaving, setAllocSaving] = useState(false);
  const [allocFeedback, setAllocFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setForbidden(false);
    const res = await fetch(`/api/rooms/${roomId}`);
    if (res.status === 403) {
      setForbidden(true);
      setRoom(null);
      setLoading(false);
      return;
    }
    if (res.ok) {
      const data = await res.json();
      setRoom(data.room);
      setEditStatus(data.room.status);
      setEditMaxCap(data.room.maxCapacity);
      setAllocUnitId(data.room.responsibleUnit?.id || "");
    }
    setLoading(false);
  }, [roomId]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    setEditError("");
    const res = await fetch(`/api/rooms/${roomId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: editStatus, maxCapacity: editMaxCap }),
    });
    const out = await res.json();
    if (!res.ok) {
      setEditError(out.error || t("errors.forbidden"));
      return;
    }
    setEditing(false);
    load();
  }

  async function saveAllocation(e: React.FormEvent) {
    e.preventDefault();
    setAllocSaving(true);
    setAllocFeedback(null);
    try {
      const res = await fetch(`/api/rooms/${roomId}/allocation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId: allocUnitId || null, reason: allocReason }),
      });
      const out = await res.json();
      if (!res.ok) {
        const base = out.messageKey ? t(out.messageKey, out.error) : out.error;
        const extra =
          out.details && (out.details.pendingCount || out.details.futureConfirmedCount)
            ? ` (${out.details.pendingCount ?? 0} ${t("resStatus.REQUESTED")}, ${out.details.futureConfirmedCount ?? 0} ${t("resStatus.CONFIRMED")})`
            : "";
        setAllocFeedback({ tone: "error", text: `${base}${extra}` });
      } else {
        setAllocReason("");
        setAllocFeedback({ tone: "success", text: t("common.success") });
        await load();
      }
    } finally {
      setAllocSaving(false);
    }
  }

  if (loading) return <LoadingSkeleton rows={3} />;
  if (forbidden) return <AccessDeniedCard />;
  if (!room) return <EmptyState message={t("errors.roomNotFound")} />;

  return (
    <div className="space-y-6">
      <PageHeader
        leading={
          <Link
            href="/rooms"
            className="p-2.5 rounded-lg bg-white border border-[#CBD2DC] hover:bg-[#F9FAFB] text-[#374151] ui-transition"
            aria-label={t("common.back")}
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          </Link>
        }
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span>{pickName(room)}</span>
            <StatusBadge kind="room" value={room.status} />
            <StatusBadge kind="allocation" value={room.responsibleUnit ? "ALLOCATED" : "UNALLOCATED"} />
          </span>
        }
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] text-xs font-bold ltr-code">
              {room.code}
            </span>
            <span>
              {room.faculty ? pickName(room.faculty) : t("rooms.centralScope")} · {t(`roomType.${room.type}`)} · {pickName(room.building)} ·{" "}
              {room.floor.label}
            </span>
          </span>
        }
        actions={
          <>
            {room.canEdit && (
              <Button variant="secondary" onClick={() => setEditing(!editing)}>
                <Edit3 className="w-4 h-4" />
                <span>{t("rooms.editRoom")}</span>
              </Button>
            )}
            {room.canBook && (
              <ButtonLink href={`/reservations/new?roomId=${room.id}`} variant="primary">
                <CalendarCheck className="w-4 h-4" />
                <span>{t("rooms.bookThisRoom")}</span>
              </ButtonLink>
            )}
          </>
        }
      />

      {!room.responsibleUnit && (
        <AlertBanner tone="warning" title={t("alloc.unallocated")}>
          {t("errors.roomUnallocated")}
        </AlertBanner>
      )}

      {room.canAllocate && (
        <SurfaceCard className="p-5 border-t-2 border-t-[#B91C1C] space-y-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#B91C1C]" />
            <h2 className="text-sm font-bold text-[#111827]">{t("alloc.title")}</h2>
          </div>
          {allocFeedback && (
            <AlertBanner tone={allocFeedback.tone} role="alert">
              {allocFeedback.text}
            </AlertBanner>
          )}
          <form onSubmit={saveAllocation} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="block text-xs font-semibold text-[#374151] mb-1">
                {t("alloc.assignDept")}
              </label>
              <select
                value={allocUnitId}
                onChange={(e) => setAllocUnitId(e.target.value)}
                className={compactInputCls}
              >
                <option value="">{t("alloc.facultyPool")}</option>
                {room.facultyDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {pickName(d)}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-5">
              <label className="block text-xs font-semibold text-[#374151] mb-1">
                {t("alloc.reason")}
              </label>
              <input
                type="text"
                value={allocReason}
                onChange={(e) => setAllocReason(e.target.value)}
                placeholder={t("alloc.reason")}
                className={compactInputCls}
              />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" variant="primary" disabled={allocSaving} className="w-full">
                {t("common.save")}
              </Button>
            </div>
          </form>
        </SurfaceCard>
      )}

      {editing && (
        <SurfaceCard className="p-4 border-[#B91C1C]">
          {editError && (
            <div className="mb-3">
              <AlertBanner tone="error" role="alert">
                {editError}
              </AlertBanner>
            </div>
          )}
          <form onSubmit={saveEdit} className="flex flex-wrap items-end gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">
                {t("common.status")}
              </label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value)}
                className={compactInputCls}
              >
                <option value="AVAILABLE">{t("roomStatus.AVAILABLE")}</option>
                {(user?.role === "MAINTENANCE_MANAGER" ||
                  user?.role === "MAINTENANCE_AGENT" ||
                  user?.role === "FACULTY_ROOM_MANAGER" ||
                  user?.role === "RECTORATE") && (
                  <option value="MAINTENANCE">{t("roomStatus.MAINTENANCE")}</option>
                )}
                <option value="INACTIVE">{t("roomStatus.INACTIVE")}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">
                {t("common.maxCapacity")}
              </label>
              <input
                type="number"
                min={1}
                value={editMaxCap}
                onChange={(e) => setEditMaxCap(Number(e.target.value))}
                className={`${compactInputCls} w-32`}
              />
            </div>
            <Button type="submit" variant="primary">
              {t("common.save")}
            </Button>
          </form>
        </SurfaceCard>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SurfaceCard className="p-5 space-y-4 text-sm h-fit">
          <h2 className="font-bold text-[#111827]">{t("common.details")}</h2>
          <div className="grid grid-cols-2 gap-y-2.5 text-xs">
            <span className="text-[#4B5563]">{t("rooms.type")}</span>
            <span className="font-semibold text-[#111827]">{t(`roomType.${room.type}`)}</span>
            <span className="text-[#4B5563]">{t("common.building")}</span>
            <span className="font-semibold text-[#111827]">{pickName(room.building)}</span>
            <span className="text-[#4B5563]">
              {t("common.block")} / {t("common.floor")}
            </span>
            <span className="font-semibold text-[#111827]">
              {room.block.name} · {room.floor.label}
            </span>
            <span className="text-[#4B5563]">{t("common.capacity")}</span>
            <span className="font-semibold text-[#111827] inline-flex items-center gap-1 ltr-code">
              <Users className="w-3.5 h-3.5 text-[#6B7280]" /> {room.normalCapacity} /{" "}
              {room.maxCapacity} (EMD: {room.examCapacity})
            </span>
            <span className="text-[#4B5563]">Périmètre</span>
            <span className="font-semibold text-[#111827]">
              {room.ownerScope === "RECTORATE"
                ? t("rooms.centralScope")
                : room.faculty
                  ? pickName(room.faculty)
                  : "—"}
            </span>
            <span className="text-[#4B5563]">{t("common.unit")}</span>
            <span className="font-semibold text-[#111827]">
              {room.responsibleUnit ? pickName(room.responsibleUnit) : t("alloc.unallocated")}
            </span>
            {room.responsibleStaff && (
              <>
                <span className="text-[#4B5563]">{t("common.staff")}</span>
                <span className="font-semibold text-[#111827]">
                  {room.responsibleStaff.fullName}
                </span>
              </>
            )}
            <span className="text-[#4B5563]">{t("prop.area")}</span>
            <span className="font-semibold text-[#111827] ltr-code">{room.areaSqm} m²</span>
            <span className="text-[#4B5563]">{t("prop.condition")}</span>
            <span className="font-semibold text-[#111827]">{room.condition ?? t("rep.missingData")}</span>
          </div>
          <div className="pt-3 border-t border-[#E2E5EA]">
            <div className="text-xs font-semibold text-[#4B5563] mb-2">{t("common.equipment")}</div>
            <div className="flex flex-wrap gap-1.5">
              {(room.facilities ?? []).map((f) => (
                <span
                  key={f}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F1F3F5] text-[#111827] text-xs font-medium"
                >
                  <CheckCircle2 className="w-3 h-3 text-[#047857]" />
                  {t(`facility.${f}`)}
                </span>
              ))}
            </div>
          </div>
          {["RECTORATE", "FACULTY", "FACULTY_ROOM_MANAGER", "DEPT_HEAD", "ATS_STAFF"].includes(
            user?.role || ""
          ) && (
            <div className="pt-3 border-t border-[#E2E5EA] flex flex-wrap gap-2">
              <a
                href={`/api/reports/export?doc=D-01&roomId=${room.id}&locale=${locale}`}
                className="px-2.5 py-1.5 rounded-lg border border-[#CBD2DC] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#111827]"
              >
                D-01 Fiche PDF
              </a>
              <a
                href={`/api/reports/export?doc=D-02&roomId=${room.id}&locale=${locale}`}
                className="px-2.5 py-1.5 rounded-lg border border-[#CBD2DC] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#111827]"
              >
                D-02 Planning PDF
              </a>
            </div>
          )}
        </SurfaceCard>

        <div className="lg:col-span-2 space-y-6">
          <SurfaceCard className="p-5">
            <h2 className="font-bold text-[#111827] mb-3">{t("rooms.upcomingReservations")}</h2>
            {(room.reservations ?? []).length === 0 ? (
              <p className="text-sm text-[#4B5563] py-4">{t("common.noResults")}</p>
            ) : (
              <ul className="divide-y divide-[#E2E5EA] text-sm">
                {(room.reservations ?? []).map((r) => (
                  <li key={r.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/reservations/${r.id}`}
                        className="font-semibold text-[#111827] hover:text-[#B91C1C] block truncate"
                      >
                        {r.purpose}
                      </Link>
                      <div className="text-xs text-[#4B5563] mt-0.5">
                        {r.referenceCode ? (
                          <><span className="ltr-code font-medium">{r.referenceCode}</span> · </>
                        ) : null}
                        {r.requester?.fullName ? `${r.requester.fullName} · ` : ""}
                        <span className="ltr-code">
                          {new Date(r.startTime).toLocaleString(locale, {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}{" "}
                          → {new Date(r.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                        </span>
                      </div>
                    </div>
                    <StatusBadge kind="reservation" value={r.status} />
                  </li>
                ))}
              </ul>
            )}
          </SurfaceCard>

          {(room.allocationHistories ?? []).length > 0 && (
            <SurfaceCard className="p-5">
              <h2 className="font-bold text-[#111827] mb-3">{t("alloc.history")}</h2>
              <ul className="divide-y divide-[#E2E5EA] text-xs">
                {(room.allocationHistories ?? []).map((h) => (
                  <li key={h.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-[#111827]">
                        {h.fromUnit ? pickName(h.fromUnit) : t("alloc.facultyPool")} →{" "}
                        {h.toUnit ? pickName(h.toUnit) : t("alloc.facultyPool")}
                      </span>
                      {h.reason && <div className="text-[#4B5563] mt-0.5">{h.reason}</div>}
                    </div>
                    <div className="text-[#6B7280] text-end">
                      <div>{h.actor.fullName}</div>
                      <div className="ltr-code">
                        {new Date(h.createdAt).toLocaleString(locale, {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </SurfaceCard>
          )}

          <SurfaceCard className="p-5">
            <h2 className="font-bold text-[#111827] mb-3 flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#D97706]" />
              <span>{t("rooms.maintenanceHistory")}</span>
            </h2>
            {(room.maintenanceTickets ?? []).length === 0 ? (
              <p className="text-sm text-[#4B5563] py-4">{t("common.noResults")}</p>
            ) : (
              <ul className="divide-y divide-[#E2E5EA] text-sm">
                {(room.maintenanceTickets ?? []).map((mt) => (
                  <li key={mt.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/maintenance/${mt.id}`}
                        className="font-semibold text-[#111827] hover:text-[#B91C1C] block truncate"
                      >
                        <span className="ltr-code">{mt.ticketNumber}</span> — {mt.description}
                      </Link>
                      {room.canViewCosts && (mt.quoteAmount || mt.actualCost) && (
                        <div className="text-xs text-[#4B5563] mt-0.5 ltr-code">
                          Quote: {mt.quoteAmount ?? 0} DZD · Actual: {mt.actualCost ?? 0} DZD
                        </div>
                      )}
                    </div>
                    <StatusBadge kind="maintenance" value={mt.status} />
                  </li>
                ))}
              </ul>
            )}
          </SurfaceCard>
        </div>
      </div>
    </div>
  );
}
