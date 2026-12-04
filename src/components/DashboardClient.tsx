"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  DoorOpen,
  Layers,
  Play,
  Plus,
  Scale,
  Settings,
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
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";
import type { SessionUser } from "@/lib/permissions";

interface FacultyAggRow {
  facultyId: string | null;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  totalRooms: number;
  allocatedRooms: number;
  unallocatedRooms: number;
  bookedHours: number;
  availableHours: number;
  occupancyRate: number | null;
}

interface MaintenanceQueueItem {
  id: string;
  ticketNumber: string;
  description: string;
  urgency: string;
  status: string;
  isBlocking: boolean;
  isOverdue: boolean;
  isRecurrentAlert: boolean;
  escalationLevel: number;
  dueAt: string | null;
  room: { id: string; code: string; name: string; building: { code: string; name: string } };
  assignedAgent: { id: string; fullName: string } | null;
}

interface DashboardPayload {
  variant: "TB-01" | "TB-02" | "TB-03" | "TB-04" | "PERSONAL";
  role: string;
  campusNow: string;
  month?: string;
  kpis?: Record<string, number | boolean | null>;
  pendingRequests?: Array<{
    id: string;
    referenceCode: string;
    startTime: string;
    endTime: string;
    usageType: string;
    isEmd: boolean;
    purpose: string;
    room: { id: string; code: string; name: string };
    requester: { id: string; fullName: string };
  }>;
  deptRooms?: Array<{
    id: string;
    code: string;
    name: string;
    type: string;
    normalCapacity: number;
    examCapacity: number;
    status: string;
  }>;
  prioritizedQueue?: MaintenanceQueueItem[];
  contractsDueSoon?: Array<{
    id: string;
    contractCode: string;
    title: string;
    nextInspectionDate: string;
  }>;
  departmentsComparison?: Array<{
    id: string;
    code: string;
    name: string;
    exclusiveRoomsCount: number;
    sharedSlotsCount: number;
  }>;
  top5Rooms?: Array<{ roomId: string; code: string; name: string; occupancyRate: number | null }>;
  bottom5Rooms?: Array<{ roomId: string; code: string; name: string; occupancyRate: number | null }>;
  byFaculty?: FacultyAggRow[];
  centralAggregate?: FacultyAggRow | null;
  myUpcomingBookings?: Array<{
    id: string;
    referenceCode: string;
    startTime: string;
    endTime: string;
    usageType: string;
    status: string;
    purpose: string;
    room: { id: string; code: string; name: string };
  }>;
  pendingUsageDeclarations?: Array<{
    id: string;
    referenceCode: string;
    startTime: string;
    endTime: string;
    purpose: string;
    room: { id: string; code: string; name: string };
  }>;
  myFaultReports?: Array<{
    id: string;
    ticketNumber: string;
    description: string;
    urgency: string;
    status: string;
    room: { id: string; code: string; name: string };
  }>;
}

export function DashboardClient({ user }: { user: SessionUser }) {
  const { t, pickName } = useI18n();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard");
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  async function runScheduledJobsNow() {
    setActionMsg(null);
    const res = await fetch("/api/admin/jobs/run", { method: "POST" });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setActionMsg(
        `Tâches exécutées : ${d.remindersSent ?? 0} relance(s) H-48, ${d.escalatedLevel1 ?? 0} escalade(s) N1, ${d.escalatedLevel2 ?? 0} escalade(s) N2.`
      );
      await loadDashboard();
    }
  }

  async function advanceClockHours(addHours: number) {
    setActionMsg(null);
    const res = await fetch("/api/admin/clock/advance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ addHours }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setActionMsg(
        `Horloge démo (+${addHours}h -> décalage ${d.demoClockOffsetHours}h) : ${d.remindersSent} H-48, ${d.escalatedLevel1} Esc.1, ${d.escalatedLevel2} Esc.2.`
      );
      await loadDashboard();
    }
  }

  async function declareUsage(reservationId: string, usageStatus: "USED" | "NOT_USED") {
    const res = await fetch(`/api/reservations/${reservationId}/usage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usageStatus }),
    });
    if (res.ok) {
      setActionMsg(`Déclaration d'usage enregistrée (${usageStatus}).`);
      await loadDashboard();
    }
  }

  if (loading || !data) {
    return <LoadingSkeleton rows={5} />;
  }

  const canBook = !["STUDENT", "MAINTENANCE_MANAGER", "MAINTENANCE_AGENT", "ATS_STAFF"].includes(
    user.role
  );

  // TB-04 RECTORATE / N3
  if (data.variant === "TB-04") {
    const k = data.kpis || {};
    return (
      <div className="space-y-6">
        <PageHeader
          title={t("dash.rectorateTitle")}
          subtitle={`TB-04 — ${t("dash.rectorateSubtitle")} (${data.month})`}
          leading={<BarChart3 className="w-6 h-6 text-[#B91C1C]" />}
          actions={
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/rooms" variant="secondary" size="sm">
                <DoorOpen className="w-3.5 h-3.5" /> {t("nav.rooms")}
              </ButtonLink>
              <ButtonLink href="/settings" variant="secondary" size="sm">
                <Settings className="w-3.5 h-3.5" /> {t("nav.settings")}
              </ButtonLink>
              <ButtonLink href="/reports" variant="primary" size="sm">
                <BarChart3 className="w-3.5 h-3.5" /> {t("nav.reports")}
              </ButtonLink>
            </div>
          }
        />

        {actionMsg && <AlertBanner tone="success">{actionMsg}</AlertBanner>}

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280] font-medium">Facultés UBMA</div>
            <div className="text-2xl font-bold text-[#111827] mt-1">{String(k.facultiesCount ?? 8)}</div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280] font-medium">Total Salles (incl. Central)</div>
            <div className="text-2xl font-bold text-[#111827] mt-1">
              {String(k.totalRooms ?? 0)}{" "}
              <span className="text-xs font-normal text-[#4B5563]">({String(k.centralRoomsCount ?? 0)} central)</span>
            </div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280] font-medium">Taux réservé / réel</div>
            <div className="text-2xl font-bold text-[#B91C1C] mt-1">
              {k.occupancyRate ?? "N/A"}%{" "}
              <span className="text-sm font-semibold text-[#047857]">/ {k.actualOccupancyRate ?? "N/A"}%</span>
            </div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280] font-medium">Approbations Centrales N3</div>
            <div className="text-2xl font-bold text-[#111827] mt-1">{String(k.centralPendingApprovals ?? 0)}</div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280] font-medium">Alertes Critiques SLA/30j</div>
            <div className="text-2xl font-bold text-[#991B1B] mt-1">{String(k.criticalAlertsCount ?? 0)}</div>
          </SurfaceCard>
        </div>

        <SurfaceCard className="overflow-x-auto">
          <div className="px-4 py-3 border-b border-[#E2E5EA] flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#111827]">
              Réconciliation des 8 Facultés + Salles Centrales Rectorat
            </h2>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded bg-[#ECFDF5] text-[#065F46]">
              {k.reconciled ? "Totaux réconciliés ✓" : "Écart détecté"}
            </span>
          </div>
          <table className="w-full text-sm text-start border-collapse">
            <thead>
              <tr className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-xs font-semibold text-[#374151]">
                <th className="py-2.5 px-4 text-start">Code</th>
                <th className="py-2.5 px-4 text-start">Entité</th>
                <th className="py-2.5 px-4 text-end">Salles</th>
                <th className="py-2.5 px-4 text-end">Affectées</th>
                <th className="py-2.5 px-4 text-end">Réservé / Ouv.</th>
                <th className="py-2.5 px-4 text-end">Taux</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E5EA]">
              {(data.byFaculty || []).map((f) => (
                <tr key={f.code} className="hover:bg-[#F9FAFB]">
                  <td className="py-2.5 px-4 font-bold ltr-code">{f.code}</td>
                  <td className="py-2.5 px-4">{pickName(f)}</td>
                  <td className="py-2.5 px-4 text-end font-semibold">{f.totalRooms}</td>
                  <td className="py-2.5 px-4 text-end">{f.allocatedRooms}</td>
                  <td className="py-2.5 px-4 text-end ltr-code">
                    {f.bookedHours}h / {f.availableHours}h
                  </td>
                  <td className="py-2.5 px-4 text-end font-bold text-[#B91C1C]">
                    {f.occupancyRate === null ? "N/A" : `${f.occupancyRate}%`}
                  </td>
                </tr>
              ))}
              {data.centralAggregate && (
                <tr className="bg-[#FEF2F2]/40 font-semibold">
                  <td className="py-2.5 px-4 ltr-code">{data.centralAggregate.code}</td>
                  <td className="py-2.5 px-4">{pickName(data.centralAggregate)}</td>
                  <td className="py-2.5 px-4 text-end">{data.centralAggregate.totalRooms}</td>
                  <td className="py-2.5 px-4 text-end">—</td>
                  <td className="py-2.5 px-4 text-end ltr-code">
                    {data.centralAggregate.bookedHours}h / {data.centralAggregate.availableHours}h
                  </td>
                  <td className="py-2.5 px-4 text-end text-[#B91C1C]">
                    {data.centralAggregate.occupancyRate === null
                      ? "N/A"
                      : `${data.centralAggregate.occupancyRate}%`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </SurfaceCard>
      </div>
    );
  }

  // TB-02 MAINTENANCE MANAGER / AGENT
  if (data.variant === "TB-02") {
    const k = data.kpis || {};
    return (
      <div className="space-y-6">
        <PageHeader
          title="TB-02 — File Prioritaire Maintenance & SLA"
          subtitle="Tickets triés par dépassement SLA en tête, alertes panne récurrente (3e/30j) et escalades."
          leading={<Wrench className="w-6 h-6 text-[#B91C1C]" />}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={runScheduledJobsNow}>
                <Play className="w-3.5 h-3.5" /> {t("jobs.runNow")}
              </Button>
              <Button size="sm" variant="warning" onClick={() => advanceClockHours(25)}>
                <Clock className="w-3.5 h-3.5" /> +25h ({t("jobs.advanceClock")})
              </Button>
              <ButtonLink href="/maintenance" variant="primary" size="sm">
                {t("nav.maintenance")}
              </ButtonLink>
            </div>
          }
        />

        {actionMsg && <AlertBanner tone="success">{actionMsg}</AlertBanner>}

        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Tickets ouverts</div>
            <div className="text-2xl font-bold mt-1">{String(k.openTicketsCount ?? 0)}</div>
          </SurfaceCard>
          <SurfaceCard className="p-4 border-[#FECACA] bg-[#FEF2F2]/50">
            <div className="text-xs text-[#991B1B] font-semibold">SLA dépassés</div>
            <div className="text-2xl font-bold text-[#991B1B] mt-1">{String(k.overdueSlaCount ?? 0)}</div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Escalade Niv. 1</div>
            <div className="text-2xl font-bold mt-1">{String(k.escalated1Count ?? 0)}</div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Escalade Niv. 2</div>
            <div className="text-2xl font-bold text-[#B91C1C] mt-1">{String(k.escalated2Count ?? 0)}</div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Récurrences 30j</div>
            <div className="text-2xl font-bold text-[#9A3412] mt-1">{String(k.recurrentAlertsCount ?? 0)}</div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Contrats à échéance</div>
            <div className="text-2xl font-bold mt-1">{String(k.contractsDueSoonCount ?? 0)}</div>
          </SurfaceCard>
        </div>

        <SurfaceCard className="overflow-x-auto">
          <table className="w-full text-sm text-start border-collapse">
            <thead>
              <tr className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-xs font-semibold text-[#374151]">
                <th className="py-2.5 px-4 text-start">Ticket</th>
                <th className="py-2.5 px-4 text-start">Salle</th>
                <th className="py-2.5 px-4 text-start">Urgence & Impact</th>
                <th className="py-2.5 px-4 text-start">Statut & SLA</th>
                <th className="py-2.5 px-4 text-start">Agent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E5EA]">
              {(data.prioritizedQueue || []).map((tk) => (
                <tr key={tk.id} className={tk.isOverdue ? "bg-[#FEF2F2]/60" : "hover:bg-[#F9FAFB]"}>
                  <td className="py-2.5 px-4">
                    <Link href={`/maintenance/${tk.id}`} className="font-bold text-[#B91C1C] hover:underline ltr-code">
                      {tk.ticketNumber}
                    </Link>
                    <div className="text-xs text-[#4B5563] line-clamp-1">{tk.description}</div>
                  </td>
                  <td className="py-2.5 px-4 font-semibold ltr-code">{tk.room.code}</td>
                  <td className="py-2.5 px-4 space-y-1">
                    <StatusBadge kind="urgency" value={tk.urgency} />
                    <div className="flex flex-wrap gap-1">
                      {tk.isBlocking && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#FEF2F2] text-[#991B1B]">
                          {t("maint.blocking")}
                        </span>
                      )}
                      {tk.isRecurrentAlert && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#FFF7ED] text-[#9A3412]">
                          {t("maint.recurrent")}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 space-y-1">
                    <StatusBadge kind="maintenance" value={tk.status} />
                    {tk.isOverdue && (
                      <div className="text-[11px] font-bold text-[#991B1B]">
                        {t("maint.overdueSla")} (Esc.{tk.escalationLevel})
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-[#374151]">
                    {tk.assignedAgent?.fullName || "Non assigné"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SurfaceCard>
      </div>
    );
  }

  // TB-03 FACULTY N2 / FACULTY ROOM MANAGER
  if (data.variant === "TB-03") {
    const k = data.kpis || {};
    return (
      <div className="space-y-6">
        <PageHeader
          title={`TB-03 — ${t("dash.facultyTitle")}`}
          subtitle="Comparatif inter-départements, Top/Flop occupation, affectations semestrielles et arbitrages N2."
          leading={<Building2 className="w-6 h-6 text-[#B91C1C]" />}
          actions={
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/allocations" variant="primary" size="sm">
                <Layers className="w-3.5 h-3.5" /> {t("nav.allocations")}
              </ButtonLink>
              <ButtonLink href="/arbitration" variant="secondary" size="sm">
                <Scale className="w-3.5 h-3.5" /> {t("nav.arbitration")}
              </ButtonLink>
              <ButtonLink href="/reports" variant="secondary" size="sm">
                <BarChart3 className="w-3.5 h-3.5" /> {t("nav.reports")}
              </ButtonLink>
            </div>
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Salles Faculté</div>
            <div className="text-2xl font-bold mt-1">{String(k.totalRooms ?? 0)}</div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Réservé / Réel</div>
            <div className="text-2xl font-bold text-[#B91C1C] mt-1">
              {k.occupancyRate ?? "N/A"}%{" "}
              <span className="text-sm text-[#047857]">/ {k.actualOccupancyRate ?? "N/A"}%</span>
            </div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Arbitrages inter-dépt N2</div>
            <div className="text-2xl font-bold text-[#9A3412] mt-1">
              {String(k.pendingCrossDeptArbitrations ?? 0)}
            </div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Affectations Publiées / Brouillons</div>
            <div className="text-2xl font-bold mt-1">
              {String(k.publishedAllocationsCount ?? 0)} / {String(k.draftAllocationsCount ?? 0)}
            </div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Alertes Esc.2 & 30j</div>
            <div className="text-2xl font-bold text-[#991B1B] mt-1">{String(k.criticalAlertsCount ?? 0)}</div>
          </SurfaceCard>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SurfaceCard className="p-4 space-y-2">
            <h2 className="text-sm font-bold text-[#111827]">Départements de la faculté</h2>
            {(data.departmentsComparison || []).map((d) => (
              <div key={d.id} className="flex items-center justify-between py-2 border-b border-[#E2E5EA] last:border-0 text-sm">
                <div>
                  <span className="font-bold ltr-code">{d.code}</span> — {d.name}
                </div>
                <div className="text-xs text-[#4B5563]">
                  {d.exclusiveRoomsCount} excl. · {d.sharedSlotsCount} créneaux partagés
                </div>
              </div>
            ))}
          </SurfaceCard>

          <SurfaceCard className="p-4 space-y-2">
            <h2 className="text-sm font-bold text-[#111827]">Top 5 & Sous-utilisation</h2>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="font-semibold text-[#065F46] mb-1">Plus occupées</div>
                {(data.top5Rooms || []).map((r) => (
                  <div key={r.roomId} className="flex justify-between py-1 border-b border-[#F1F3F5]">
                    <span className="ltr-code font-medium">{r.code}</span>
                    <span>{r.occupancyRate ?? "N/A"}%</span>
                  </div>
                ))}
              </div>
              <div>
                <div className="font-semibold text-[#9A3412] mb-1">Moins occupées</div>
                {(data.bottom5Rooms || []).map((r) => (
                  <div key={r.roomId} className="flex justify-between py-1 border-b border-[#F1F3F5]">
                    <span className="ltr-code font-medium">{r.code}</span>
                    <span>{r.occupancyRate ?? "N/A"}%</span>
                  </div>
                ))}
              </div>
            </div>
          </SurfaceCard>
        </div>
      </div>
    );
  }

  // TB-01 DEPT_HEAD N1
  if (data.variant === "TB-01") {
    const k = data.kpis || {};
    return (
      <div className="space-y-6">
        <PageHeader
          title={`TB-01 — ${t("dash.deptHeadTitle")}`}
          subtitle={t("dash.deptHeadSubtitle")}
          leading={<ShieldCheck className="w-6 h-6 text-[#B91C1C]" />}
          actions={
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/approvals" variant="primary" size="sm">
                {t("nav.approvals")} ({String(k.pendingApprovalsCount ?? 0)})
              </ButtonLink>
              <ButtonLink href="/arbitration" variant="secondary" size="sm">
                {t("nav.arbitration")} ({String(k.pendingArbitrationsCount ?? 0)})
              </ButtonLink>
            </div>
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Salles affectées</div>
            <div className="text-2xl font-bold mt-1">
              {String(k.assignedRoomsCount ?? 0)}{" "}
              <span className="text-xs text-[#4B5563]">(+{String(k.sharedRoomsCount ?? 0)} part.)</span>
            </div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Demandes à valider</div>
            <div className="text-2xl font-bold text-[#B91C1C] mt-1">{String(k.pendingApprovalsCount ?? 0)}</div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Arbitrages</div>
            <div className="text-2xl font-bold mt-1">{String(k.pendingArbitrationsCount ?? 0)}</div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Réservé / Réel</div>
            <div className="text-2xl font-bold text-[#047857] mt-1">
              {k.reservedOccupancyRate ?? "N/A"}% / {k.actualOccupancyRate ?? "N/A"}%
            </div>
          </SurfaceCard>
          <SurfaceCard className="p-4">
            <div className="text-xs text-[#6B7280]">Pannes en cours</div>
            <div className="text-2xl font-bold mt-1">{String(k.openMaintenanceCount ?? 0)}</div>
          </SurfaceCard>
        </div>

        <SurfaceCard className="p-4 space-y-3">
          <h2 className="text-sm font-bold text-[#111827]">{t("dash.pendingQueue")}</h2>
          {(data.pendingRequests || []).length === 0 ? (
            <EmptyState message="Aucune demande en attente." />
          ) : (
            <div className="divide-y divide-[#E2E5EA]">
              {(data.pendingRequests || []).map((r) => (
                <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div>
                    <span className="font-bold ltr-code">{r.room.code}</span> — {r.purpose}{" "}
                    <span className="text-xs text-[#6B7280]">({r.requester.fullName})</span>
                    <div className="text-xs text-[#4B5563]">
                      {new Date(r.startTime).toLocaleString()} · {t(`usage.${r.usageType}`)}
                    </div>
                  </div>
                  <ButtonLink href="/approvals" size="sm" variant="secondary">
                    Statuer
                  </ButtonLink>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    );
  }

  // PERSONAL HOME (STUDENT A1, TEACHER A2, LAB_DIRECTOR N4)
  return (
    <div className="space-y-6">
      <PageHeader
        title={user.role === "STUDENT" ? "Espace Étudiant (A1) — Planning & Signalement" : t("dash.requesterTitle")}
        subtitle={
          user.role === "STUDENT"
            ? t("errors.studentCannotBook")
            : t("dash.requesterSubtitle")
        }
        leading={<CalendarDays className="w-6 h-6 text-[#B91C1C]" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/calendar" variant="secondary" size="sm">
              <CalendarDays className="w-3.5 h-3.5" /> {t("nav.calendar")}
            </ButtonLink>
            <ButtonLink href="/maintenance/report" variant="warning" size="sm">
              <AlertTriangle className="w-3.5 h-3.5" /> {t("maint.reportFault")}
            </ButtonLink>
            {canBook && (
              <ButtonLink href="/reservations/new" variant="primary" size="sm">
                <Plus className="w-3.5 h-3.5" /> {t("dash.bookRoom")}
              </ButtonLink>
            )}
          </div>
        }
      />

      {actionMsg && <AlertBanner tone="success">{actionMsg}</AlertBanner>}

      {(data.pendingUsageDeclarations || []).length > 0 && (
        <SurfaceCard className="p-4 border-[#FDE68A] bg-[#FFFBEB]/50 space-y-3">
          <h2 className="text-sm font-bold text-[#92400E]">{t("cal.declareUsage")} (RG-11)</h2>
          <div className="space-y-2">
            {(data.pendingUsageDeclarations || []).map((b) => (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-lg border border-[#FDE68A] text-sm">
                <div>
                  <span className="font-bold ltr-code">{b.room.code}</span> — {b.purpose}{" "}
                  <span className="text-xs text-[#6B7280]">({new Date(b.startTime).toLocaleDateString()})</span>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="success" onClick={() => declareUsage(b.id, "USED")}>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Utilisée
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => declareUsage(b.id, "NOT_USED")}>
                    <XCircle className="w-3.5 h-3.5" /> Non utilisée
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </SurfaceCard>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {canBook && (
          <SurfaceCard className="p-4 space-y-3">
            <h2 className="text-sm font-bold text-[#111827]">Mes prochaines réservations</h2>
            {(data.myUpcomingBookings || []).length === 0 ? (
              <EmptyState message={t("res.empty")} />
            ) : (
              <div className="divide-y divide-[#E2E5EA]">
                {(data.myUpcomingBookings || []).map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                    <div>
                      <Link href={`/reservations/${r.id}`} className="font-bold text-[#B91C1C] hover:underline ltr-code">
                        {r.room.code}
                      </Link>{" "}
                      — {r.purpose}
                      <div className="text-xs text-[#4B5563]">
                        {new Date(r.startTime).toLocaleString()} · {t(`usage.${r.usageType}`)}
                      </div>
                    </div>
                    <StatusBadge kind="reservation" value={r.status} />
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        )}

        <SurfaceCard className="p-4 space-y-3">
          <h2 className="text-sm font-bold text-[#111827]">Mes signalements de panne</h2>
          {(data.myFaultReports || []).length === 0 ? (
            <EmptyState message={t("maint.empty")} />
          ) : (
            <div className="divide-y divide-[#E2E5EA]">
              {(data.myFaultReports || []).map((f) => (
                <div key={f.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div>
                    <Link href={`/maintenance/${f.id}`} className="font-bold text-[#B91C1C] hover:underline ltr-code">
                      {f.ticketNumber}
                    </Link>{" "}
                    ({f.room.code}) — {f.description}
                  </div>
                  <StatusBadge kind="maintenance" value={f.status} />
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
}
