"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Bell,
  Building2,
  CalendarCheck,
  CheckCircle2,
  DoorOpen,
  Eye,
  Plus,
  Scale,
  Search,
  ShieldCheck,
  Wrench,
  XCircle,
} from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";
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

interface LocalizedEntity {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
}

interface DashboardResponse {
  roleView:
    | "RECTORATE_ANALYTICS"
    | "FACULTY_ALLOCATION"
    | "DEPT_HEAD_OPERATIONS"
    | "ATS_MAINTENANCE"
    | "REQUESTER_HOME";
  analytics?: {
    month: string;
    totalFaculties: number;
    totalBuildings: number;
    totalRooms: number;
    allocatedRooms: number;
    unallocatedRooms: number;
    averageOccupancyRate: number;
    byFaculty: Array<
      LocalizedEntity & {
        facultyId: string;
        totalRooms: number;
        allocatedRooms: number;
        unallocatedRooms: number;
        bookedHours: number;
        availableHours: number;
        occupancyRate: number;
      }
    >;
    byBuilding: Array<
      LocalizedEntity & {
        buildingId: string;
        facultyCode: string;
        totalRooms: number;
        bookedHours: number;
        availableHours: number;
        occupancyRate: number;
      }
    >;
    usageBreakdown: Array<{ usageType: string; bookingsCount: number; hours: number }>;
    monthlyTrend: Array<{ month: string; confirmedCount: number; hours: number }>;
    maintenanceCounts: {
      total: number;
      REPORTED: number;
      SCHEDULED: number;
      IN_PROGRESS: number;
      ACCEPTED: number;
      CLOSED: number;
    };
  };
  facultySummary?: {
    totalRooms: number;
    allocatedRooms: number;
    unallocatedRooms: number;
    pendingInFaculty: number;
    confirmedInFaculty: number;
    openTicketsInFaculty: number;
    departments: LocalizedEntity[];
    rooms: Array<
      LocalizedEntity & {
        type: string;
        maxCapacity: number;
        status: string;
        responsibleUnitId: string | null;
        building: LocalizedEntity;
        floor: { label: string };
        responsibleUnit: LocalizedEntity | null;
      }
    >;
    recentAllocations: Array<{
      id: string;
      createdAt: string;
      reason: string | null;
      room: { id: string; code: string; name: string };
      fromUnit: LocalizedEntity | null;
      toUnit: LocalizedEntity | null;
      actor: { fullName: string };
    }>;
    reservations: Array<{
      id: string;
      referenceCode: string;
      purpose: string;
      usageType: string;
      status: string;
      startTime: string;
      endTime: string;
      room: LocalizedEntity & { responsibleUnit: LocalizedEntity | null };
      requester: { fullName: string; role: string };
    }>;
  };
  deptSummary?: {
    myRoomsCount: number;
    pendingRequestsCount: number;
    pendingArbitrationsCount: number;
    confirmedTodayCount: number;
    myRooms: Array<
      LocalizedEntity & {
        type: string;
        maxCapacity: number;
        status: string;
        freeUseEligible: boolean;
        building: LocalizedEntity;
        floor: { label: string };
      }
    >;
    pendingRequests: Array<{
      id: string;
      referenceCode: string;
      purpose: string;
      usageType: string;
      headcount: number;
      startTime: string;
      endTime: string;
      room: LocalizedEntity;
      requester: { fullName: string; role: string };
    }>;
  };
  atsSummary?: {
    reportedCount: number;
    inProgressCount: number;
    acceptedCount: number;
    dueContractCount: number;
    roomsInMaintenance: Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string }>;
    activeTickets: Array<{
      id: string;
      ticketNumber: string;
      description: string;
      urgency: string;
      status: string;
      progressPercent: number;
      room: LocalizedEntity & { building: { name: string } };
      reporter: { fullName: string };
      _count: { affectedReservations: number };
    }>;
  };
  requesterSummary?: {
    eligibleRoomsCount: number;
    myPendingCount: number;
    myConfirmedCount: number;
    myOpenFaults: number;
  };
  upcomingBookings?: Array<{
    id: string;
    referenceCode: string;
    purpose: string;
    usageType: string;
    status: string;
    startTime: string;
    endTime: string;
    room: LocalizedEntity;
  }>;
  notifications?: Array<{
    id: string;
    titleFr: string;
    titleEn: string;
    titleAr: string;
    bodyFr: string;
    bodyEn: string;
    bodyAr: string;
    linkUrl: string | null;
    isRead: boolean;
    createdAt: string;
  }>;
}

interface QuickRoom {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  maxCapacity: number;
  building: { name: string; nameEn: string; nameAr: string };
  responsibleUnit: { code: string } | null;
}

export function DashboardClient({ user }: { user: SessionUser }) {
  const { t, locale, pickName } = useI18n();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Faculty inline allocation state
  const [allocTargets, setAllocTargets] = useState<Record<string, string>>({});
  const [allocReasons, setAllocReasons] = useState<Record<string, string>>({});
  const [allocMsg, setAllocMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [savingAllocRoomId, setSavingAllocRoomId] = useState<string | null>(null);

  // Dept Head inline approval state
  const [decisionBusyId, setDecisionBusyId] = useState<string | null>(null);
  const [deptMsg, setDeptMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  // Requester quick room search state
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startHHMM, setStartHHMM] = useState("09:00");
  const [endHHMM, setEndHHMM] = useState("11:00");
  const [minCap, setMinCap] = useState("30");
  const [quickRooms, setQuickRooms] = useState<QuickRoom[]>([]);
  const [searchingRooms, setSearchingRooms] = useState(false);

  const loadDashboard = useCallback(async () => {
    const res = await fetch("/api/dashboard", { cache: "no-store" });
    if (res.ok) {
      const json: DashboardResponse = await res.json();
      setData(json);
      if (json.facultySummary) {
        const initTargets: Record<string, string> = {};
        for (const r of json.facultySummary.rooms) {
          initTargets[r.id] = r.responsibleUnitId || "";
        }
        setAllocTargets(initTargets);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const findAvailableRooms = useCallback(
    async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (["FACULTY", "RECTORATE", "ATS_STAFF"].includes(user.role)) return;
      setSearchingRooms(true);
      const params = new URLSearchParams({
        bookable: "true",
        availableOnly: "true",
        startTime: `${date}T${startHHMM}:00+01:00`,
        endTime: `${date}T${endHHMM}:00+01:00`,
      });
      if (minCap) params.set("minCapacity", minCap);
      if (user.role === "STUDENT") params.set("freeUseOnly", "true");
      try {
        const res = await fetch(`/api/rooms?${params.toString()}`);
        if (res.ok) {
          const json = await res.json();
          setQuickRooms((json.rooms || []).slice(0, 6));
        }
      } finally {
        setSearchingRooms(false);
      }
    },
    [date, startHHMM, endHHMM, minCap, user.role]
  );

  useEffect(() => {
    findAvailableRooms();
  }, [findAvailableRooms]);

  async function saveRoomAllocation(roomId: string) {
    setSavingAllocRoomId(roomId);
    setAllocMsg(null);
    const target = allocTargets[roomId] || null;
    const reason = allocReasons[roomId] || "";
    try {
      const res = await fetch(`/api/rooms/${roomId}/allocation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId: target || null, reason }),
      });
      const json = await res.json();
      if (!res.ok) {
        const text = json.messageKey ? t(json.messageKey, json.error) : json.error;
        setAllocMsg({ tone: "error", text });
      } else {
        setAllocMsg({ tone: "success", text: `${t("common.success")}` });
        await loadDashboard();
      }
    } finally {
      setSavingAllocRoomId(null);
    }
  }

  async function decidePending(reservationId: string, decision: "CONFIRM" | "REFUSE") {
    setDecisionBusyId(reservationId);
    setDeptMsg(null);
    try {
      const res = await fetch(`/api/reservations/${reservationId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const json = await res.json();
      if (!res.ok) {
        setDeptMsg({
          tone: "error",
          text: json.messageKey ? t(json.messageKey, json.error) : json.error,
        });
      } else {
        setDeptMsg({ tone: "success", text: t("common.success") });
        await loadDashboard();
      }
    } finally {
      setDecisionBusyId(null);
    }
  }

  if (loading || !data) {
    return <LoadingSkeleton rows={4} />;
  }

  // =====================================================================
  // VIEW 1: RECTORATE / N3 — Strictly Read-Only Aggregate Analytics Only
  // =====================================================================
  if (data.roleView === "RECTORATE_ANALYTICS" && data.analytics) {
    const a = data.analytics;
    const maxTrend = Math.max(1, ...a.monthlyTrend.map((m) => m.hours));

    return (
      <div className="space-y-6">
        <PageHeader
          leading={
            <div className="w-10 h-10 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
          }
          title={t("dash.rectorateTitle")}
          subtitle={t("dash.rectorateSubtitle")}
          actions={
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F1F3F5] border border-[#CBD2DC] text-xs font-semibold text-[#374151]">
              <Eye className="w-3.5 h-3.5 text-[#4B5563]" />
              <span>{t("dash.readonlyBadge")}</span>
            </span>
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <StatCard label={t("rep.totalRooms")} value={a.totalRooms} />
          <StatCard label={t("alloc.allocated")} value={a.allocatedRooms} tone="emerald" />
          <StatCard label={t("alloc.unallocated")} value={a.unallocatedRooms} tone="amber" />
          <StatCard label={t("rep.avgOccupancy")} value={`${a.averageOccupancyRate}%`} tone="red" />
          <StatCard label={t("nav.maintenance")} value={a.maintenanceCounts.total} />
        </div>

        {/* Occupancy by Faculty */}
        <SurfaceCard className="overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E5EA] flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#111827]">{t("dash.byFaculty")}</h2>
            <span className="text-xs text-[#4B5563] ltr-code">{a.month}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F9FAFB] text-xs uppercase text-[#4B5563] border-b border-[#E2E5EA]">
                <tr>
                  <th className="px-4 py-3 text-start">{t("common.unit")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.totalRooms")}</th>
                  <th className="px-4 py-3 text-end">{t("alloc.allocated")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.bookedHours")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.rate")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5EA]">
                {a.byFaculty.map((f) => (
                  <tr key={f.facultyId} className="hover:bg-[#F9FAFB]">
                    <td className="px-4 py-3">
                      <span className="font-bold text-[#B91C1C] ltr-code me-2">{f.code}</span>
                      <span className="font-medium text-[#111827]">{pickName(f)}</span>
                    </td>
                    <td className="px-4 py-3 text-end ltr-code">{f.totalRooms}</td>
                    <td className="px-4 py-3 text-end ltr-code">{f.allocatedRooms}</td>
                    <td className="px-4 py-3 text-end ltr-code">{f.bookedHours}h</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <div className="w-24 h-2 bg-[#E5E7EB] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#B91C1C] rounded-full"
                            style={{ width: `${Math.min(100, f.occupancyRate)}%` }}
                          />
                        </div>
                        <span className="text-xs font-bold ltr-code w-10 text-end">
                          {f.occupancyRate}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SurfaceCard>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Occupancy by Building */}
          <SurfaceCard className="p-5">
            <h2 className="text-sm font-bold text-[#111827] mb-3">{t("dash.byBuilding")}</h2>
            <div className="space-y-3">
              {a.byBuilding.map((b) => (
                <div key={b.buildingId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#111827]">
                      <span className="ltr-code text-[#B91C1C] me-1.5">{b.code}</span>
                      {pickName(b)}
                    </span>
                    <span className="ltr-code text-[#4B5563]">
                      {b.bookedHours}h · {b.occupancyRate}%
                    </span>
                  </div>
                  <div className="w-full h-2 bg-[#E5E7EB] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#047857] rounded-full"
                      style={{ width: `${Math.min(100, b.occupancyRate)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </SurfaceCard>

          {/* Monthly Trend & Maintenance Counts */}
          <div className="space-y-4">
            <SurfaceCard className="p-5">
              <h2 className="text-sm font-bold text-[#111827] mb-3">{t("dash.monthlyTrend")}</h2>
              <div className="grid grid-cols-4 gap-3 items-end h-28">
                {a.monthlyTrend.map((m) => (
                  <div key={m.month} className="flex flex-col items-center gap-1 h-full justify-end">
                    <span className="text-[10px] font-bold text-[#4B5563] ltr-code">{m.hours}h</span>
                    <div className="w-full max-w-[36px] bg-[#F1F3F5] rounded-t-md h-16 flex items-end overflow-hidden">
                      <div
                        className="w-full bg-[#B91C1C] rounded-t-md"
                        style={{ height: `${Math.max(8, (m.hours / maxTrend) * 100)}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-[#4B5563] ltr-code">{m.month}</span>
                  </div>
                ))}
              </div>
            </SurfaceCard>

            <SurfaceCard className="p-5">
              <h2 className="text-sm font-bold text-[#111827] mb-3">{t("dash.maintCounts")}</h2>
              <div className="grid grid-cols-5 gap-2 text-center text-xs">
                {(["REPORTED", "SCHEDULED", "IN_PROGRESS", "ACCEPTED", "CLOSED"] as const).map((st) => (
                  <div key={st} className="p-2.5 rounded-lg surface-inset">
                    <div className="text-lg font-bold text-[#111827] ltr-code">
                      {a.maintenanceCounts[st]}
                    </div>
                    <div className="text-[11px] text-[#4B5563] truncate">{t(`maintStatus.${st}`)}</div>
                  </div>
                ))}
              </div>
            </SurfaceCard>
          </div>
        </div>
      </div>
    );
  }

  // =====================================================================
  // VIEW 2: FACULTÉ / N2 — Room Allocation + Read-Only Faculty Overview
  // =====================================================================
  if (data.roleView === "FACULTY_ALLOCATION" && data.facultySummary) {
    const fs = data.facultySummary;
    return (
      <div className="space-y-6">
        <PageHeader
          leading={
            <div className="w-10 h-10 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
          }
          title={t("dash.facultyTitle")}
          subtitle={t("dash.facultySubtitle")}
          actions={
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F1F3F5] border border-[#CBD2DC] text-xs font-semibold text-[#374151]">
              <Eye className="w-3.5 h-3.5 text-[#4B5563]" />
              <span>{t("alloc.readOnlyOverview")}</span>
            </span>
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <StatCard label={t("rep.totalRooms")} value={fs.totalRooms} />
          <StatCard label={t("alloc.allocated")} value={fs.allocatedRooms} tone="emerald" />
          <StatCard label={t("alloc.unallocated")} value={fs.unallocatedRooms} tone="amber" />
          <StatCard label={t("resStatus.REQUESTED")} value={fs.pendingInFaculty} tone="red" />
        </div>

        {allocMsg && (
          <AlertBanner tone={allocMsg.tone} role="alert">
            {allocMsg.text}
          </AlertBanner>
        )}

        {/* Faculty Room Allocation Matrix */}
        <SurfaceCard className="overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E5EA] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#111827]">{t("alloc.title")}</h2>
              <p className="text-xs text-[#4B5563]">{user.facultyCode}</p>
            </div>
            <ButtonLink href="/rooms" variant="secondary" size="sm">
              {t("nav.rooms")}
            </ButtonLink>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F9FAFB] text-xs uppercase text-[#4B5563] border-b border-[#E2E5EA]">
                <tr>
                  <th className="px-4 py-3 text-start">{t("rooms.code")}</th>
                  <th className="px-4 py-3 text-start">{t("rooms.name")}</th>
                  <th className="px-4 py-3 text-start">{t("alloc.title")}</th>
                  <th className="px-4 py-3 text-start">{t("alloc.assignDept")}</th>
                  <th className="px-4 py-3 text-start">{t("alloc.reason")}</th>
                  <th className="px-4 py-3 text-end">{t("common.actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5EA]">
                {fs.rooms.slice(0, 16).map((r) => (
                  <tr key={r.id} className="hover:bg-[#F9FAFB]">
                    <td className="px-4 py-2.5 font-bold text-[#B91C1C] ltr-code">
                      <Link href={`/rooms/${r.id}`} className="hover:underline">
                        {r.code}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[#111827]">{pickName(r)}</div>
                      <div className="text-[11px] text-[#4B5563]">
                        {pickName(r.building)} · {r.floor.label}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge
                        kind="allocation"
                        value={r.responsibleUnitId ? "ALLOCATED" : "UNALLOCATED"}
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        aria-label={`${t("alloc.assignDept")} ${r.code}`}
                        value={allocTargets[r.id] ?? ""}
                        onChange={(e) =>
                          setAllocTargets((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                        className={compactInputCls}
                      >
                        <option value="">{t("alloc.facultyPool")}</option>
                        {fs.departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.code} — {pickName(d)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="text"
                        value={allocReasons[r.id] || ""}
                        onChange={(e) =>
                          setAllocReasons((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                        placeholder={t("alloc.reason")}
                        className={compactInputCls}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-end">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={
                          savingAllocRoomId === r.id ||
                          (allocTargets[r.id] || "") === (r.responsibleUnitId || "")
                        }
                        onClick={() => saveRoomAllocation(r.id)}
                      >
                        {t("common.save")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SurfaceCard>

        {/* Read-Only Booking Overview inside Faculty */}
        <SurfaceCard className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#111827]">{t("dash.upcomingBookings")}</h2>
            <span className="text-xs text-[#4B5563]">{t("dash.readonlyBadge")}</span>
          </div>
          {fs.reservations.length === 0 ? (
            <p className="text-sm text-[#4B5563]">{t("res.empty")}</p>
          ) : (
            <div className="divide-y divide-[#E2E5EA]">
              {fs.reservations.slice(0, 8).map((b) => (
                <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      href={`/reservations/${b.id}`}
                      className="block text-sm font-semibold text-[#111827] hover:text-[#B91C1C]"
                    >
                      <span className="ltr-code font-bold text-[#B91C1C] me-1.5">{b.room.code}</span>
                      {b.purpose}
                    </Link>
                    <div className="text-xs text-[#4B5563] mt-0.5">
                      {b.requester.fullName} ·{" "}
                      <span className="ltr-code">
                        {new Date(b.startTime).toLocaleString(locale, {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </span>
                      {b.room.responsibleUnit ? ` · ${b.room.responsibleUnit.code}` : ""}
                    </div>
                  </div>
                  <StatusBadge kind="reservation" value={b.status} />
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    );
  }

  // =====================================================================
  // VIEW 3: CHEF DE DÉPARTEMENT / N1 — My Department's Rooms & Pending Requests
  // =====================================================================
  if (data.roleView === "DEPT_HEAD_OPERATIONS" && data.deptSummary) {
    const ds = data.deptSummary;
    return (
      <div className="space-y-6">
        <PageHeader
          leading={
            <div className="w-10 h-10 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
          }
          title={t("dash.deptHeadTitle")}
          subtitle={t("dash.deptHeadSubtitle")}
          actions={
            <>
              <ButtonLink href="/approvals" variant="secondary" size="sm">
                {t("nav.approvals")}
              </ButtonLink>
              {ds.pendingArbitrationsCount > 0 && (
                <ButtonLink href="/arbitration" variant="primary" size="sm">
                  <Scale className="w-3.5 h-3.5" />
                  <span>
                    {t("nav.arbitration")} ({ds.pendingArbitrationsCount})
                  </span>
                </ButtonLink>
              )}
            </>
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <StatCard label={t("dash.myDeptRooms")} value={ds.myRoomsCount} tone="emerald" />
          <StatCard label={t("dash.pendingQueue")} value={ds.pendingRequestsCount} tone="amber" />
          <StatCard label={t("nav.arbitration")} value={ds.pendingArbitrationsCount} tone="red" />
          <StatCard label={t("dash.confirmedToday")} value={ds.confirmedTodayCount} />
        </div>

        {deptMsg && (
          <AlertBanner tone={deptMsg.tone} role="alert">
            {deptMsg.text}
          </AlertBanner>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Pending Approval Queue */}
          <SurfaceCard className="lg:col-span-7 p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-[#111827]">{t("dash.pendingQueue")}</h2>
              <Link href="/approvals" className="text-xs font-semibold text-[#B91C1C] hover:underline">
                {t("nav.approvals")}
              </Link>
            </div>
            {ds.pendingRequests.length === 0 ? (
              <EmptyState message={t("res.approvalsEmpty")} />
            ) : (
              <div className="divide-y divide-[#E2E5EA]">
                {ds.pendingRequests.map((req) => (
                  <div key={req.id} className="py-3.5 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <Link
                          href={`/reservations/${req.id}`}
                          className="block text-sm font-semibold text-[#111827] hover:text-[#B91C1C]"
                        >
                          <span className="ltr-code font-bold text-[#B91C1C] me-1.5">
                            {req.room.code}
                          </span>
                          {req.purpose}
                        </Link>
                        <div className="text-xs text-[#4B5563] mt-0.5">
                          {req.requester.fullName} · {t(`usage.${req.usageType}`)} ·{" "}
                          <span className="ltr-code">
                            {new Date(req.startTime).toLocaleString(locale, {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}
                          </span>
                        </div>
                      </div>
                      <StatusBadge kind="reservation" value="REQUESTED" />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="success"
                        disabled={decisionBusyId === req.id}
                        onClick={() => decidePending(req.id, "CONFIRM")}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{t("res.confirm")}</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={decisionBusyId === req.id}
                        onClick={() => decidePending(req.id, "REFUSE")}
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{t("res.refuse")}</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>

          {/* My Department's Allocated Rooms */}
          <SurfaceCard className="lg:col-span-5 p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-[#111827]">{t("dash.myDeptRooms")}</h2>
              <Link href="/rooms" className="text-xs font-semibold text-[#B91C1C] hover:underline">
                {t("nav.rooms")}
              </Link>
            </div>
            <div className="divide-y divide-[#E2E5EA]">
              {ds.myRooms.slice(0, 10).map((room) => (
                <Link
                  key={room.id}
                  href={`/rooms/${room.id}`}
                  className="py-2.5 flex items-center justify-between gap-2 hover:bg-[#F9FAFB] px-2 -mx-2 rounded-lg ui-transition"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#111827] truncate">
                      <span className="ltr-code text-[#B91C1C] me-1.5">{room.code}</span>
                      {pickName(room)}
                    </div>
                    <div className="text-xs text-[#4B5563]">
                      {pickName(room.building)} · {room.maxCapacity}
                    </div>
                  </div>
                  <StatusBadge kind="room" value={room.status} />
                </Link>
              ))}
            </div>
          </SurfaceCard>
        </div>
      </div>
    );
  }

  // =====================================================================
  // VIEW 4: ATS_STAFF — Maintenance & Fault Operations
  // =====================================================================
  if (data.roleView === "ATS_MAINTENANCE" && data.atsSummary) {
    const ats = data.atsSummary;
    return (
      <div className="space-y-6">
        <PageHeader
          leading={
            <div className="w-10 h-10 rounded-lg bg-[#FFF7ED] text-[#9A3412] flex items-center justify-center shrink-0">
              <Wrench className="w-5 h-5" />
            </div>
          }
          title={t("dash.atsTitle")}
          subtitle={t("dash.atsSubtitle")}
          actions={
            <>
              <ButtonLink href="/contracts" variant="secondary" size="sm">
                {t("nav.contracts")}
              </ButtonLink>
              <ButtonLink href="/maintenance/report" variant="primary" size="sm">
                <Plus className="w-4 h-4" />
                <span>{t("maint.reportFault")}</span>
              </ButtonLink>
            </>
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <StatCard label={t("maintStatus.REPORTED")} value={ats.reportedCount} tone="amber" />
          <StatCard label={t("maintStatus.IN_PROGRESS")} value={ats.inProgressCount} tone="red" />
          <StatCard label={t("maintStatus.ACCEPTED")} value={ats.acceptedCount} tone="emerald" />
          <StatCard label={t("cont.dueReminder")} value={ats.dueContractCount} />
        </div>

        <SurfaceCard className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#111827]">{t("maint.title")}</h2>
            <Link href="/maintenance" className="text-xs font-semibold text-[#B91C1C] hover:underline">
              {t("nav.maintenance")}
            </Link>
          </div>
          {ats.activeTickets.length === 0 ? (
            <EmptyState message={t("maint.empty")} />
          ) : (
            <div className="divide-y divide-[#E2E5EA]">
              {ats.activeTickets.map((tk) => (
                <Link
                  key={tk.id}
                  href={`/maintenance/${tk.id}`}
                  className="py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#F9FAFB] px-2 -mx-2 rounded-lg ui-transition"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#111827]">
                      <span className="ltr-code font-bold text-[#B91C1C] me-1.5">
                        {tk.ticketNumber}
                      </span>
                      {tk.room.code} — {tk.description}
                    </div>
                    <div className="text-xs text-[#4B5563] mt-0.5">
                      {tk.reporter.fullName} · {tk.progressPercent}%
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge kind="urgency" value={tk.urgency} />
                    <StatusBadge kind="maintenance" value={tk.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    );
  }

  // =====================================================================
  // VIEW 5: TEACHER / STUDENT / LAB_DIRECTOR — Room Search & My Requests
  // =====================================================================
  const reqSummary = data.requesterSummary;
  return (
    <div className="space-y-6">
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <DoorOpen className="w-5 h-5" />
          </div>
        }
        title={t("dash.requesterTitle")}
        subtitle={t("dash.requesterSubtitle")}
        actions={
          <>
            <ButtonLink href="/maintenance/report" variant="warning" size="sm">
              <Wrench className="w-4 h-4" />
              <span>{t("maint.reportFault")}</span>
            </ButtonLink>
            <ButtonLink href="/reservations/new" variant="primary" size="sm">
              <Plus className="w-4 h-4" />
              <span>{t("dash.bookRoom")}</span>
            </ButtonLink>
          </>
        }
      />

      {reqSummary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <StatCard label={t("dash.activeRooms")} value={reqSummary.eligibleRoomsCount} />
          <StatCard label={t("resStatus.REQUESTED")} value={reqSummary.myPendingCount} tone="amber" />
          <StatCard label={t("resStatus.CONFIRMED")} value={reqSummary.myConfirmedCount} tone="emerald" />
          <StatCard label={t("dash.openTickets")} value={reqSummary.myOpenFaults} />
        </div>
      )}

      {/* Room Finder */}
      <SurfaceCard className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-sm sm:text-base font-bold text-[#111827] flex items-center gap-2">
            <Search className="w-4 h-4 text-[#B91C1C]" />
            <span>{t("dash.quickFindTitle")}</span>
          </h2>
          <Link href="/rooms" className="text-xs font-semibold text-[#B91C1C] hover:underline">
            {t("rooms.title")}
          </Link>
        </div>

        <form onSubmit={findAvailableRooms} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={compactInputCls} />
          <input type="time" value={startHHMM} onChange={(e) => setStartHHMM(e.target.value)} className={compactInputCls} />
          <input type="time" value={endHHMM} onChange={(e) => setEndHHMM(e.target.value)} className={compactInputCls} />
          <input
            type="number"
            min={1}
            value={minCap}
            onChange={(e) => setMinCap(e.target.value)}
            placeholder={t("rooms.minCapacity")}
            className={compactInputCls}
          />
          <Button type="submit" variant="primary" disabled={searchingRooms}>
            <Search className="w-4 h-4" />
            <span>{t("dash.findRooms")}</span>
          </Button>
        </form>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {quickRooms.length === 0 ? (
            <p className="text-xs text-[#4B5563] col-span-full">{t("rooms.noResults")}</p>
          ) : (
            quickRooms.map((r) => (
              <Link
                key={r.id}
                href={`/reservations/new?roomId=${r.id}&date=${date}&start=${startHHMM}&end=${endHHMM}`}
                className="group surface-inset rounded-lg p-3.5 hover:border-[#B91C1C]/60 hover:bg-[#FEF2F2]/40 ui-transition flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#B91C1C] ltr-code">{r.code}</span>
                    {r.responsibleUnit && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white border border-[#E2E5EA] text-[#374151] ltr-code">
                        {r.responsibleUnit.code}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-[#111827] truncate mt-0.5">{pickName(r)}</div>
                  <div className="text-xs text-[#4B5563] truncate">
                    {pickName(r.building)} · {r.maxCapacity}
                  </div>
                </div>
                <CalendarCheck className="w-4 h-4 text-[#B91C1C] shrink-0" />
              </Link>
            ))
          )}
        </div>
      </SurfaceCard>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <SurfaceCard className="lg:col-span-7 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#111827]">{t("nav.myReservations")}</h2>
            <Link href="/reservations" className="text-xs font-semibold text-[#B91C1C] hover:underline inline-flex items-center gap-1">
              <span>{t("common.all")}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </Link>
          </div>
          {!data.upcomingBookings?.length ? (
            <p className="text-sm text-[#4B5563]">{t("res.empty")}</p>
          ) : (
            <div className="divide-y divide-[#E2E5EA]">
              {data.upcomingBookings.map((b) => (
                <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/reservations/${b.id}`} className="block text-sm font-semibold text-[#111827] hover:text-[#B91C1C]">
                      <span className="ltr-code font-bold text-[#B91C1C] me-1.5">{b.room.code}</span>
                      {b.purpose}
                    </Link>
                    <div className="text-xs text-[#4B5563] mt-0.5 ltr-code">
                      {new Date(b.startTime).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}
                    </div>
                  </div>
                  <StatusBadge kind="reservation" value={b.status} />
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard className="lg:col-span-5 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#111827] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#B91C1C]" />
              <span>{t("dash.recentNotifications")}</span>
            </h2>
            <Link href="/notifications" className="text-xs font-semibold text-[#B91C1C] hover:underline">
              {t("common.all")}
            </Link>
          </div>
          {!data.notifications?.length ? (
            <p className="text-sm text-[#4B5563]">{t("notif.empty")}</p>
          ) : (
            <div className="divide-y divide-[#E2E5EA]">
              {data.notifications.slice(0, 5).map((n) => (
                <Link key={n.id} href={n.linkUrl || "/notifications"} className="block py-2.5 text-xs hover:text-[#B91C1C]">
                  <div className={`font-semibold ${n.isRead ? "text-[#4B5563]" : "text-[#111827]"}`}>
                    {locale === "ar" ? n.titleAr : locale === "en" ? n.titleEn : n.titleFr}
                  </div>
                  <div className="text-[#6B7280] line-clamp-1 mt-0.5">
                    {locale === "ar" ? n.bodyAr : locale === "en" ? n.bodyEn : n.bodyFr}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string | number;
  tone?: "neutral" | "red" | "emerald" | "amber";
}) {
  const accent = {
    neutral: "border-t-[#4B5563]",
    red: "border-t-[#B91C1C]",
    emerald: "border-t-[#047857]",
    amber: "border-t-[#D97706]",
  }[tone];

  return (
    <div className={`surface-card rounded-xl p-4 border-t-2 ${accent}`}>
      <div className="text-2xl font-bold text-[#111827] ltr-code">{value}</div>
      <div className="text-xs font-medium text-[#4B5563] mt-1">{label}</div>
    </div>
  );
}
