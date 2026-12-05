"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Database,
  Download,
  FileClock,
  Lock,
  LogOut,
  Play,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Users,
  Wrench,
} from "lucide-react";
import { useI18n } from "@/components/I18nProvider";
import type { Locale } from "@/lib/i18n/types";

type SectionId =
  | "browser"
  | "editors"
  | "diagnostics"
  | "seed"
  | "ops"
  | "users"
  | "audit"
  | "sql";

type EditorKind =
  | "timetable_slots"
  | "building_schedule"
  | "calendar_entry"
  | "system_settings"
  | "room_metadata"
  | "unit_metadata"
  | "feature_flags";

interface DeveloperProps {
  id: string;
  email: string;
  fullName: string;
  csrfToken: string;
  exp: number;
  mfaConfigured: boolean;
  nodeEnv: string;
  sqlEnabled: boolean;
}

const LABELS: Record<
  Locale,
  {
    rootCrumb: string;
    subtitle: string;
    logout: string;
    reasonLabel: string;
    reasonPlaceholder: string;
    dryRunBtn: string;
    applyBtn: string;
    confirmLabel: string;
    mfaActive: string;
    mfaGap: string;
    nav: Record<SectionId, string>;
  }
> = {
  fr: {
    rootCrumb: "Console Développeur",
    subtitle: "Administration technique protégée — Hors navigation universitaire",
    logout: "Fermer la session",
    reasonLabel: "Motif écrit obligatoire (audit immuable)",
    reasonPlaceholder: "Ex: Ajustement horaire validé suite au ticket #412...",
    dryRunBtn: "Prévisualiser (Dry-Run)",
    applyBtn: "Appliquer (avec audit)",
    confirmLabel: "Confirmation exacte requise",
    mfaActive: "MFA TOTP actif",
    mfaGap: "Écart MFA : mot de passe seul (définir DEV_CONSOLE_TOTP_SECRET pour TOTP)",
    nav: {
      browser: "Explorateur Données",
      editors: "Éditeurs Sûrs",
      diagnostics: "Diagnostics & Réparations",
      seed: "Backup & Reset Démo",
      ops: "Opérations & Santé",
      users: "Utilisateurs Univ.",
      audit: "Audit Développeur",
      sql: "SQL Lecture Seule",
    },
  },
  en: {
    rootCrumb: "Developer Console",
    subtitle: "Protected technical administration — Isolated from university navigation",
    logout: "Sign out",
    reasonLabel: "Mandatory written reason (immutable audit)",
    reasonPlaceholder: "e.g. Verified schedule correction per incident #412...",
    dryRunBtn: "Preview (Dry-Run)",
    applyBtn: "Apply Change",
    confirmLabel: "Exact confirmation required",
    mfaActive: "TOTP MFA active",
    mfaGap: "MFA Gap: password-only (set DEV_CONSOLE_TOTP_SECRET for TOTP)",
    nav: {
      browser: "Data Browser",
      editors: "Safe Editors",
      diagnostics: "Diagnostics & Repairs",
      seed: "Backup & Demo Reset",
      ops: "Operations & Health",
      users: "University Users",
      audit: "Developer Audit",
      sql: "Read-Only SQL",
    },
  },
  ar: {
    rootCrumb: "وحدة تحكم المطورين",
    subtitle: "إدارة تقنية محمية — معزولة عن واجهات الجامعة",
    logout: "إنهاء الجلسة",
    reasonLabel: "سبب مكتوب إلزامي (سجل تدقيق غير قابل للتعديل)",
    reasonPlaceholder: "مثال: تعديل التوقيت المعتمد بعد البلاغ #412...",
    dryRunBtn: "معاينة قبل التنفيذ (Dry-Run)",
    applyBtn: "تطبيق التغيير",
    confirmLabel: "التأكيد الدقيق مطلوب",
    mfaActive: "التحقق الثنائي TOTP مفعل",
    mfaGap: "فجوة MFA: كلمة المرور فقط (اضبط DEV_CONSOLE_TOTP_SECRET)",
    nav: {
      browser: "متصفح البيانات",
      editors: "محررات آمنة",
      diagnostics: "التشخيص والإصلاح",
      seed: "النسخ الاحتياطي وإعادة الضبط",
      ops: "العمليات والصحة",
      users: "مستخدمو الجامعة",
      audit: "سجل تدقيق المطور",
      sql: "SQL للقراءة فقط",
    },
  },
};

export function DevConsoleClient({ developer }: { developer: DeveloperProps }) {
  const router = useRouter();
  const { locale, setLocale } = useI18n();
  const t = LABELS[locale];

  const [section, setSection] = useState<SectionId>("browser");
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [remainingMin, setRemainingMin] = useState<number>(20);

  // Browser state
  const [tables, setTables] = useState<Array<{ id: string; label: string; description: string }>>([]);
  const [selectedTable, setSelectedTable] = useState<string>("rooms");
  const [browserQ, setBrowserQ] = useState("");
  const [browserPage, setBrowserPage] = useState(1);
  const [browserData, setBrowserData] = useState<{
    total: number;
    page: number;
    pageSize: number;
    rows: Array<Record<string, unknown>>;
  } | null>(null);
  const [inspectedRow, setInspectedRow] = useState<Record<string, unknown> | null>(null);

  // Editors state
  const [editorTab, setEditorTab] = useState<EditorKind>("timetable_slots");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [editorsState, setEditorsState] = useState<any>(null);
  const [editorReason, setEditorReason] = useState("");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [editorPreview, setEditorPreview] = useState<any>(null);
  const [slotsDraft, setSlotsDraft] = useState<
    Array<{ id: string; slotOrder: number; code: string; label: string; startTime: string; endTime: string; isBreak: boolean; isActive: boolean }>
  >([]);
  const [schedDraft, setSchedDraft] = useState({ buildingId: "", dayOfWeek: 0, openTime: "07:30", closeTime: "18:30", isClosed: false });
  const [calDraft, setCalDraft] = useState({ code: "", title: "", titleEn: "", titleAr: "", type: "HOLIDAY", startDate: "2026-12-20", endDate: "2026-12-20" });
  const [settingsDraft, setSettingsDraft] = useState({
    openingHour: "07:30",
    closingHour: "18:30",
    minLeadHours: 24,
    maxLeadDays: 90,
    reminderHours: 48,
    slaUrgentHours: 24,
    slaImportantHours: 72,
    slaNormalHours: 168,
    underusedThresholdPercent: 30,
    priorityOrderText: "",
    enforceOpeningHours: true,
  });
  const [roomDraft, setRoomDraft] = useState({
    id: "",
    name: "",
    normalCapacity: 30,
    maxCapacity: 30,
    examCapacity: 15,
    status: "AVAILABLE",
    wheelchairAccess: false,
    freeUseEligible: false,
    externalRentEligible: false,
    hourlyRateDzd: "",
  });
  const [unitDraft, setUnitDraft] = useState({ id: "", name: "", nameEn: "", nameAr: "" });

  // Diagnostics state
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [diagData, setDiagData] = useState<any>(null);
  const [diagAction, setDiagAction] = useState<"CANCEL_RESERVATION" | "SYNC_ROOM_MAINTENANCE_STATUS" | "RESEND_NOTIFICATION" | "RECOMPUTE_METRICS">("RECOMPUTE_METRICS");
  const [diagTargetId, setDiagTargetId] = useState("");
  const [diagConfirm, setDiagConfirm] = useState("");
  const [diagReason, setDiagReason] = useState("");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [diagPreview, setDiagPreview] = useState<any>(null);

  // Seed & Backup state
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [seedInfo, setSeedInfo] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [lastBackupDownload, setLastBackupDownload] = useState<any>(null);
  const [backupAck, setBackupAck] = useState(false);
  const [resetConfirm, setResetConfirm] = useState("");
  const [resetReason, setResetReason] = useState("");

  // Ops state
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [opsData, setOpsData] = useState<any>(null);
  const [opsReason, setOpsReason] = useState("");
  const [opsAddHours, setOpsAddHours] = useState(2);
  const [opsTestEmail, setOpsTestEmail] = useState(developer.email);

  // Users state
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [usersData, setUsersData] = useState<any>(null);
  const [usersQ, setUsersQ] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [editUserRole, setEditUserRole] = useState("TEACHER");
  const [editUserUnitId, setEditUserUnitId] = useState("");
  const [editUserActive, setEditUserActive] = useState(true);
  const [editUserConfirm, setEditUserConfirm] = useState("");
  const [editUserReason, setEditUserReason] = useState("");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [userPreview, setUserPreview] = useState<any>(null);
  const [newUserDraft, setNewUserDraft] = useState({ email: "", fullName: "", password: "", role: "TEACHER", unitId: "" });

  // Audit state
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [auditData, setAuditData] = useState<any>(null);
  const [auditQ, setAuditQ] = useState("");
  const [auditOutcome, setAuditOutcome] = useState("");

  // SQL state
  const [sqlText, setSqlText] = useState("SELECT code, name, type, normal_capacity FROM rooms ORDER BY code LIMIT 20");
  const [sqlReason, setSqlReason] = useState("");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [sqlResult, setSqlResult] = useState<any>(null);

  useEffect(() => {
    const updateTtl = () =>
      setRemainingMin(Math.max(0, Math.ceil((developer.exp * 1000 - Date.now()) / 60000)));
    updateTtl();
    const id = setInterval(updateTtl, 30_000);
    return () => clearInterval(id);
  }, [developer.exp]);

  const devFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers || {});
      if (init?.method && init.method !== "GET") {
        headers.set("Content-Type", "application/json");
        headers.set("x-dev-csrf", developer.csrfToken);
      }
      const res = await fetch(url, { ...init, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
      }
      return data;
    },
    [developer.csrfToken]
  );

  const loadBrowser = useCallback(async () => {
    const params = new URLSearchParams({
      table: selectedTable,
      page: String(browserPage),
      pageSize: "15",
      ...(browserQ.trim() ? { q: browserQ.trim() } : {}),
    });
    const d = (await devFetch(`/api/dev-console/browser?${params.toString()}`)) as {
      tables: Array<{ id: string; label: string; description: string }>;
      total: number;
      page: number;
      pageSize: number;
      rows: Array<Record<string, unknown>>;
    };
    setTables(d.tables);
    setBrowserData({ total: d.total, page: d.page, pageSize: d.pageSize, rows: d.rows });
  }, [browserPage, browserQ, devFetch, selectedTable]);

  const loadEditors = useCallback(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d = (await devFetch("/api/dev-console/editors")) as any;
    setEditorsState(d);
    setSlotsDraft(d.timetableSlots || []);
    if (d.buildings?.length > 0) {
      setSchedDraft((prev) => (prev.buildingId ? prev : { ...prev, buildingId: d.buildings[0].id }));
    }
    if (d.systemSettings) {
      setSettingsDraft({
        openingHour: d.systemSettings.openingHour,
        closingHour: d.systemSettings.closingHour,
        minLeadHours: d.systemSettings.minLeadHours,
        maxLeadDays: d.systemSettings.maxLeadDays,
        reminderHours: d.systemSettings.reminderHours,
        slaUrgentHours: d.systemSettings.slaUrgentHours,
        slaImportantHours: d.systemSettings.slaImportantHours,
        slaNormalHours: d.systemSettings.slaNormalHours,
        underusedThresholdPercent: d.systemSettings.underusedThresholdPercent,
        priorityOrderText: (d.systemSettings.priorityOrder || []).join(", "),
        enforceOpeningHours: Boolean(d.systemSettings.enforceOpeningHours),
      });
    }
    if (d.rooms?.length > 0 && !roomDraft.id) {
      const r0 = d.rooms[0];
      setRoomDraft({
        id: r0.id,
        name: r0.name,
        normalCapacity: r0.normalCapacity,
        maxCapacity: r0.maxCapacity,
        examCapacity: r0.examCapacity,
        status: r0.status,
        wheelchairAccess: r0.wheelchairAccess,
        freeUseEligible: r0.freeUseEligible,
        externalRentEligible: r0.externalRentEligible,
        hourlyRateDzd: r0.hourlyRateDzd == null ? "" : String(r0.hourlyRateDzd),
      });
    }
    if (d.units?.length > 0 && !unitDraft.id) {
      const u0 = d.units[0];
      setUnitDraft({ id: u0.id, name: u0.name, nameEn: u0.nameEn, nameAr: u0.nameAr });
    }
  }, [devFetch, roomDraft.id, unitDraft.id]);

  const loadActiveSection = useCallback(async () => {
    setBanner(null);
    try {
      if (section === "browser") await loadBrowser();
      else if (section === "editors") await loadEditors();
      else if (section === "diagnostics") setDiagData(await devFetch("/api/dev-console/diagnostics"));
      else if (section === "seed") setSeedInfo(await devFetch("/api/dev-console/seed"));
      else if (section === "ops") setOpsData(await devFetch("/api/dev-console/ops"));
      else if (section === "users") {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const d = (await devFetch(`/api/dev-console/users?q=${encodeURIComponent(usersQ)}`)) as any;
        setUsersData(d);
      } else if (section === "audit") {
        const params = new URLSearchParams({
          ...(auditQ ? { q: auditQ } : {}),
          ...(auditOutcome ? { outcome: auditOutcome } : {}),
        });
        setAuditData(await devFetch(`/api/dev-console/audit?${params.toString()}`));
      }
    } catch (err) {
      setBanner({ kind: "err", text: err instanceof Error ? err.message : "Load error" });
    }
  }, [auditOutcome, auditQ, devFetch, loadBrowser, loadEditors, section, usersQ]);

  useEffect(() => {
    void loadActiveSection();
  }, [loadActiveSection]);

  async function handleLogout() {
    try {
      await devFetch("/api/dev-console/auth/logout", { method: "POST", body: JSON.stringify({}) });
    } finally {
      router.push("/dev-console/login");
      router.refresh();
    }
  }

  function buildEditorPayload(): Record<string, unknown> {
    if (editorTab === "timetable_slots") return { slots: slotsDraft };
    if (editorTab === "building_schedule") return schedDraft;
    if (editorTab === "calendar_entry") return calDraft;
    if (editorTab === "system_settings") {
      return {
        openingHour: settingsDraft.openingHour,
        closingHour: settingsDraft.closingHour,
        minLeadHours: Number(settingsDraft.minLeadHours),
        maxLeadDays: Number(settingsDraft.maxLeadDays),
        reminderHours: Number(settingsDraft.reminderHours),
        slaUrgentHours: Number(settingsDraft.slaUrgentHours),
        slaImportantHours: Number(settingsDraft.slaImportantHours),
        slaNormalHours: Number(settingsDraft.slaNormalHours),
        underusedThresholdPercent: Number(settingsDraft.underusedThresholdPercent),
        priorityOrder: settingsDraft.priorityOrderText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      };
    }
    if (editorTab === "feature_flags") {
      return { enforceOpeningHours: settingsDraft.enforceOpeningHours };
    }
    if (editorTab === "room_metadata") {
      return {
        ...roomDraft,
        hourlyRateDzd: roomDraft.hourlyRateDzd === "" ? null : Number(roomDraft.hourlyRateDzd),
      };
    }
    return unitDraft;
  }

  async function submitEditor(dryRun: boolean) {
    setBanner(null);
    try {
      const res = await devFetch("/api/dev-console/editors", {
        method: "POST",
        body: JSON.stringify({
          kind: editorTab,
          dryRun,
          reason: editorReason,
          payload: buildEditorPayload(),
        }),
      });
      if (dryRun) {
        setEditorPreview(res);
        setBanner({ kind: "ok", text: `Dry-run completed. Affected records: ${(res as { affectedCount?: number }).affectedCount ?? 0}` });
      } else {
        setEditorPreview(null);
        setEditorReason("");
        setBanner({ kind: "ok", text: "Change applied cleanly inside database transaction & recorded in immutable audit log." });
        await loadEditors();
      }
    } catch (err) {
      setBanner({ kind: "err", text: err instanceof Error ? err.message : "Editor error" });
    }
  }

  async function submitDiagnostic(dryRun: boolean) {
    setBanner(null);
    try {
      const res = await devFetch("/api/dev-console/diagnostics", {
        method: "POST",
        body: JSON.stringify({
          action: diagAction,
          targetId: diagTargetId,
          confirmText: diagConfirm,
          reason: diagReason,
          dryRun,
        }),
      });
      if (dryRun) {
        setDiagPreview(res);
      } else {
        setDiagPreview(null);
        setDiagReason("");
        setDiagConfirm("");
        setBanner({ kind: "ok", text: "Domain repair completed and logged." });
        setDiagData(await devFetch("/api/dev-console/diagnostics"));
      }
    } catch (err) {
      setBanner({ kind: "err", text: err instanceof Error ? err.message : "Repair failed" });
    }
  }

  async function handleJsonBackup() {
    setBanner(null);
    try {
      const res = (await devFetch("/api/dev-console/backup", {
        method: "POST",
        body: JSON.stringify({ reason: "Manual JSON backup snapshot via Developer Console" }),
      })) as { filename: string; jsonString: string; sha256: string; counts: Record<string, number> };
      setLastBackupDownload(res);
      const blob = new Blob([res.jsonString], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
      setBanner({ kind: "ok", text: `Verified JSON backup created (${res.filename}, SHA-256: ${res.sha256.slice(0, 12)}...).` });
      setSeedInfo(await devFetch("/api/dev-console/seed"));
    } catch (err) {
      setBanner({ kind: "err", text: err instanceof Error ? err.message : "Backup failed" });
    }
  }

  async function handleDemoReset() {
    setBanner(null);
    try {
      await devFetch("/api/dev-console/seed", {
        method: "POST",
        body: JSON.stringify({
          confirmText: resetConfirm,
          backupAcknowledged: backupAck,
          reason: resetReason,
        }),
      });
      setResetConfirm("");
      setResetReason("");
      setBackupAck(false);
      setBanner({ kind: "ok", text: "Non-production demo fixtures reset. DEVELOPER account and audit logs preserved." });
      setSeedInfo(await devFetch("/api/dev-console/seed"));
    } catch (err) {
      setBanner({ kind: "err", text: err instanceof Error ? err.message : "Demo reset rejected" });
    }
  }

  async function triggerOps(action: "RUN_SCHEDULED_JOBS" | "ADVANCE_DEMO_CLOCK" | "SEND_TEST_EMAIL") {
    setBanner(null);
    try {
      const res = await devFetch("/api/dev-console/ops", {
        method: "POST",
        body: JSON.stringify({
          action,
          addHours: Number(opsAddHours),
          recipientEmail: opsTestEmail,
          reason: opsReason,
        }),
      });
      setOpsReason("");
      setBanner({ kind: "ok", text: `${action} succeeded: ${JSON.stringify((res as { data?: unknown }).data)}` });
      setOpsData(await devFetch("/api/dev-console/ops"));
    } catch (err) {
      setBanner({ kind: "err", text: err instanceof Error ? err.message : "Ops action failed" });
    }
  }

  async function submitUserUpdate(dryRun: boolean) {
    setBanner(null);
    try {
      const res = await devFetch("/api/dev-console/users", {
        method: "POST",
        body: JSON.stringify({
          action: "UPDATE_USER",
          userId: selectedUserId,
          role: editUserRole,
          unitId: editUserUnitId || null,
          isActive: editUserActive,
          confirmText: editUserConfirm,
          reason: editUserReason,
          dryRun,
        }),
      });
      if (dryRun) {
        setUserPreview(res);
      } else {
        setUserPreview(null);
        setEditUserConfirm("");
        setEditUserReason("");
        setBanner({ kind: "ok", text: "University user updated and logged." });
        setUsersData(await devFetch(`/api/dev-console/users?q=${encodeURIComponent(usersQ)}`));
      }
    } catch (err) {
      setBanner({ kind: "err", text: err instanceof Error ? err.message : "User update failed" });
    }
  }

  async function submitCreateTestUser(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      await devFetch("/api/dev-console/users", {
        method: "POST",
        body: JSON.stringify({
          action: "CREATE_TEST_USER",
          ...newUserDraft,
          unitId: newUserDraft.unitId || null,
          reason: editUserReason,
        }),
      });
      setNewUserDraft({ email: "", fullName: "", password: "", role: "TEACHER", unitId: "" });
      setEditUserReason("");
      setBanner({ kind: "ok", text: "Non-prod test university user created & audited." });
      setUsersData(await devFetch(`/api/dev-console/users?q=${encodeURIComponent(usersQ)}`));
    } catch (err) {
      setBanner({ kind: "err", text: err instanceof Error ? err.message : "User creation rejected" });
    }
  }

  async function submitReadOnlySql(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await devFetch("/api/dev-console/sql", {
        method: "POST",
        body: JSON.stringify({ sql: sqlText, reason: sqlReason }),
      });
      setSqlResult(res);
      setBanner({ kind: "ok", text: `Read-only SQL executed (${((res as { rows?: unknown[] }).rows || []).length} rows returned).` });
    } catch (err) {
      setBanner({ kind: "err", text: err instanceof Error ? err.message : "SQL rejected" });
    }
  }

  const navItems: Array<{ id: SectionId; icon: React.ComponentType<{ className?: string }> }> = useMemo(
    () => [
      { id: "browser", icon: Database },
      { id: "editors", icon: Settings },
      { id: "diagnostics", icon: Wrench },
      { id: "seed", icon: Download },
      { id: "ops", icon: Activity },
      { id: "users", icon: Users },
      { id: "audit", icon: FileClock },
      { id: "sql", icon: Terminal },
    ],
    []
  );

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top restricted header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950 text-white">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img src="/brand/ubma-logo.png" alt="UBMA" className="h-8 w-8 rounded bg-white p-0.5 object-contain shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base font-bold truncate">{t.rootCrumb}</h1>
                <span className="rounded bg-red-600/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                  {developer.nodeEnv}
                </span>
                <span className="rounded bg-slate-800 border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300">
                  TTL ~{remainingMin}m
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate">{t.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] ${
                developer.mfaConfigured
                  ? "bg-emerald-950 text-emerald-300 border border-emerald-700"
                  : "bg-amber-950 text-amber-300 border border-amber-700"
              }`}
            >
              {developer.mfaConfigured ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
              <span className="hidden md:inline">{developer.mfaConfigured ? t.mfaActive : t.mfaGap}</span>
              <span className="md:hidden">{developer.mfaConfigured ? "MFA ON" : "MFA GAP"}</span>
            </span>

            <div className="flex items-center rounded border border-slate-700 overflow-hidden" role="group" aria-label="Language">
              {(["fr", "en", "ar"] as const).map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setLocale(loc)}
                  className={`px-2 py-1 text-[11px] font-semibold ${
                    locale === loc ? "bg-[#047857] text-white" : "bg-slate-900 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {loc.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-red-700 px-3 py-1.5 text-xs font-medium text-white transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.logout}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main layout */}
      <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 flex-1 grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5">
        {/* Sidebar nav (desktop) & mobile picker */}
        <aside className="space-y-2">
          <div className="lg:hidden">
            <label htmlFor="dev-mobile-nav" className="sr-only">
              Section
            </label>
            <select
              id="dev-mobile-nav"
              value={section}
              onChange={(e) => setSection(e.target.value as SectionId)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
            >
              {navItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {t.nav[item.id]}
                </option>
              ))}
            </select>
          </div>

          <nav aria-label="Developer sections" className="hidden lg:flex flex-col gap-1 surface-card rounded-xl border border-slate-200 p-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-start text-sm font-medium transition ${
                    active
                      ? "bg-[#047857] text-white"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t.nav[item.id]}</span>
                </button>
              );
            })}
          </nav>

          <div className="hidden lg:block rounded-xl border border-slate-200 bg-white p-3 text-xs space-y-1">
            <p className="font-semibold text-slate-800 truncate">{developer.fullName}</p>
            <p className="text-slate-500 truncate">{developer.email}</p>
            <p className="text-[11px] text-emerald-700 font-medium">Role: DEVELOPER</p>
          </div>
        </aside>

        {/* Active workspace */}
        <main className="min-w-0 space-y-4">
          {/* Breadcrumbs */}
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-slate-600">
            <span className="font-semibold text-slate-900">{t.rootCrumb}</span>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="text-[#047857] font-semibold">{t.nav[section]}</span>
          </nav>

          {banner && (
            <div
              role="status"
              className={`rounded-lg border px-4 py-2.5 text-xs flex items-start gap-2 ${
                banner.kind === "ok"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : "bg-red-50 border-red-200 text-red-900"
              }`}
            >
              {banner.kind === "ok" ? <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" /> : <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />}
              <span className="break-all">{banner.text}</span>
            </div>
          )}

          {/* 1. DATA BROWSER */}
          {section === "browser" && (
            <section className="surface-card rounded-xl border border-slate-200 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold">{t.nav.browser}</h2>
                  <p className="text-xs text-slate-500">Read-only by default. Password hashes, API keys, and webhooks are masked.</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadBrowser()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[240px_1fr_auto] gap-2">
                <select
                  aria-label="Select table"
                  value={selectedTable}
                  onChange={(e) => {
                    setSelectedTable(e.target.value);
                    setBrowserPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                >
                  {tables.map((tbl) => (
                    <option key={tbl.id} value={tbl.id}>
                      {tbl.label} ({tbl.id})
                    </option>
                  ))}
                </select>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Filter table..."
                    value={browserQ}
                    onChange={(e) => setBrowserQ(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBrowserPage(1);
                    void loadBrowser();
                  }}
                  className="rounded-lg bg-[#047857] hover:bg-[#065f46] text-white px-4 py-2 text-xs font-semibold"
                >
                  Search
                </button>
              </div>

              {!browserData ? (
                <div className="rounded-lg border border-slate-200 p-6 text-center text-xs text-slate-500">
                  Loading records...
                </div>
              ) : browserData.rows.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                  No rows match this query in <code>{selectedTable}</code>.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        {browserData?.rows[0] &&
                          Object.keys(browserData.rows[0])
                            .slice(0, 6)
                            .map((k) => (
                              <th key={k} className="px-3 py-2 font-semibold text-slate-700 whitespace-nowrap">
                                {k}
                              </th>
                            ))}
                        <th className="px-3 py-2 font-semibold text-slate-700">Inspect</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {browserData?.rows.map((row, idx) => (
                        <tr key={String(row.id ?? idx)} className="hover:bg-slate-50">
                          {Object.keys(browserData.rows[0] || {})
                            .slice(0, 6)
                            .map((k) => (
                              <td key={k} className="px-3 py-2 max-w-[180px] truncate text-slate-700">
                                {typeof row[k] === "object" && row[k] !== null
                                  ? JSON.stringify(row[k])
                                  : String(row[k] ?? "—")}
                              </td>
                            ))}
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => setInspectedRow(row)}
                              className="text-[#047857] font-semibold hover:underline"
                            >
                              JSON
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {browserData && (
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Total: <strong>{browserData.total}</strong> | Page {browserData.page}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={browserPage <= 1}
                      onClick={() => setBrowserPage((p) => Math.max(1, p - 1))}
                      className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={browserData.page * browserData.pageSize >= browserData.total}
                      onClick={() => setBrowserPage((p) => p + 1)}
                      className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}

              {inspectedRow && (
                <div className="rounded-lg border border-slate-300 bg-slate-950 text-slate-100 p-3 space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-semibold text-emerald-400">Row Inspector (masked)</span>
                    <button type="button" onClick={() => setInspectedRow(null)} className="text-slate-300 hover:text-white">
                      Close
                    </button>
                  </div>
                  <pre className="text-[11px] overflow-x-auto max-h-72">{JSON.stringify(inspectedRow, null, 2)}</pre>
                </div>
              )}
            </section>
          )}

          {/* 2. SAFE EDITORS */}
          {section === "editors" && (
            <section className="surface-card rounded-xl border border-slate-200 p-4 space-y-4">
              <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
                {(
                  [
                    ["timetable_slots", "Timetable Grid"],
                    ["building_schedule", "Building Hours"],
                    ["calendar_entry", "Academic Calendar"],
                    ["system_settings", "Priorities & SLAs"],
                    ["room_metadata", "Room Metadata"],
                    ["unit_metadata", "Units"],
                    ["feature_flags", "Feature Flags"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setEditorTab(k);
                      setEditorPreview(null);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      editorTab === k ? "bg-[#047857] text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {editorTab === "timetable_slots" && (
                <div className="space-y-2 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-slate-600 border-b">
                        <th className="py-1.5 px-2">Code</th>
                        <th className="py-1.5 px-2">Label</th>
                        <th className="py-1.5 px-2">Start</th>
                        <th className="py-1.5 px-2">End</th>
                        <th className="py-1.5 px-2">Break</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {slotsDraft.map((slot, idx) => (
                        <tr key={slot.id}>
                          <td className="p-1.5 font-mono">{slot.code}</td>
                          <td className="p-1.5">
                            <input
                              type="text"
                              value={slot.label}
                              onChange={(e) => {
                                const copy = [...slotsDraft];
                                copy[idx] = { ...slot, label: e.target.value };
                                setSlotsDraft(copy);
                              }}
                              className="w-full rounded border border-slate-300 px-2 py-1"
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="text"
                              value={slot.startTime}
                              onChange={(e) => {
                                const copy = [...slotsDraft];
                                copy[idx] = { ...slot, startTime: e.target.value };
                                setSlotsDraft(copy);
                              }}
                              className="w-20 rounded border border-slate-300 px-2 py-1 font-mono"
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="text"
                              value={slot.endTime}
                              onChange={(e) => {
                                const copy = [...slotsDraft];
                                copy[idx] = { ...slot, endTime: e.target.value };
                                setSlotsDraft(copy);
                              }}
                              className="w-20 rounded border border-slate-300 px-2 py-1 font-mono"
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="checkbox"
                              checked={slot.isBreak}
                              onChange={(e) => {
                                const copy = [...slotsDraft];
                                copy[idx] = { ...slot, isBreak: e.target.checked };
                                setSlotsDraft(copy);
                              }}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {editorTab === "building_schedule" && editorsState?.buildings && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-medium mb-1">Building</label>
                    <select
                      value={schedDraft.buildingId}
                      onChange={(e) => setSchedDraft({ ...schedDraft, buildingId: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2.5 py-2"
                    >
                      {editorsState.buildings.map((b: { id: string; code: string; name: string }) => (
                        <option key={b.id} value={b.id}>
                          {b.code} — {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Weekday (0=Sun..6=Sat)</label>
                    <input
                      type="number"
                      min={0}
                      max={6}
                      value={schedDraft.dayOfWeek}
                      onChange={(e) => setSchedDraft({ ...schedDraft, dayOfWeek: Number(e.target.value) })}
                      className="w-full rounded border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Open Time (HH:MM)</label>
                    <input
                      type="text"
                      value={schedDraft.openTime}
                      onChange={(e) => setSchedDraft({ ...schedDraft, openTime: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2.5 py-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Close Time (HH:MM)</label>
                    <input
                      type="text"
                      value={schedDraft.closeTime}
                      onChange={(e) => setSchedDraft({ ...schedDraft, closeTime: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2.5 py-2 font-mono"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={schedDraft.isClosed}
                      onChange={(e) => setSchedDraft({ ...schedDraft, isClosed: e.target.checked })}
                    />
                    Closed all day
                  </label>
                </div>
              )}

              {editorTab === "calendar_entry" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <input
                    placeholder="Code (e.g. HOLIDAY-2026-NEW)"
                    value={calDraft.code}
                    onChange={(e) => setCalDraft({ ...calDraft, code: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-2"
                  />
                  <select
                    value={calDraft.type}
                    onChange={(e) => setCalDraft({ ...calDraft, type: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-2"
                  >
                    <option value="HOLIDAY">HOLIDAY</option>
                    <option value="VACATION">VACATION</option>
                    <option value="EXAM_PERIOD">EXAM_PERIOD</option>
                    <option value="RAMADAN">RAMADAN</option>
                  </select>
                  <input
                    placeholder="Title (FR)"
                    value={calDraft.title}
                    onChange={(e) => setCalDraft({ ...calDraft, title: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-2"
                  />
                  <input
                    placeholder="Title (EN)"
                    value={calDraft.titleEn}
                    onChange={(e) => setCalDraft({ ...calDraft, titleEn: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-2"
                  />
                  <input
                    type="date"
                    value={calDraft.startDate}
                    onChange={(e) => setCalDraft({ ...calDraft, startDate: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-2"
                  />
                  <input
                    type="date"
                    value={calDraft.endDate}
                    onChange={(e) => setCalDraft({ ...calDraft, endDate: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-2"
                  />
                </div>
              )}

              {editorTab === "system_settings" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block font-medium mb-1">Opening Hour</label>
                    <input
                      value={settingsDraft.openingHour}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, openingHour: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Closing Hour</label>
                    <input
                      value={settingsDraft.closingHour}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, closingHour: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Min Lead (h)</label>
                    <input
                      type="number"
                      value={settingsDraft.minLeadHours}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, minLeadHours: Number(e.target.value) })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">SLA Urgent (h)</label>
                    <input
                      type="number"
                      value={settingsDraft.slaUrgentHours}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, slaUrgentHours: Number(e.target.value) })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">SLA Important (h)</label>
                    <input
                      type="number"
                      value={settingsDraft.slaImportantHours}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, slaImportantHours: Number(e.target.value) })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">SLA Normal (h)</label>
                    <input
                      type="number"
                      value={settingsDraft.slaNormalHours}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, slaNormalHours: Number(e.target.value) })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-medium mb-1">Priority Order (UsageType CSV)</label>
                    <input
                      value={settingsDraft.priorityOrderText}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, priorityOrderText: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                    />
                  </div>
                </div>
              )}

              {editorTab === "room_metadata" && editorsState?.rooms && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="sm:col-span-3">
                    <label className="block font-medium mb-1">Select Room</label>
                    <select
                      value={roomDraft.id}
                      onChange={(e) => {
                        const r = editorsState.rooms.find((x: { id: string }) => x.id === e.target.value);
                        if (r) {
                          setRoomDraft({
                            id: r.id,
                            name: r.name,
                            normalCapacity: r.normalCapacity,
                            maxCapacity: r.maxCapacity,
                            examCapacity: r.examCapacity,
                            status: r.status,
                            wheelchairAccess: r.wheelchairAccess,
                            freeUseEligible: r.freeUseEligible,
                            externalRentEligible: r.externalRentEligible,
                            hourlyRateDzd: r.hourlyRateDzd == null ? "" : String(r.hourlyRateDzd),
                          });
                        }
                      }}
                      className="w-full rounded border border-slate-300 px-2.5 py-2"
                    >
                      {editorsState.rooms.map((r: { id: string; code: string; name: string }) => (
                        <option key={r.id} value={r.id}>
                          {r.code} — {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Normal Cap</label>
                    <input
                      type="number"
                      value={roomDraft.normalCapacity}
                      onChange={(e) => setRoomDraft({ ...roomDraft, normalCapacity: Number(e.target.value) })}
                      className="w-full rounded border border-slate-300 px-2 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Exam Cap</label>
                    <input
                      type="number"
                      value={roomDraft.examCapacity}
                      onChange={(e) => setRoomDraft({ ...roomDraft, examCapacity: Number(e.target.value) })}
                      className="w-full rounded border border-slate-300 px-2 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Max Cap</label>
                    <input
                      type="number"
                      value={roomDraft.maxCapacity}
                      onChange={(e) => setRoomDraft({ ...roomDraft, maxCapacity: Number(e.target.value) })}
                      className="w-full rounded border border-slate-300 px-2 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Room Status</label>
                    <select
                      value={roomDraft.status}
                      onChange={(e) => setRoomDraft({ ...roomDraft, status: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2 py-1.5"
                    >
                      <option value="AVAILABLE">AVAILABLE</option>
                      <option value="MAINTENANCE">MAINTENANCE</option>
                      <option value="INACTIVE">INACTIVE</option>
                    </select>
                  </div>
                </div>
              )}

              {editorTab === "unit_metadata" && editorsState?.units && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <select
                    value={unitDraft.id}
                    onChange={(e) => {
                      const u = editorsState.units.find((x: { id: string }) => x.id === e.target.value);
                      if (u) setUnitDraft({ id: u.id, name: u.name, nameEn: u.nameEn, nameAr: u.nameAr });
                    }}
                    className="sm:col-span-3 rounded border border-slate-300 px-2.5 py-2"
                  >
                    {editorsState.units.map((u: { id: string; code: string; name: string }) => (
                      <option key={u.id} value={u.id}>
                        {u.code} — {u.name}
                      </option>
                    ))}
                  </select>
                  <input
                    value={unitDraft.name}
                    onChange={(e) => setUnitDraft({ ...unitDraft, name: e.target.value })}
                    placeholder="Name (FR)"
                    className="rounded border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    value={unitDraft.nameEn}
                    onChange={(e) => setUnitDraft({ ...unitDraft, nameEn: e.target.value })}
                    placeholder="Name (EN)"
                    className="rounded border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    value={unitDraft.nameAr}
                    onChange={(e) => setUnitDraft({ ...unitDraft, nameAr: e.target.value })}
                    placeholder="Name (AR)"
                    className="rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              )}

              {editorTab === "feature_flags" && editorsState?.featureFlags && (
                <div className="space-y-3 text-xs">
                  <div className="overflow-x-auto border rounded-lg">
                    <table className="w-full text-left">
                      <thead className="bg-slate-50 border-b">
                        <tr>
                          <th className="p-2">Flag</th>
                          <th className="p-2">Source</th>
                          <th className="p-2">Effective Value</th>
                          <th className="p-2">Last Changed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {editorsState.featureFlags.map(
                          (f: { key: string; label: string; source: string; effectiveValue: boolean; lastChangedAt: string | null; lastChangedBy: string | null }) => (
                            <tr key={f.key}>
                              <td className="p-2 font-mono">{f.key}</td>
                              <td className="p-2">{f.source}</td>
                              <td className="p-2 font-semibold">{String(f.effectiveValue)}</td>
                              <td className="p-2 text-slate-500">
                                {f.lastChangedAt ? `${f.lastChangedAt} (${f.lastChangedBy || "system"})` : "—"}
                              </td>
                            </tr>
                          )
                        )}
                      </tbody>
                    </table>
                  </div>
                  <label className="inline-flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={settingsDraft.enforceOpeningHours}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, enforceOpeningHours: e.target.checked })}
                    />
                    enforceOpeningHours (database-backed operational flag)
                  </label>
                </div>
              )}

              {/* Shared Dry-Run & Audit Reason bar */}
              <div className="border-t pt-3 space-y-2">
                <label className="block text-xs font-semibold text-slate-700">{t.reasonLabel}</label>
                <input
                  type="text"
                  placeholder={t.reasonPlaceholder}
                  value={editorReason}
                  onChange={(e) => setEditorReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void submitEditor(true)}
                    className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold"
                  >
                    {t.dryRunBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => void submitEditor(false)}
                    className="rounded-lg bg-[#047857] hover:bg-[#065f46] text-white px-4 py-2 text-xs font-semibold"
                  >
                    {t.applyBtn}
                  </button>
                </div>
              </div>

              {editorPreview && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs space-y-1">
                  <p className="font-bold text-amber-900">
                    Dry-Run Diff Preview (Affected records: {editorPreview.affectedCount ?? 0})
                  </p>
                  <pre className="text-[11px] overflow-x-auto max-h-56 bg-white p-2 rounded border">
                    {JSON.stringify({ before: editorPreview.before, after: editorPreview.after, affectedDetails: editorPreview.affectedDetails }, null, 2)}
                  </pre>
                </div>
              )}
            </section>
          )}

          {/* 3. DIAGNOSTICS & DOMAIN REPAIRS */}
          {section === "diagnostics" && (
            <section className="surface-card rounded-xl border border-slate-200 p-4 space-y-4">
              <h2 className="text-base font-bold">{t.nav.diagnostics}</h2>
              {diagData && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-lg border p-3">
                    <p className="text-slate-500">Confirmed Overlaps</p>
                    <p className="text-lg font-bold">{diagData.confirmedOverlaps?.length ?? 0}</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-slate-500">RG-13 Room/Ticket Mismatches</p>
                    <p className="text-lg font-bold">{diagData.maintenanceStatusMismatches?.length ?? 0}</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-slate-500">Pending Slot Migrations</p>
                    <p className="text-lg font-bold">{diagData.pendingTimetableMigrationItems ?? 0}</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-slate-500">Failed Webhooks</p>
                    <p className="text-lg font-bold">{diagData.failedWebhooks?.length ?? 0}</p>
                  </div>
                </div>
              )}

              <div className="border-t pt-3 space-y-3 text-xs">
                <h3 className="font-bold">Safe Domain Repairs (Rules Enforced)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={diagAction}
                    onChange={(e) => {
                      setDiagAction(e.target.value as typeof diagAction);
                      setDiagPreview(null);
                    }}
                    className="rounded border border-slate-300 px-2.5 py-2"
                  >
                    <option value="RECOMPUTE_METRICS">Recompute Campus Metrics & Summaries</option>
                    <option value="CANCEL_RESERVATION">Cancel Reservation (with requester notice)</option>
                    <option value="SYNC_ROOM_MAINTENANCE_STATUS">Sync Room Status with Open Tickets (RG-13)</option>
                    <option value="RESEND_NOTIFICATION">Resend Booking Reminder Notification</option>
                  </select>
                  <input
                    placeholder="Target Reservation ID or Room ID"
                    value={diagTargetId}
                    onChange={(e) => setDiagTargetId(e.target.value)}
                    className="rounded border border-slate-300 px-2.5 py-2"
                  />
                  <input
                    placeholder={t.confirmLabel + " (e.g. RES-2026-... or Room Code)"}
                    value={diagConfirm}
                    onChange={(e) => setDiagConfirm(e.target.value)}
                    className="rounded border border-slate-300 px-2.5 py-2"
                  />
                  <input
                    placeholder={t.reasonLabel}
                    value={diagReason}
                    onChange={(e) => setDiagReason(e.target.value)}
                    className="rounded border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void submitDiagnostic(true)}
                    className="rounded-lg border border-slate-300 px-3 py-2 font-semibold"
                  >
                    {t.dryRunBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => void submitDiagnostic(false)}
                    className="rounded-lg bg-[#047857] hover:bg-[#065f46] text-white px-4 py-2 font-semibold"
                  >
                    {t.applyBtn}
                  </button>
                </div>
                {diagPreview && (
                  <pre className="text-[11px] bg-amber-50 border border-amber-200 p-2 rounded overflow-x-auto">
                    {JSON.stringify(diagPreview, null, 2)}
                  </pre>
                )}
              </div>
            </section>
          )}

          {/* 4. BACKUP & NON-PROD DEMO RESET */}
          {section === "seed" && (
            <section className="surface-card rounded-xl border border-slate-200 p-4 space-y-4 text-xs">
              <h2 className="text-base font-bold">{t.nav.seed}</h2>

              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 space-y-2">
                <p className="font-bold text-emerald-950">Verified Sanitized JSON Snapshot Export</p>
                <p className="text-emerald-900">
                  Exports reference & operational records (password hashes & API key hashes excluded) with a SHA-256 verification digest.
                  For physical PostgreSQL backups before schema resets, use the manual <code>pg_dump</code> command below.
                </p>
                <pre className="bg-slate-900 text-emerald-300 p-2 rounded overflow-x-auto text-[11px]">
                  {seedInfo?.pgDumpCommand || 'pg_dump "$DATABASE_URL" --format=custom --no-owner --file="patrex-backup.dump"'}
                </pre>
                <button
                  type="button"
                  onClick={() => void handleJsonBackup()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white px-4 py-2 font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Verified JSON Snapshot
                </button>
                {(lastBackupDownload || seedInfo?.lastVerifiedJsonBackup) && (
                  <p className="text-[11px] text-emerald-900">
                    Last verified snapshot:{" "}
                    <strong>
                      {lastBackupDownload?.sha256 || seedInfo?.lastVerifiedJsonBackup?.id}
                    </strong>{" "}
                    ({seedInfo?.lastVerifiedJsonBackup?.createdAt || "just now"})
                  </p>
                )}
              </div>

              {seedInfo && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-lg border p-3 space-y-1">
                    <p className="font-bold">Official UBMA Reference Dataset</p>
                    <p className="text-slate-600">{seedInfo.referenceDataset?.description}</p>
                    <p>Source: <code>{seedInfo.referenceDataset?.source}</code></p>
                    <p>Faculties: {seedInfo.referenceDataset?.faculties} | FAC-TEC depts: {seedInfo.referenceDataset?.departments}</p>
                  </div>
                  <div className="rounded-lg border p-3 space-y-1">
                    <p className="font-bold">Synthetic Demo Fixtures (Current DB)</p>
                    <p className="text-slate-600">{seedInfo.syntheticFixturesSummary?.description}</p>
                    <pre className="text-[11px] bg-slate-50 p-2 rounded">
                      {JSON.stringify(seedInfo.syntheticFixturesSummary?.currentCounts, null, 2)}
                    </pre>
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-red-300 bg-red-50 p-4 space-y-3">
                <div className="flex items-center gap-2 text-red-900 font-bold">
                  <AlertTriangle className="h-4 w-4" />
                  Danger Zone: Reset Demo Data (Non-Production Only)
                </div>
                {seedInfo && !seedInfo.demoResetAllowed ? (
                  <p className="text-red-800 font-medium">
                    Locked: Disabled in production or when PATREX_DEMO_MODE=false.
                  </p>
                ) : (
                  <>
                    <label className="flex items-center gap-2 text-red-950 font-medium">
                      <input type="checkbox" checked={backupAck} onChange={(e) => setBackupAck(e.target.checked)} />
                      I verified a pg_dump or JSON backup snapshot before resetting operational demo fixtures.
                    </label>
                    <input
                      placeholder="Type exact confirmation: RESET_DEMO_DATA"
                      value={resetConfirm}
                      onChange={(e) => setResetConfirm(e.target.value)}
                      className="w-full rounded border border-red-300 bg-white px-3 py-2 font-mono"
                    />
                    <input
                      placeholder={t.reasonLabel}
                      value={resetReason}
                      onChange={(e) => setResetReason(e.target.value)}
                      className="w-full rounded border border-red-300 bg-white px-3 py-2"
                    />
                    <button
                      type="button"
                      onClick={() => void handleDemoReset()}
                      className="rounded-lg bg-red-700 hover:bg-red-800 text-white px-4 py-2 font-semibold"
                    >
                      Reset Non-Prod Demo Fixtures (Preserve DEVELOPER & Audit)
                    </button>
                  </>
                )}
              </div>
            </section>
          )}

          {/* 5. OPERATIONS & HEALTH */}
          {section === "ops" && (
            <section className="surface-card rounded-xl border border-slate-200 p-4 space-y-4 text-xs">
              <h2 className="text-base font-bold">{t.nav.ops}</h2>
              {opsData && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-lg border p-3">
                      <p className="text-slate-500">App / Node</p>
                      <p className="font-bold">{opsData.appVersion} / {opsData.nodeVersion}</p>
                    </div>
                    <div className="rounded-lg border p-3">
                      <p className="text-slate-500">DB Ping</p>
                      <p className="font-bold text-emerald-700">{opsData.dbHealth?.latencyMs} ms</p>
                    </div>
                    <div className="rounded-lg border p-3">
                      <p className="text-slate-500">Campus Now (Algiers)</p>
                      <p className="font-bold truncate">{opsData.campusNow}</p>
                    </div>
                    <div className="rounded-lg border p-3">
                      <p className="text-slate-500">Demo Clock Offset</p>
                      <p className="font-bold">{opsData.demoClockOffsetHours}h</p>
                    </div>
                  </div>

                  <div className="rounded-lg border p-3 space-y-1">
                    <p className="font-bold">Security & Runtime Summary (Secrets Redacted)</p>
                    <pre className="text-[11px] bg-slate-50 p-2 rounded overflow-x-auto">
                      {JSON.stringify(opsData.securityConfigSummary, null, 2)}
                    </pre>
                  </div>

                  <div className="rounded-lg border p-3 space-y-2">
                    <p className="font-bold">Applied Prisma Migrations (_prisma_migrations)</p>
                    <ul className="space-y-1 max-h-40 overflow-y-auto font-mono text-[11px]">
                      {opsData.migrations?.map((m: { migration_name: string; finished_at: string | null }) => (
                        <li key={m.migration_name} className="flex justify-between gap-2 border-b pb-1">
                          <span>{m.migration_name}</span>
                          <span className="text-slate-500">{m.finished_at || "pending"}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="border-t pt-3 space-y-3">
                    <input
                      placeholder={t.reasonLabel}
                      value={opsReason}
                      onChange={(e) => setOpsReason(e.target.value)}
                      className="w-full rounded border border-slate-300 px-3 py-2"
                    />
                    <div className="flex flex-wrap gap-2 items-center">
                      <button
                        type="button"
                        onClick={() => void triggerOps("RUN_SCHEDULED_JOBS")}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#047857] text-white px-3 py-2 font-semibold"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Run Scheduled Jobs
                      </button>

                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          value={opsAddHours}
                          onChange={(e) => setOpsAddHours(Number(e.target.value))}
                          className="w-16 rounded border border-slate-300 px-2 py-1.5"
                        />
                        <button
                          type="button"
                          onClick={() => void triggerOps("ADVANCE_DEMO_CLOCK")}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold"
                        >
                          Advance Demo Clock (h)
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <input
                          type="email"
                          value={opsTestEmail}
                          onChange={(e) => setOpsTestEmail(e.target.value)}
                          className="w-48 rounded border border-slate-300 px-2 py-1.5"
                        />
                        <button
                          type="button"
                          onClick={() => void triggerOps("SEND_TEST_EMAIL")}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold"
                        >
                          Test SMTP Email
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {/* 6. UNIVERSITY USER ADMIN */}
          {section === "users" && (
            <section className="surface-card rounded-xl border border-slate-200 p-4 space-y-4 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h2 className="text-base font-bold">{t.nav.users}</h2>
                  <p className="text-slate-500">
                    Manage university accounts safely. DEVELOPER role assignment & silent impersonation are strictly blocked.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    placeholder="Filter email or name..."
                    value={usersQ}
                    onChange={(e) => setUsersQ(e.target.value)}
                    className="rounded border border-slate-300 px-2.5 py-1.5"
                  />
                  <button
                    type="button"
                    onClick={() => void loadActiveSection()}
                    className="rounded bg-[#047857] text-white px-3 py-1.5 font-semibold"
                  >
                    Search
                  </button>
                </div>
              </div>

              {usersData?.users && (
                <div className="overflow-x-auto border rounded-lg max-h-64 overflow-y-auto">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 border-b">
                      <tr>
                        <th className="p-2">Email</th>
                        <th className="p-2">Name</th>
                        <th className="p-2">Role</th>
                        <th className="p-2">Unit</th>
                        <th className="p-2">Active</th>
                        <th className="p-2">Select</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {usersData.users.map(
                        (u: { id: string; email: string; fullName: string; role: string; unitId: string | null; isActive: boolean; unit?: { code: string } }) => (
                          <tr key={u.id} className="hover:bg-slate-50">
                            <td className="p-2">{u.email}</td>
                            <td className="p-2">{u.fullName}</td>
                            <td className="p-2 font-mono">{u.role}</td>
                            <td className="p-2">{u.unit?.code || "—"}</td>
                            <td className="p-2">{u.isActive ? "Active" : "Disabled"}</td>
                            <td className="p-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedUserId(u.id);
                                  setEditUserRole(u.role);
                                  setEditUserUnitId(u.unitId || "");
                                  setEditUserActive(u.isActive);
                                  setUserPreview(null);
                                }}
                                className="text-[#047857] font-semibold hover:underline"
                              >
                                Edit
                              </button>
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {selectedUserId && usersData && (
                <div className="rounded-lg border border-slate-300 p-3 space-y-2 bg-slate-50">
                  <p className="font-bold">Update University Account</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select
                      value={editUserRole}
                      onChange={(e) => setEditUserRole(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      {usersData.assignableRoles.map((r: string) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <select
                      value={editUserUnitId}
                      onChange={(e) => setEditUserUnitId(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      <option value="">No unit</option>
                      {usersData.units.map((un: { id: string; code: string; name: string }) => (
                        <option key={un.id} value={un.id}>
                          {un.code} — {un.name}
                        </option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-2 font-medium">
                      <input type="checkbox" checked={editUserActive} onChange={(e) => setEditUserActive(e.target.checked)} />
                      isActive
                    </label>
                  </div>
                  <input
                    placeholder="Type exact user email to confirm"
                    value={editUserConfirm}
                    onChange={(e) => setEditUserConfirm(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <input
                    placeholder={t.reasonLabel}
                    value={editUserReason}
                    onChange={(e) => setEditUserReason(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void submitUserUpdate(true)} className="rounded border bg-white px-3 py-1.5 font-semibold">
                      {t.dryRunBtn}
                    </button>
                    <button type="button" onClick={() => void submitUserUpdate(false)} className="rounded bg-[#047857] text-white px-4 py-1.5 font-semibold">
                      {t.applyBtn}
                    </button>
                  </div>
                  {userPreview && (
                    <pre className="text-[11px] bg-white border p-2 rounded overflow-x-auto">
                      {JSON.stringify(userPreview, null, 2)}
                    </pre>
                  )}
                </div>
              )}

              {developer.nodeEnv !== "production" && usersData && (
                <form onSubmit={submitCreateTestUser} className="rounded-lg border p-3 space-y-2">
                  <p className="font-bold">Create Test University Account (Non-Production Only)</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      placeholder="Email"
                      value={newUserDraft.email}
                      onChange={(e) => setNewUserDraft({ ...newUserDraft, email: e.target.value })}
                      className="rounded border px-2 py-1.5"
                    />
                    <input
                      placeholder="Full Name"
                      value={newUserDraft.fullName}
                      onChange={(e) => setNewUserDraft({ ...newUserDraft, fullName: e.target.value })}
                      className="rounded border px-2 py-1.5"
                    />
                    <input
                      type="password"
                      placeholder="Temp password (8+ chars)"
                      value={newUserDraft.password}
                      onChange={(e) => setNewUserDraft({ ...newUserDraft, password: e.target.value })}
                      className="rounded border px-2 py-1.5"
                    />
                    <select
                      value={newUserDraft.role}
                      onChange={(e) => setNewUserDraft({ ...newUserDraft, role: e.target.value })}
                      className="rounded border px-2 py-1.5"
                    >
                      {usersData.assignableRoles.map((r: string) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <select
                      value={newUserDraft.unitId}
                      onChange={(e) => setNewUserDraft({ ...newUserDraft, unitId: e.target.value })}
                      className="rounded border px-2 py-1.5"
                    >
                      <option value="">No unit</option>
                      {usersData.units.map((un: { id: string; code: string }) => (
                        <option key={un.id} value={un.id}>
                          {un.code}
                        </option>
                      ))}
                    </select>
                    <input
                      placeholder={t.reasonLabel}
                      value={editUserReason}
                      onChange={(e) => setEditUserReason(e.target.value)}
                      className="rounded border px-2 py-1.5"
                    />
                  </div>
                  <button type="submit" className="rounded bg-[#047857] text-white px-4 py-1.5 font-semibold">
                    Create Test University User
                  </button>
                </form>
              )}
            </section>
          )}

          {/* 7. IMMUTABLE DEVELOPER AUDIT */}
          {section === "audit" && (
            <section className="surface-card rounded-xl border border-slate-200 p-4 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold">{t.nav.audit}</h2>
                <div className="flex flex-wrap gap-2">
                  <input
                    placeholder="Search action, actor, reason..."
                    value={auditQ}
                    onChange={(e) => setAuditQ(e.target.value)}
                    className="rounded border border-slate-300 px-2.5 py-1.5"
                  />
                  <select
                    value={auditOutcome}
                    onChange={(e) => setAuditOutcome(e.target.value)}
                    className="rounded border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="">All outcomes</option>
                    <option value="SUCCESS">SUCCESS</option>
                    <option value="REJECTED">REJECTED</option>
                    <option value="FAILED">FAILED</option>
                  </select>
                  <button type="button" onClick={() => void loadActiveSection()} className="rounded bg-[#047857] text-white px-3 py-1.5 font-semibold">
                    Filter
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-[540px] overflow-y-auto">
                {auditData?.logs?.map(
                  (log: {
                    id: string;
                    requestId: string;
                    actorEmail: string;
                    action: string;
                    entityType: string;
                    entityId: string | null;
                    reason: string;
                    outcome: string;
                    errorMessage: string | null;
                    createdAt: string;
                    ipAddress: string | null;
                  }) => (
                    <div key={log.id} className="rounded-lg border p-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-slate-900">
                          {log.action} ({log.entityType}
                          {log.entityId ? `#${log.entityId}` : ""})
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            log.outcome === "SUCCESS"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {log.outcome}
                        </span>
                      </div>
                      <p className="text-slate-700">Reason: {log.reason}</p>
                      {log.errorMessage && <p className="text-red-700">Error: {log.errorMessage}</p>}
                      <p className="text-[11px] text-slate-500">
                        Actor: {log.actorEmail} | IP: {log.ipAddress || "?"} | Req: {log.requestId} | {log.createdAt}
                      </p>
                    </div>
                  )
                )}
              </div>
            </section>
          )}

          {/* 8. READ-ONLY SQL (DEV ONLY) */}
          {section === "sql" && (
            <section className="surface-card rounded-xl border border-slate-200 p-4 space-y-4 text-xs">
              <h2 className="text-base font-bold">{t.nav.sql}</h2>
              {!developer.sqlEnabled ? (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 flex items-start gap-2 text-amber-900">
                  <Lock className="h-4 w-4 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-bold">Read-Only SQL Console Disabled</p>
                    <p>
                      Available strictly in non-production environments when <code>DEV_CONSOLE_SQL_ENABLED=true</code>. Uses{" "}
                      <code>SET LOCAL TRANSACTION READ ONLY</code>, 3s timeout, and a 100-row cap.
                    </p>
                  </div>
                </div>
              ) : (
                <form onSubmit={submitReadOnlySql} className="space-y-3">
                  <textarea
                    rows={4}
                    value={sqlText}
                    onChange={(e) => setSqlText(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs"
                  />
                  <input
                    placeholder={t.reasonLabel}
                    value={sqlReason}
                    onChange={(e) => setSqlReason(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-2"
                  />
                  <button type="submit" className="rounded-lg bg-[#047857] text-white px-4 py-2 font-semibold">
                    Run Read-Only Query (3s / 100 rows max)
                  </button>
                  {sqlResult?.rows && (
                    <pre className="text-[11px] bg-slate-950 text-emerald-300 p-3 rounded overflow-x-auto max-h-80">
                      {JSON.stringify(sqlResult.rows, null, 2)}
                    </pre>
                  )}
                </form>
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
