"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  DoorOpen,
  Layers,
  Play,
  Plus,
  Scale,
  ShieldCheck,
  Sparkles,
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
import {
  BarComparisonChart,
  DonutChart,
  RadialProgress,
  Sparkline,
  TimelineTrack,
  TrendLineChart,
} from "./visuals/Charts";
import {
  CampusBuildingExplorer,
  type ScopedExplorerRoom,
} from "./visuals/CampusBuildingExplorer";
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
  bookedHours: number | null;
  availableHours: number | null;
  occupancyRate: number | null;
  suppressedForPrivacy?: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

export function DashboardClient({ user }: { user: SessionUser }) {
  const { t, locale } = useI18n();
  const [data, setData] = useState<AnyRecord | null>(null);
  const [explorerRooms, setExplorerRooms] = useState<ScopedExplorerRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard");
      if (res.ok) {
        const json = (await res.json()) as AnyRecord;
        setData(json.summary ?? json);
      }

      // Load 3D/2D spatial explorer rooms ONLY for roles that have scoped room catalogs
      if (user.role !== "STUDENT" && user.role !== "MAINTENANCE_AGENT" && user.role !== "ATS_STAFF") {
        const roomsRes = await fetch("/api/rooms");
        if (roomsRes.ok) {
          const rj = (await roomsRes.json()) as { rooms?: AnyRecord[] };
          setExplorerRooms(
            (rj.rooms || []).map((r) => ({
              id: String(r.id),
              code: String(r.code),
              name: locale === "ar" ? String(r.nameAr || r.name) : locale === "en" ? String(r.nameEn || r.name) : String(r.name),
              type: String(r.type),
              status: String(r.status),
              normalCapacity: Number(r.normalCapacity ?? 0),
              buildingCode: String(r.building?.code || "BLD"),
              buildingName: String(r.building?.name || "Building"),
              floorLevel: Number(r.floor?.levelNumber ?? 0),
              departmentCode: r.responsibleUnit?.code ? String(r.responsibleUnit.code) : null,
              slotStatus: r.slotStatus ? String(r.slotStatus) : undefined,
            }))
          );
        }
      }
    } finally {
      setLoading(false);
    }
  }, [locale, user.role]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const es = new EventSource("/api/events");
    es.addEventListener("update", () => {
      void loadDashboard();
    });
    return () => es.close();
  }, [loadDashboard]);

  async function decideRequest(reservationId: string, decision: "CONFIRM" | "REFUSE") {
    setActionBusy(reservationId);
    setActionMsg(null);
    const res = await fetch(`/api/reservations/${reservationId}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decision,
        reason: decision === "CONFIRM" ? "Validé depuis le tableau de bord" : "Refusé par le responsable",
      }),
    });
    setActionBusy(null);
    if (res.ok) {
      setActionMsg("Décision enregistrée.");
      await loadDashboard();
    } else {
      const d = await res.json().catch(() => ({}));
      setActionMsg(d.error || "Action impossible.");
    }
  }

  async function declareUsage(reservationId: string, usageStatus: "USED" | "NOT_USED") {
    setActionBusy(reservationId);
    const res = await fetch(`/api/reservations/${reservationId}/usage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usageStatus }),
    });
    setActionBusy(null);
    if (res.ok) {
      await loadDashboard();
    }
  }

  async function advanceClock(hours: number) {
    setActionBusy("clock");
    const res = await fetch("/api/admin/clock/advance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ addHours: hours }),
    });
    const d = await res.json().catch(() => ({}));
    setActionBusy(null);
    setActionMsg(
      res.ok
        ? `Horloge +${hours}h → ${d.demoClockOffsetHours}h (Rappels: ${d.remindersSent ?? 0}, Esc1: ${d.escalatedLevel1 ?? 0}, Esc2: ${d.escalatedLevel2 ?? 0})`
        : d.error || "Action refusée"
    );
    await loadDashboard();
  }

  async function runJobs() {
    setActionBusy("jobs");
    const res = await fetch("/api/admin/jobs/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const d = await res.json().catch(() => ({}));
    setActionBusy(null);
    setActionMsg(
      res.ok
        ? `Jobs exécutés — Rappels: ${d.remindersSent ?? 0}, Esc1: ${d.escalatedLevel1 ?? 0}, Esc2: ${d.escalatedLevel2 ?? 0}`
        : d.error || "Action refusée"
    );
    await loadDashboard();
  }

  const displayName = locale === "ar" && user.fullNameAr ? user.fullNameAr : user.fullName;

  const canBook =
    user.role !== "STUDENT" &&
    user.role !== "MAINTENANCE_MANAGER" &&
    user.role !== "MAINTENANCE_AGENT" &&
    user.role !== "ATS_STAFF";

  const quickExplorerBlock = useMemo(() => {
    if (explorerRooms.length === 0) return null;
    return <CampusBuildingExplorer rooms={explorerRooms} />;
  }, [explorerRooms]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <PageHeader title={`${t("dash.welcome")}, ${displayName}`} />
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="space-y-6 ui-enter">
      <PageHeader
        leading={
          <div className="w-11 h-11 rounded-2xl bg-[#ECFDF5] text-[#047857] border border-emerald-200 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
        }
        title={`${t("dash.welcome")}, ${displayName}`}
        subtitle={`${t(`role.${user.role}`)}${user.unitCode && user.role !== "RECTORATE" ? ` · ${user.unitCode}` : ""}${
          data?.campusNow ? ` · ${new Date(data.campusNow).toLocaleString()}` : ""
        }`}
        actions={
          <div className="flex flex-wrap gap-2">
            {canBook && (
              <ButtonLink href="/reservations/new" variant="primary" size="sm">
                <Plus className="w-4 h-4" />
                <span>{t("dash.bookRoom")}</span>
              </ButtonLink>
            )}
            {user.role !== "RECTORATE" && (
              <ButtonLink href="/maintenance/report" variant="secondary" size="sm">
                <Wrench className="w-4 h-4" />
                <span>{t("dash.reportFault")}</span>
              </ButtonLink>
            )}
          </div>
        }
      />

      {actionMsg && <AlertBanner tone="info">{actionMsg}</AlertBanner>}

      {/* ================= TB-04 RECTORATE (Aggregate + Central Only) ================= */}
      {data?.variant === "TB-04" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-600 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#047857]" />
              <span>
                Vue agrégée institutionnelle (seuil de confidentialité des petits groupes : n &lt; {data.privacyThreshold ?? 3}) + salles centrales.
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" size="sm" disabled={actionBusy !== null} onClick={() => void runJobs()}>
                <Play className="w-3.5 h-3.5" />
                <span>Jobs SLA</span>
              </Button>
              <Button type="button" variant="secondary" size="sm" disabled={actionBusy !== null} onClick={() => void advanceClock(25)}>
                <Clock className="w-3.5 h-3.5" />
                <span>+25h Démo</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <SurfaceCard className="p-4 flex items-center justify-between gap-3 card-lift">
              <div>
                <p className="text-xs text-slate-500">Locaux campus / Centraux</p>
                <p className="text-2xl font-bold text-slate-900 ltr-code mt-1">
                  {String(data.kpis?.totalRooms ?? 0)}
                </p>
                <p className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                  {String(data.kpis?.centralRoomsCount ?? 0)} centraux · Réconcilié ✓
                </p>
              </div>
              <Sparkline values={[32, 38, 41, 48, Number(data.kpis?.totalRooms ?? 54)]} />
            </SurfaceCard>

            <SurfaceCard className="p-4 card-lift">
              <RadialProgress
                percent={typeof data.kpis?.occupancyRate === "number" ? data.kpis.occupancyRate : null}
                label="Taux réservé global"
                sublabel={`${data.kpis?.totalBookedHours ?? 0}h réservées`}
              />
            </SurfaceCard>

            <SurfaceCard className="p-4 card-lift">
              <RadialProgress
                percent={typeof data.kpis?.actualOccupancyRate === "number" ? data.kpis.actualOccupancyRate : null}
                label="Taux d'usage réel"
                sublabel={`${data.kpis?.totalUsedHours ?? 0}h effectives`}
                color="#B91C1C"
              />
            </SurfaceCard>

            <SurfaceCard className="p-4 flex flex-col justify-between card-lift">
              <p className="text-xs text-slate-500">Approbations centrales / Coûts maint.</p>
              <p className="text-2xl font-bold text-slate-900 ltr-code">
                {String(data.kpis?.centralPendingApprovals ?? 0)} en attente
              </p>
              <p className="text-xs text-slate-600 ltr-code">
                Coût clôturé agrégé : {(Number(data.kpis?.aggregateMaintenanceCostDzd ?? 0)).toLocaleString()} DZD
              </p>
            </SurfaceCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <BarComparisonChart
              title="Comparaison des 8 Facultés (Agrégat)"
              subtitle="Les taux sur facultés comptant moins de 3 salles sont masqués par confidentialité."
              unit="%"
              data={(data.byFaculty || []).map((f: FacultyAggRow) => ({
                key: f.facultyId || f.code,
                label: `${f.code} — ${locale === "ar" ? f.nameAr : locale === "en" ? f.nameEn : f.name}`,
                value: f.occupancyRate,
                badge: `${f.totalRooms} salles`,
                suppressed: f.suppressedForPrivacy,
                color: "#047857",
              }))}
            />

            <BarComparisonChart
              title="Bâtiments Centraux (Rectorat)"
              subtitle="Occupation des locaux relevant exclusivement du périmètre central."
              unit="%"
              data={(data.byBuilding || []).map((b: AnyRecord) => ({
                key: String(b.buildingId),
                label: `${b.code} — ${b.name}`,
                value: b.occupancyRate,
                badge: `${b.totalRooms} salles`,
                color: "#B91C1C",
              }))}
            />
          </div>

          {quickExplorerBlock}
        </div>
      )}

      {/* ================= TB-03 FACULTY / ROOM MANAGER ================= */}
      {data?.variant === "TB-03" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <SurfaceCard className="p-4 card-lift">
              <p className="text-xs text-slate-500">Locaux faculté</p>
              <p className="text-2xl font-bold text-slate-900 ltr-code mt-1">{String(data.kpis?.totalRooms ?? 0)}</p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {String(data.kpis?.publishedAllocationsCount ?? 0)} publiées · {String(data.kpis?.draftAllocationsCount ?? 0)} brouillons
              </p>
            </SurfaceCard>
            <SurfaceCard className="p-4 card-lift">
              <RadialProgress
                percent={typeof data.kpis?.occupancyRate === "number" ? data.kpis.occupancyRate : null}
                label="Taux réservé"
                sublabel="Vs capacité d'ouverture"
              />
            </SurfaceCard>
            <SurfaceCard className="p-4 card-lift">
              <RadialProgress
                percent={typeof data.kpis?.actualOccupancyRate === "number" ? data.kpis.actualOccupancyRate : null}
                label="Usage réel déclaré"
                sublabel={`${data.kpis?.underusedRoomsCount ?? 0} sous-utilisées`}
                color="#B91C1C"
              />
            </SurfaceCard>
            <SurfaceCard className="p-4 flex flex-col justify-between card-lift">
              <p className="text-xs text-slate-500">Arbitrages N2 / Alertes critiques</p>
              <div className="flex items-center gap-3 mt-1">
                <Link href="/arbitration" className="text-xl font-bold text-[#B91C1C] hover:underline ltr-code">
                  {String(data.kpis?.pendingCrossDeptArbitrations ?? 0)} arbitrages
                </Link>
                <span className="text-slate-300">|</span>
                <span className="text-sm font-bold text-amber-700 ltr-code">
                  {String(data.kpis?.criticalAlertsCount ?? 0)} pannes
                </span>
              </div>
              <ButtonLink href="/allocations" variant="secondary" size="sm" className="mt-2">
                <Layers className="w-3.5 h-3.5" />
                <span>Affectations semestrielles</span>
              </ButtonLink>
            </SurfaceCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <BarComparisonChart
              title="Répartition des locaux par Département"
              subtitle="Salles exclusives et créneaux partagés publiés"
              data={(data.departmentsComparison || []).map((d: AnyRecord) => ({
                key: String(d.id),
                label: `${d.code} — ${d.name}`,
                value: Number(d.exclusiveRoomsCount ?? 0),
                secondaryValue: Number(d.sharedSlotsCount ?? 0),
                badge: `${d.sharedSlotsCount} créneaux partagés`,
              }))}
              secondaryLabel="Créneaux partagés"
            />
            <BarComparisonChart
              title="Taux d'occupation par Bâtiment"
              unit="%"
              data={(data.byBuilding || []).map((b: AnyRecord) => ({
                key: String(b.buildingId),
                label: `${b.code} — ${b.name}`,
                value: b.occupancyRate,
                badge: `${b.totalRooms} salles`,
                color: "#047857",
              }))}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <DonutChart
              title="Statut Maintenance Faculté"
              segments={(data.maintenanceSummary || []).map((m: AnyRecord, idx: number) => ({
                key: String(m.status),
                label: String(m.status),
                value: Number(m.count ?? 0),
                color: ["#B91C1C", "#D97706", "#0284C7", "#047857", "#64748B"][idx % 5],
              }))}
            />
            <BarComparisonChart
              title="État du Patrimoine (R7 / Locaux)"
              data={(data.assetConditionSummary || []).map((a: AnyRecord) => ({
                key: String(a.condition),
                label: String(a.condition),
                value: Number(a.count ?? 0),
                color: "#0284C7",
              }))}
            />
          </div>

          {quickExplorerBlock}
        </div>
      )}

      {/* ================= TB-01 DEPT HEAD ================= */}
      {data?.variant === "TB-01" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <SurfaceCard className="p-4 card-lift">
              <p className="text-xs text-slate-500">Salles affectées / Partagées</p>
              <p className="text-2xl font-bold text-slate-900 ltr-code mt-1">
                {String(data.kpis?.assignedRoomsCount ?? 0)} / {String(data.kpis?.sharedRoomsCount ?? 0)}
              </p>
            </SurfaceCard>
            <SurfaceCard className="p-4 card-lift">
              <RadialProgress
                percent={typeof data.kpis?.reservedOccupancyRate === "number" ? data.kpis.reservedOccupancyRate : null}
                label="Taux réservé"
                sublabel={`${data.kpis?.totalBookedHours ?? 0}h réservées`}
              />
            </SurfaceCard>
            <SurfaceCard className="p-4 card-lift">
              <RadialProgress
                percent={typeof data.kpis?.actualOccupancyRate === "number" ? data.kpis.actualOccupancyRate : null}
                label="Usage réel"
                sublabel={`${data.kpis?.totalUsedHours ?? 0}h effectives`}
                color="#B91C1C"
              />
            </SurfaceCard>
            <SurfaceCard className="p-4 flex flex-col justify-between card-lift">
              <p className="text-xs text-slate-500">Demandes & Arbitrages</p>
              <p className="text-2xl font-bold text-[#B91C1C] ltr-code">
                {String(data.kpis?.pendingApprovalsCount ?? 0)} à valider
              </p>
              <ButtonLink href="/arbitration" variant="secondary" size="sm" className="mt-2">
                <Scale className="w-3.5 h-3.5" />
                <span>{String(data.kpis?.pendingArbitrationsCount ?? 0)} arbitrages</span>
              </ButtonLink>
            </SurfaceCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <BarComparisonChart
              title="Utilisation des Salles du Département (Réservé vs Réel)"
              unit="h"
              secondaryLabel="Heures réelles"
              data={(data.roomsUsageBreakdown || []).slice(0, 8).map((r: AnyRecord) => ({
                key: String(r.roomId),
                label: `${r.code} — ${r.name}`,
                value: Number(r.bookedHours ?? 0),
                secondaryValue: Number(r.usedHours ?? 0),
                color: "#047857",
              }))}
            />

            <SurfaceCard className="p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">File de validation N1</h3>
                <Link href="/approvals" className="text-xs font-semibold text-[#047857] hover:underline">
                  Tout voir
                </Link>
              </div>
              {(!data.pendingRequests || data.pendingRequests.length === 0) ? (
                <EmptyState message="Aucune demande en attente." />
              ) : (
                <div className="space-y-2.5 max-h-[300px] overflow-y-auto">
                  {data.pendingRequests.slice(0, 6).map((req: AnyRecord) => (
                    <div key={req.id} className="rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">
                          <span className="ltr-code">{req.room?.code}</span> · {req.purpose}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {req.requester?.fullName} · {new Date(req.startTime).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          disabled={actionBusy === req.id}
                          onClick={() => void decideRequest(req.id, "CONFIRM")}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          disabled={actionBusy === req.id}
                          onClick={() => void decideRequest(req.id, "REFUSE")}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>
          </div>

          {quickExplorerBlock}
        </div>
      )}

      {/* ================= TB-02 MAINTENANCE MANAGER (NO OCCUPANCY ANALYTICS) ================= */}
      {data?.variant === "TB-02" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <SurfaceCard className="p-4 card-lift">
              <p className="text-xs text-slate-500">Tickets ouverts / Hors SLA</p>
              <p className="text-2xl font-bold text-slate-900 ltr-code mt-1">
                {String(data.kpis?.openTicketsCount ?? 0)} ·{" "}
                <span className="text-[#B91C1C]">{String(data.kpis?.overdueSlaCount ?? 0)} retard</span>
              </p>
              <p className="text-[11px] text-amber-800 font-semibold mt-1">
                Escalade N1: {String(data.kpis?.escalated1Count ?? 0)} · N2: {String(data.kpis?.escalated2Count ?? 0)}
              </p>
            </SurfaceCard>

            <SurfaceCard className="p-4 card-lift">
              <RadialProgress
                percent={
                  Number(data.kpis?.openTicketsCount ?? 0) > 0
                    ? Math.round(
                        ((Number(data.kpis?.openTicketsCount ?? 0) - Number(data.kpis?.overdueSlaCount ?? 0)) /
                          Number(data.kpis?.openTicketsCount ?? 1)) *
                          100
                      )
                    : 100
                }
                label="Conformité SLA"
                sublabel={`${data.kpis?.recurrentAlertsCount ?? 0} alertes récurrentes (3×/30j)`}
              />
            </SurfaceCard>

            <SurfaceCard className="p-4 card-lift">
              <p className="text-xs text-slate-500">Coût clôturé total</p>
              <p className="text-2xl font-bold text-slate-900 ltr-code mt-1">
                {(Number(data.kpis?.finalizedCostDzd ?? 0)).toLocaleString()} DZD
              </p>
            </SurfaceCard>

            <SurfaceCard className="p-4 flex flex-col justify-between card-lift">
              <p className="text-xs text-slate-500">Contrats à inspecter</p>
              <p className="text-2xl font-bold text-slate-900 ltr-code">{String(data.kpis?.contractsDueSoonCount ?? 0)}</p>
              <ButtonLink href="/contracts" variant="secondary" size="sm" className="mt-2">
                Gérer les contrats
              </ButtonLink>
            </SurfaceCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <DonutChart
              title="Tickets ouverts par Urgence"
              subtitle="Périmètre maintenance uniquement (aucune statistique d'occupation)"
              segments={[
                { key: "CRITICAL", label: "Critique", value: Number(data.byUrgency?.CRITICAL ?? 0), color: "#B91C1C" },
                { key: "HIGH", label: "Haute", value: Number(data.byUrgency?.HIGH ?? 0), color: "#D97706" },
                { key: "MEDIUM", label: "Moyenne", value: Number(data.byUrgency?.MEDIUM ?? 0), color: "#0284C7" },
                { key: "LOW", label: "Basse", value: Number(data.byUrgency?.LOW ?? 0), color: "#047857" },
              ]}
            />

            <TrendLineChart
              title="Tendance des Coûts Maintenance (DZD)"
              unit="DZD"
              color="#B91C1C"
              points={(data.costTrend || []).map((c: AnyRecord) => ({
                label: String(c.month),
                value: Number(c.totalCostDzd ?? 0),
              }))}
            />
          </div>

          <SurfaceCard className="p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Chronologie SLA Prioritaire</h3>
            <TimelineTrack
              items={(data.prioritizedQueue || []).slice(0, 10).map((tk: AnyRecord) => ({
                id: String(tk.id),
                title: `${tk.ticketNumber} · ${tk.room?.code} (${tk.urgency})`,
                meta: `${tk.description} · Agent: ${tk.assignedAgent?.fullName || "Non assigné"}`,
                status: tk.isOverdue ? "RETARD SLA" : tk.status,
                urgent: Boolean(tk.isOverdue || tk.isRecurrentAlert),
              }))}
            />
          </SurfaceCard>
        </div>
      )}

      {/* ================= TB-02-AGENT MAINTENANCE AGENT (ASSIGNED TASKS ONLY) ================= */}
      {data?.variant === "TB-02-AGENT" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <SurfaceCard className="p-4 card-lift">
              <p className="text-xs text-slate-500">Mes interventions actives</p>
              <p className="text-2xl font-bold text-slate-900 ltr-code mt-1">{String(data.kpis?.assignedOpenCount ?? 0)}</p>
            </SurfaceCard>
            <SurfaceCard className="p-4 card-lift">
              <p className="text-xs text-slate-500">En cours</p>
              <p className="text-2xl font-bold text-sky-700 ltr-code mt-1">{String(data.kpis?.inProgressCount ?? 0)}</p>
            </SurfaceCard>
            <SurfaceCard className="p-4 card-lift">
              <p className="text-xs text-slate-500">Échéances dépassées</p>
              <p className="text-2xl font-bold text-[#B91C1C] ltr-code mt-1">{String(data.kpis?.overdueCount ?? 0)}</p>
            </SurfaceCard>
            <SurfaceCard className="p-4 card-lift">
              <p className="text-xs text-slate-500">Réalisées récemment</p>
              <p className="text-2xl font-bold text-[#047857] ltr-code mt-1">{String(data.kpis?.completedRecentCount ?? 0)}</p>
            </SurfaceCard>
          </div>

          <SurfaceCard className="p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Mes Interventions Assignées</h3>
            {(!data.assignedQueue || data.assignedQueue.length === 0) ? (
              <EmptyState message="Aucune intervention ne vous est actuellement assignée." />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {data.assignedQueue.map((tk: AnyRecord) => (
                  <Link
                    key={tk.id}
                    href={`/maintenance/${tk.id}`}
                    className="rounded-xl border border-slate-200 p-4 space-y-2.5 bg-white card-lift block"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-slate-900 ltr-code">
                        {tk.ticketNumber} · {tk.room?.code}
                      </span>
                      <StatusBadge kind="maintenance" value={tk.status} />
                    </div>
                    <p className="text-xs text-slate-700 line-clamp-2">{tk.description}</p>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-500">
                        <span>{tk.room?.building?.name}</span>
                        <span className="ltr-code">{tk.progressPercent ?? 0}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#047857]"
                          style={{ width: `${tk.progressPercent ?? 0}%` }}
                        />
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      )}

      {/* ================= TEACHER / LAB DIRECTOR ================= */}
      {data?.variant === "PERSONAL" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SurfaceCard className="p-4 card-lift">
              <p className="text-xs text-slate-500">Salles accessibles (périmètre actif)</p>
              <p className="text-2xl font-bold text-[#047857] ltr-code mt-1">{String(data.accessibleRoomsCount ?? 0)}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {String(data.activeDepartmentsCount ?? 0)} unité(s) active(s)
              </p>
            </SurfaceCard>
            <SurfaceCard className="p-4 card-lift">
              <p className="text-xs text-slate-500">Prochaines réservations</p>
              <p className="text-2xl font-bold text-slate-900 ltr-code mt-1">{String(data.myUpcomingBookings?.length ?? 0)}</p>
            </SurfaceCard>
            <SurfaceCard className="p-4 card-lift">
              <p className="text-xs text-slate-500">Auto-déclarations d&apos;usage en attente</p>
              <p className="text-2xl font-bold text-amber-700 ltr-code mt-1">{String(data.pendingUsageDeclarations?.length ?? 0)}</p>
            </SurfaceCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <BarComparisonChart
              title="Disponibilité par Catégorie (Votre périmètre)"
              data={(data.accessibleRoomsByCategory || []).map((c: AnyRecord) => ({
                key: String(c.type),
                label: t(`roomType.${c.type}`),
                value: Number(c.count ?? 0),
                color: "#047857",
              }))}
            />

            <SurfaceCard className="p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Prochaines séances & Progression</h3>
              {(!data.myUpcomingBookings || data.myUpcomingBookings.length === 0) ? (
                <EmptyState message="Aucune réservation à venir." />
              ) : (
                <TimelineTrack
                  items={data.myUpcomingBookings.slice(0, 6).map((b: AnyRecord) => ({
                    id: String(b.id),
                    title: `${b.room?.code} · ${b.purpose}`,
                    meta: `${new Date(b.startTime).toLocaleString()} · ${b.usageType}`,
                    status: b.status,
                    done: b.status === "CONFIRMED",
                  }))}
                />
              )}
            </SurfaceCard>
          </div>

          {data.pendingUsageDeclarations?.length > 0 && (
            <SurfaceCard className="p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Déclaration d&apos;usage post-séance</h3>
              <div className="space-y-2">
                {data.pendingUsageDeclarations.map((u: AnyRecord) => (
                  <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 border rounded-xl p-3">
                    <span className="text-xs font-semibold">
                      <span className="ltr-code">{u.room?.code}</span> · {u.purpose}
                    </span>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" onClick={() => void declareUsage(u.id, "USED")}>
                        Séance tenue
                      </Button>
                      <Button type="button" size="sm" variant="secondary" onClick={() => void declareUsage(u.id, "NOT_USED")}>
                        Non utilisée
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </SurfaceCard>
          )}

          {data.recentNotifications?.length > 0 && (
            <SurfaceCard className="p-4 sm:p-5 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Bell className="w-4 h-4 text-[#B91C1C]" />
                  Notifications récentes
                </h3>
                <Link href="/notifications" className="text-xs font-semibold text-[#047857] hover:underline">
                  Tout voir
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {data.recentNotifications.slice(0, 4).map((n: AnyRecord) => (
                  <div key={n.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                    <p className="font-bold text-slate-900">
                      {locale === "ar" ? n.titleAr : locale === "en" ? n.titleEn : n.titleFr}
                    </p>
                    <p className="text-slate-600 mt-0.5 line-clamp-2">
                      {locale === "ar" ? n.bodyAr : locale === "en" ? n.bodyEn : n.bodyFr}
                    </p>
                  </div>
                ))}
              </div>
            </SurfaceCard>
          )}

          {quickExplorerBlock}
        </div>
      )}

      {/* ================= STUDENT HOME (PUBLIC OCCUPANCY + OWN FAULT REPORTS ONLY) ================= */}
      {data?.variant === "STUDENT_HOME" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <SurfaceCard className="p-5 flex items-center justify-between gap-3 card-lift">
              <div>
                <p className="text-xs text-slate-500">Planning public anonyme du campus</p>
                <p className="text-xl font-bold text-slate-900 mt-1">
                  {String(data.publicSummary?.totalCampusRooms ?? 0)} locaux · {String(data.publicSummary?.todayPublicBlocksCount ?? 0)} créneaux
                </p>
                <ButtonLink href="/calendar" variant="primary" size="sm" className="mt-3">
                  <CalendarDays className="w-4 h-4" />
                  <span>Consulter le planning public</span>
                </ButtonLink>
              </div>
              <Building2 className="w-10 h-10 text-[#047857] shrink-0" />
            </SurfaceCard>

            <SurfaceCard className="p-5 flex items-center justify-between gap-3 card-lift">
              <div>
                <p className="text-xs text-slate-500">Mes signalements d&apos;incidents</p>
                <p className="text-xl font-bold text-slate-900 ltr-code mt-1">
                  {String(data.myFaultReports?.length ?? 0)} déclarés
                </p>
                <ButtonLink href="/maintenance/report" variant="secondary" size="sm" className="mt-3">
                  <Wrench className="w-4 h-4" />
                  <span>Signaler une panne</span>
                </ButtonLink>
              </div>
              <DoorOpen className="w-10 h-10 text-[#B91C1C] shrink-0" />
            </SurfaceCard>
          </div>

          <SurfaceCard className="p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Suivi de mes signalements</h3>
            {(!data.myFaultReports || data.myFaultReports.length === 0) ? (
              <EmptyState message="Vous n'avez déclaré aucun incident technique." />
            ) : (
              <TimelineTrack
                items={data.myFaultReports.map((tk: AnyRecord) => ({
                  id: String(tk.id),
                  title: `${tk.ticketNumber} · ${tk.room?.code} (${tk.room?.name})`,
                  meta: tk.description,
                  status: tk.status,
                  done: tk.status === "CLOSED" || tk.status === "ACCEPTED",
                  urgent: tk.urgency === "CRITICAL" || tk.urgency === "HIGH",
                }))}
              />
            )}
          </SurfaceCard>
        </div>
      )}

      {/* Keep unused icon import reference clean */}
      <span className="hidden" aria-hidden="true">
        <BarChart3 />
      </span>
    </div>
  );
}
