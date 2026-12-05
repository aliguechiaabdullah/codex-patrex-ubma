"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, Download, Eye, History, Layers, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";
import {
  AlertBanner,
  Button,
  PageHeader,
  SurfaceCard,
  labelCls,
  selectCls,
} from "./ui/Primitives";
import {
  DEFAULT_TIMETABLE_SLOTS,
  formatDateDDMMYYYY,
  getBreakSlots,
  getTeachingSlots,
  type TimetableGridSlot,
} from "@/lib/timetable-slots";
import type { UserRole } from "@prisma/client";

interface SemesterRow {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  startDate: string;
  endDate: string;
  status: string;
}

interface UnitRow {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
}

interface SharedSlotDraft {
  unitId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

interface AllocationRow {
  id: string;
  roomId: string;
  assignedUnitId: string | null;
  isShared: boolean;
  status: string;
  notes: string | null;
  room: {
    id: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    type: string;
    facultyId: string | null;
    normalCapacity: number;
    examCapacity: number;
    building: { code: string; name: string };
  };
  assignedUnit: UnitRow | null;
  sharedSlots: Array<{
    id: string;
    unitId: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    unit: UnitRow;
  }>;
}

interface RoomSummary {
  id: string;
  code: string;
  name: string;
  type: string;
  facultyId: string | null;
  normalCapacity: number;
  examCapacity: number;
  responsibleUnitId: string | null;
  building: { code: string; name: string };
}

const DAY_LABELS_FR = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];

export function AllocationsClient({
  userRole,
  userFacultyId,
}: {
  userRole: UserRole;
  userFacultyId: string | null;
}) {
  const { t, locale } = useI18n();
  const [semesters, setSemesters] = useState<SemesterRow[]>([]);
  const [selectedSemesterId, setSelectedSemesterId] = useState("");
  const [faculties, setFaculties] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [selectedFacultyId, setSelectedFacultyId] = useState(userFacultyId || "");
  const [departments, setDepartments] = useState<UnitRow[]>([]);
  const [allocations, setAllocations] = useState<AllocationRow[]>([]);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [timetableSlots, setTimetableSlots] =
    useState<TimetableGridSlot[]>(DEFAULT_TIMETABLE_SLOTS);
  const [migrationItems, setMigrationItems] = useState<
    Array<{
      id: string;
      entityType: string;
      roomCode: string;
      originalDate: string | null;
      originalDayOfWeek: number;
      originalStartTime: string;
      originalEndTime: string;
      mismatchReason: string;
      status: string;
      proposedStartTime: string | null;
      proposedEndTime: string | null;
    }>
  >([]);
  const [remapTargets, setRemapTargets] = useState<Record<string, string>>({});
  const [canPrepareDraft, setCanPrepareDraft] = useState(false);
  const [canPublish, setCanPublish] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  // Edit drawer / modal state
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState<"EXCLUSIVE" | "SHARED">("EXCLUSIVE");
  const [editUnitId, setEditUnitId] = useState<string>("");
  const [editSlots, setEditSlots] = useState<SharedSlotDraft[]>([]);
  const [saving, setSaving] = useState(false);

  // Conflict preview modal
  const [previewData, setPreviewData] = useState<{
    totalDrafts: number;
    changedRoomsCount: number;
    impactedBookingsCount: number;
    conflicts: Array<{ id: string; referenceCode: string; startTime: string; status: string }>;
  } | null>(null);

  const loadData = useCallback(async (semId?: string, facId?: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (semId) qs.set("semesterId", semId);
      if (facId) qs.set("facultyId", facId);
      const res = await fetch(`/api/allocations?${qs.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setSemesters(data.semesters || []);
      if (!semId && data.activeSemester?.id) {
        setSelectedSemesterId(data.activeSemester.id);
      }
      setFaculties(data.faculties || []);
      if (!facId && data.faculties?.length && userRole === "RECTORATE") {
        // Default first faculty when Rectorate inspects
      }
      setDepartments(data.departments || []);
      setAllocations(data.allocations || []);
      setRooms(data.rooms || []);
      if (Array.isArray(data.timetableSlots) && data.timetableSlots.length > 0) {
        setTimetableSlots(data.timetableSlots);
      }
      setCanPrepareDraft(Boolean(data.canPrepareDraft));
      setCanPublish(Boolean(data.canPublish));

      const migRes = await fetch("/api/timetable-slots/migration");
      if (migRes.ok) {
        const migData = await migRes.json();
        setMigrationItems(migData.items || []);
      }
    } finally {
      setLoading(false);
    }
  }, [userRole]);

  useEffect(() => {
    void loadData(selectedSemesterId || undefined, selectedFacultyId || undefined);
  }, [loadData, selectedSemesterId, selectedFacultyId]);

  const allocMap = new Map(allocations.map((a) => [a.roomId, a]));

  function openEditor(room: RoomSummary) {
    const existing = allocMap.get(room.id);
    setEditingRoomId(room.id);
    if (existing?.isShared) {
      setEditMode("SHARED");
      setEditUnitId("");
      setEditSlots(
        existing.sharedSlots.map((s) => ({
          unitId: s.unitId,
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
        }))
      );
    } else {
      const firstTeach = getTeachingSlots(timetableSlots)[0];
      setEditMode("EXCLUSIVE");
      setEditUnitId(existing?.assignedUnitId ?? room.responsibleUnitId ?? "");
      setEditSlots([
        {
          unitId: departments[0]?.id || "",
          dayOfWeek: 0,
          startTime: firstTeach?.startTime ?? "08:00",
          endTime: firstTeach?.endTime ?? "09:30",
        },
      ]);
    }
  }

  async function saveDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRoomId || !selectedSemesterId) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/allocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          semesterId: selectedSemesterId,
          roomId: editingRoomId,
          isShared: editMode === "SHARED",
          assignedUnitId: editMode === "EXCLUSIVE" ? editUnitId || null : null,
          sharedSlots: editMode === "SHARED" ? editSlots : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ tone: "error", text: data.error || "Failed to save draft." });
      } else {
        setMessage({ tone: "success", text: t("common.success") });
        setEditingRoomId(null);
        await loadData(selectedSemesterId, selectedFacultyId || undefined);
      }
    } finally {
      setSaving(false);
    }
  }

  async function copyPreviousSemester() {
    if (semesters.length < 2 || !selectedSemesterId) return;
    const prev = semesters.find((s) => s.id !== selectedSemesterId);
    if (!prev) return;
    setMessage(null);
    const res = await fetch("/api/allocations/copy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromSemesterId: prev.id,
        toSemesterId: selectedSemesterId,
        facultyId: selectedFacultyId || userFacultyId,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage({ tone: "error", text: data.error || "Copy failed" });
    } else {
      setMessage({
        tone: "success",
        text: `${data.copiedCount} affectations copiées en brouillon depuis ${prev.code}.`,
      });
      await loadData(selectedSemesterId, selectedFacultyId || undefined);
    }
  }

  async function previewConflicts() {
    const fac = selectedFacultyId || userFacultyId;
    if (!selectedSemesterId || !fac) return;
    const res = await fetch(
      `/api/allocations/preview-conflicts?semesterId=${selectedSemesterId}&facultyId=${fac}`
    );
    const data = await res.json();
    if (res.ok) setPreviewData(data);
  }

  async function publishAll() {
    const fac = selectedFacultyId || userFacultyId;
    if (!selectedSemesterId || !fac) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/allocations/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          semesterId: selectedSemesterId,
          facultyId: fac,
          reason: "Validation N2 du semestre",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ tone: "error", text: data.error || "Publish failed" });
      } else {
        setMessage({
          tone: "success",
          text: `${data.publishedCount} affectations publiées. Notifications envoyées aux chefs de département.`,
        });
        setPreviewData(null);
        await loadData(selectedSemesterId, selectedFacultyId || undefined);
      }
    } finally {
      setSaving(false);
    }
  }

  const exportUrlBase = `/api/reports/export?doc=D-05&semesterId=${selectedSemesterId}&facultyId=${selectedFacultyId || userFacultyId || ""}&locale=${locale}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("alloc.semestersTitle")}
        subtitle="M2 / W1 — Préparation A3 en brouillon, partage hebdomadaire d'amphithéâtres et publication N2."
        leading={<Layers className="w-6 h-6 text-[#B91C1C]" aria-hidden="true" />}
        actions={
          userRole === "FACULTY" || userRole === "FACULTY_ROOM_MANAGER" || userRole === "RECTORATE" ? (
            <div className="flex flex-wrap gap-2">
              <a
                href={`${exportUrlBase}&format=pdf`}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#CBD2DC] text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
              >
                <Download className="w-3.5 h-3.5" /> D-05 PDF
              </a>
              <a
                href={`${exportUrlBase}&format=csv`}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#CBD2DC] text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
              >
                <Download className="w-3.5 h-3.5" /> D-05 CSV
              </a>
            </div>
          ) : null
        }
      />

      {message && <AlertBanner tone={message.tone}>{message.text}</AlertBanner>}

      <SurfaceCard className="p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className={labelCls}>Semestre académique</label>
            <select
              value={selectedSemesterId}
              onChange={(e) => setSelectedSemesterId(e.target.value)}
              className={selectCls}
            >
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name} ({s.status})
                </option>
              ))}
            </select>
          </div>
          {userRole === "RECTORATE" && (
            <div>
              <label className={labelCls}>Faculté</label>
              <select
                value={selectedFacultyId}
                onChange={(e) => setSelectedFacultyId(e.target.value)}
                className={selectCls}
              >
                <option value="">Toutes les facultés</option>
                {faculties.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.code} — {f.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {canPrepareDraft && semesters.length > 1 && (
            <Button variant="secondary" size="sm" onClick={copyPreviousSemester}>
              <Copy className="w-3.5 h-3.5" /> {t("alloc.copyPrev")}
            </Button>
          )}
          {canPublish && (
            <>
              <Button variant="secondary" size="sm" onClick={previewConflicts}>
                <Eye className="w-3.5 h-3.5" /> {t("alloc.previewConflicts")}
              </Button>
              <Button variant="primary" size="sm" disabled={saving} onClick={publishAll}>
                <CheckCircle2 className="w-3.5 h-3.5" /> {t("alloc.publish")}
              </Button>
            </>
          )}
        </div>
      </SurfaceCard>

      {previewData && (
        <AlertBanner tone={previewData.impactedBookingsCount > 0 ? "warning" : "info"}>
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div>
              <strong>Analyse d&apos;impact avant publication :</strong>{" "}
              {previewData.totalDrafts} brouillon(s), {previewData.changedRoomsCount} changement(s) d&apos;unité,{" "}
              <strong>{previewData.impactedBookingsCount} réservation(s) existante(s)</strong> sur ce semestre.
            </div>
            <Button size="sm" variant="secondary" onClick={() => setPreviewData(null)}>
              {t("common.close")}
            </Button>
          </div>
        </AlertBanner>
      )}

      {editingRoomId && (
        <SurfaceCard className="p-5 border-2 border-[#B91C1C]/30 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#111827]">
              Éditer l&apos;affectation en brouillon —{" "}
              {rooms.find((r) => r.id === editingRoomId)?.code}
            </h2>
            <Button size="sm" variant="ghost" onClick={() => setEditingRoomId(null)}>
              {t("common.cancel")}
            </Button>
          </div>
          <form onSubmit={saveDraft} className="space-y-4">
            <div className="flex gap-4">
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                <input
                  type="radio"
                  checked={editMode === "EXCLUSIVE"}
                  onChange={() => setEditMode("EXCLUSIVE")}
                />
                Affectation exclusive à un département (ou Pool Faculté)
              </label>
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                <input
                  type="radio"
                  checked={editMode === "SHARED"}
                  onChange={() => setEditMode("SHARED")}
                />
                Salle / Amphi partagé (créneaux hebdomadaires par département)
              </label>
            </div>

            {editMode === "EXCLUSIVE" ? (
              <div className="max-w-md">
                <label className={labelCls}>Département gestionnaire (N1)</label>
                <select
                  value={editUnitId}
                  onChange={(e) => setEditUnitId(e.target.value)}
                  className={selectCls}
                >
                  <option value="">Non affectée — Pool Faculté (validé par A3 Salles)</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-[#374151]">
                      Créneaux hebdomadaires (Dimanche–Jeudi)
                    </span>
                    <div className="text-[11px] text-[#6B7280]">
                      {t("alloc.slotRangeMode")}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const firstTeach = getTeachingSlots(timetableSlots)[0];
                      setEditSlots([
                        ...editSlots,
                        {
                          unitId: departments[0]?.id || "",
                          dayOfWeek: 0,
                          startTime: firstTeach?.startTime ?? "08:00",
                          endTime: firstTeach?.endTime ?? "09:30",
                        },
                      ]);
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" /> Ajouter créneau
                  </Button>
                </div>
                {(() => {
                  const teaching = getTeachingSlots(timetableSlots);
                  const breaks = getBreakSlots(timetableSlots);
                  const windowOptions: Array<{
                    key: string;
                    startTime: string;
                    endTime: string;
                    label: string;
                  }> = [];
                  for (let i = 0; i < teaching.length; i++) {
                    let curEnd = teaching[i].endTime;
                    windowOptions.push({
                      key: `${teaching[i].startTime}-${curEnd}`,
                      startTime: teaching[i].startTime,
                      endTime: curEnd,
                      label: `${teaching[i].startTime}–${curEnd}`,
                    });
                    for (let j = i + 1; j < teaching.length; j++) {
                      if (teaching[j].startTime !== curEnd) break;
                      curEnd = teaching[j].endTime;
                      windowOptions.push({
                        key: `${teaching[i].startTime}-${curEnd}`,
                        startTime: teaching[i].startTime,
                        endTime: curEnd,
                        label: `${teaching[i].startTime}–${curEnd}`,
                      });
                    }
                  }
                  return editSlots.map((slot, idx) => {
                    const currentKey = `${slot.startTime}-${slot.endTime}`;
                    const hasExact = windowOptions.some((o) => o.key === currentKey);
                    return (
                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                        <select
                          value={slot.dayOfWeek}
                          onChange={(e) => {
                            const copy = [...editSlots];
                            copy[idx].dayOfWeek = Number(e.target.value);
                            setEditSlots(copy);
                          }}
                          className={selectCls}
                        >
                          {[0, 1, 2, 3, 4].map((d) => (
                            <option key={d} value={d}>
                              {DAY_LABELS_FR[d]}
                            </option>
                          ))}
                        </select>
                        <select
                          value={currentKey}
                          onChange={(e) => {
                            const [st, et] = e.target.value.split("-");
                            const copy = [...editSlots];
                            copy[idx].startTime = st;
                            copy[idx].endTime = et;
                            setEditSlots(copy);
                          }}
                          className={selectCls}
                        >
                          {!hasExact && (
                            <option value={currentKey}>
                              {slot.startTime}–{slot.endTime} ({t("cal.legacyOffGrid")})
                            </option>
                          )}
                          {windowOptions.map((opt) => (
                            <option key={opt.key} value={opt.key}>
                              {opt.label}
                            </option>
                          ))}
                          {breaks.map((b) => (
                            <option key={b.id} value={`${b.startTime}-${b.endTime}`} disabled>
                              {b.startTime}–{b.endTime} ({t("alloc.breakBlocked")})
                            </option>
                          ))}
                        </select>
                        <select
                          value={slot.unitId}
                          onChange={(e) => {
                            const copy = [...editSlots];
                            copy[idx].unitId = e.target.value;
                            setEditSlots(copy);
                          }}
                          className={selectCls}
                        >
                          {departments.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.code} — {d.name}
                            </option>
                          ))}
                        </select>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditSlots(editSlots.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="w-4 h-4 text-[#B91C1C]" />
                        </Button>
                      </div>
                    );
                  });
                })()}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button type="submit" variant="primary" disabled={saving}>
                Enregistrer en brouillon
              </Button>
            </div>
          </form>
        </SurfaceCard>
      )}

      <SurfaceCard className="overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#4B5563]">{t("common.loading")}</div>
        ) : (
          <table className="w-full text-sm text-start border-collapse">
            <thead>
              <tr className="border-b border-[#E2E5EA] bg-[#F9FAFB] text-xs font-semibold text-[#374151]">
                <th className="py-3 px-4 text-start">Salle</th>
                <th className="py-3 px-4 text-start">Type & Capacités</th>
                <th className="py-3 px-4 text-start">Statut Semestre</th>
                <th className="py-3 px-4 text-start">Affectation / Partage hebdo</th>
                <th className="py-3 px-4 text-end">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E5EA]">
              {rooms.map((r) => {
                const alloc = allocMap.get(r.id);
                return (
                  <tr key={r.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4">
                      <div className="font-bold text-[#111827] ltr-code">{r.code}</div>
                      <div className="text-xs text-[#4B5563]">{r.name}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#374151]">
                      <div>{t(`roomType.${r.type}`)}</div>
                      <div className="text-[#6B7280]">
                        Cap: {r.normalCapacity} / EMD: {r.examCapacity}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {alloc ? (
                        <StatusBadge kind="semesterAlloc" value={alloc.status} />
                      ) : (
                        <StatusBadge kind="allocation" value="UNALLOCATED" />
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {alloc?.isShared ? (
                        <div className="space-y-1">
                          <span className="inline-block px-2 py-0.5 rounded bg-[#EEF2FF] text-[#3730A3] font-semibold">
                            Partagée ({alloc.sharedSlots.length} créneau(x))
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {alloc.sharedSlots.map((s) => (
                              <span key={s.id} className="px-2 py-0.5 rounded bg-[#F1F3F5] text-[#111827] ltr-code">
                                {DAY_LABELS_FR[s.dayOfWeek]} {s.startTime}-{s.endTime}: {s.unit.code}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : alloc?.assignedUnit ? (
                        <span className="font-semibold text-[#065F46]">
                          {alloc.assignedUnit.code} — {alloc.assignedUnit.name}
                        </span>
                      ) : (
                        <span className="text-[#92400E]">Pool Faculté (non affectée)</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-end">
                      {canPrepareDraft && (
                        <Button size="sm" variant="secondary" onClick={() => openEditor(r)}>
                          Modifier
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </SurfaceCard>

      {/* Reversible Legacy Slot Migration Review */}
      {(canPrepareDraft || canPublish || userRole === "RECTORATE") && (
        <SurfaceCard className="p-5 space-y-3" data-testid="legacy-migration-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#111827] flex items-center gap-2">
                <History className="w-4 h-4 text-[#B91C1C]" aria-hidden="true" />
                <span>{t("alloc.migrationTitle")}</span>
              </h2>
              <p className="text-xs text-[#4B5563] mt-0.5">{t("alloc.migrationSubtitle")}</p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#F1F3F5] text-[#374151]">
              {migrationItems.length}
            </span>
          </div>

          {migrationItems.length === 0 ? (
            <p className="text-xs text-[#065F46] bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg px-3 py-2 font-medium">
              {t("alloc.migrationEmpty")}
            </p>
          ) : (
            <div className="space-y-2">
              {migrationItems.map((item) => {
                const teach = getTeachingSlots(timetableSlots);
                const selectedVal =
                  remapTargets[item.id] ||
                  `${teach[0]?.startTime ?? "08:00"}-${teach[0]?.endTime ?? "09:30"}`;
                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-lg border border-[#E2E5EA] bg-[#F9FAFB] flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-bold text-[#111827] flex flex-wrap items-center gap-2">
                        <span className="ltr-code">{item.roomCode}</span>
                        <span className="text-[#6B7280]">({item.entityType})</span>
                        <span className="px-2 py-0.5 rounded bg-white border border-[#E2E5EA] font-semibold">
                          {item.status}
                        </span>
                      </div>
                      <div className="text-[#4B5563] ltr-code">
                        {item.originalDate ? formatDateDDMMYYYY(item.originalDate) : DAY_LABELS_FR[item.originalDayOfWeek]}{" "}
                        · {item.originalStartTime}–{item.originalEndTime} ({item.mismatchReason})
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedVal}
                        onChange={(e) =>
                          setRemapTargets((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        className={`${selectCls} w-36`}
                      >
                        {teach.map((s) => (
                          <option key={s.id} value={`${s.startTime}-${s.endTime}`}>
                            {s.startTime}–{s.endTime}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        onClick={async () => {
                          const [st, et] = selectedVal.split("-");
                          const res = await fetch("/api/timetable-slots/migration", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              itemId: item.id,
                              action: "REMAP",
                              targetStartTime: st,
                              targetEndTime: et,
                            }),
                          });
                          const d = await res.json().catch(() => ({}));
                          if (!res.ok) {
                            setMessage({ tone: "error", text: d.error || "Failed" });
                          } else {
                            await loadData(selectedSemesterId, selectedFacultyId || undefined);
                          }
                        }}
                      >
                        {t("alloc.migrationRemap")}
                      </Button>
                      {item.status === "PENDING_REVIEW" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            await fetch("/api/timetable-slots/migration", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ itemId: item.id, action: "KEEP_LEGACY" }),
                            });
                            await loadData(selectedSemesterId, selectedFacultyId || undefined);
                          }}
                        >
                          {t("alloc.migrationKeep")}
                        </Button>
                      )}
                      {item.status === "REMAPPED" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            await fetch("/api/timetable-slots/migration", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ itemId: item.id, action: "REVERT" }),
                            });
                            await loadData(selectedSemesterId, selectedFacultyId || undefined);
                          }}
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t("alloc.migrationRevert")}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SurfaceCard>
      )}
    </div>
  );
}
