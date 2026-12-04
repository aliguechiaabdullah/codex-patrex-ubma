"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Accessibility,
  CalendarCheck,
  DoorOpen,
  Plus,
  Search,
  Users,
} from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";
import {
  AlertBanner,
  Button,
  ButtonLink,
  compactInputCls,
  EmptyState,
  GlassModal,
  inputCls,
  labelCls,
  LoadingSkeleton,
  PageHeader,
  selectCls,
  SurfaceCard,
} from "./ui/Primitives";
import type { SessionUser } from "@/lib/permissions";

const ROOM_TYPES = [
  "AMPHITHEATER",
  "TD_TP",
  "TEACHING_LAB",
  "MEETING_ROOM",
  "VIDEOCONFERENCE",
  "SPORTS_SPACE",
];

const FACILITIES_LIST = [
  "projector",
  "whiteboard",
  "ac",
  "sound_system",
  "videoconf",
  "computers",
  "lab_benches",
  "wifi",
];

interface RoomItem {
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
  isAllocated?: boolean;
  requestable?: boolean;
  canAllocate?: boolean;
  slotAvailable: boolean;
  slotStatus: string;
  building: { id: string; code: string; name: string; nameEn: string; nameAr: string };
  floor: { label: string };
  responsibleUnit: { id: string; code: string; name: string; nameEn: string; nameAr: string } | null;
}

export function RoomsDirectoryClient({ user }: { user: SessionUser }) {
  const { t, pickName } = useI18n();
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [buildings, setBuildings] = useState<
    Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string }>
  >([]);
  const [units, setUnits] = useState<
    Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string }>
  >([]);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [buildingId, setBuildingId] = useState("");
  const [minCapacity, setMinCapacity] = useState("");
  const [selectedEquipment, setSelectedEquipment] = useState<string[]>([]);
  const [wheelchairAccess, setWheelchairAccess] = useState(false);
  const [freeUseOnly, setFreeUseOnly] = useState(false);
  const [date, setDate] = useState("");
  const [startHHMM, setStartHHMM] = useState("09:00");
  const [endHHMM, setEndHHMM] = useState("11:00");
  const [availableOnly, setAvailableOnly] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [createError, setCreateError] = useState("");
  const [hierarchyBuildings, setHierarchyBuildings] = useState<
    Array<{
      id: string;
      code: string;
      name: string;
      blocks: Array<{ id: string; name: string; floors: Array<{ id: string; label: string }> }>;
    }>
  >([]);
  const [form, setForm] = useState({
    code: "",
    name: "",
    type: "TD_TP",
    buildingId: "",
    blockId: "",
    floorId: "",
    normalCapacity: 30,
    maxCapacity: 36,
    responsibleUnitId: user.unitId || "",
    facilities: ["projector", "whiteboard", "wifi"],
    wheelchairAccess: true,
    freeUseEligible: false,
  });

  const canCreate =
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "RECTORATE";

  const loadRooms = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (type) params.set("type", type);
    if (buildingId) params.set("buildingId", buildingId);
    if (minCapacity) params.set("minCapacity", minCapacity);
    if (selectedEquipment.length > 0) params.set("equipment", selectedEquipment.join(","));
    if (wheelchairAccess) params.set("wheelchairAccess", "true");
    if (freeUseOnly) params.set("freeUseOnly", "true");
    if (date && startHHMM && endHHMM) {
      params.set("startTime", `${date}T${startHHMM}:00+01:00`);
      params.set("endTime", `${date}T${endHHMM}:00+01:00`);
    }
    if (availableOnly) params.set("availableOnly", "true");

    try {
      const res = await fetch(`/api/rooms?${params.toString()}`);
      const data = await res.json();
      setRooms(data.rooms || []);
      setBuildings(data.buildings || []);
      setUnits(data.units || []);
    } finally {
      setLoading(false);
    }
  }, [
    q,
    type,
    buildingId,
    minCapacity,
    selectedEquipment,
    wheelchairAccess,
    freeUseOnly,
    date,
    startHHMM,
    endHHMM,
    availableOnly,
  ]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadRooms();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadRooms]);

  async function openCreateModal() {
    setShowCreate(true);
    setCreateError("");
    const res = await fetch("/api/property");
    if (res.ok) {
      const data = await res.json();
      const blds =
        user.role === "RECTORATE"
          ? data.centralBuildings || []
          : data.universities?.[0]?.faculties?.[0]?.buildings || [];
      setHierarchyBuildings(blds);
      if (blds.length > 0) {
        const b0 = blds[0];
        const blk0 = b0.blocks?.[0];
        const flr0 = blk0?.floors?.[0];
        setForm((prev) => ({
          ...prev,
          buildingId: b0.id,
          blockId: blk0?.id || "",
          floorId: flr0?.id || "",
          responsibleUnitId: prev.responsibleUnitId || units[0]?.id || "",
        }));
      }
    }
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    setCreateError("");
    const res = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (!res.ok) {
      setCreateError(data.error || "Failed to create room");
      return;
    }
    setShowCreate(false);
    loadRooms();
  }

  function toggleEquipment(eq: string) {
    setSelectedEquipment((prev) =>
      prev.includes(eq) ? prev.filter((item) => item !== eq) : [...prev, eq]
    );
  }

  const selectedBuildingObj = hierarchyBuildings.find((b) => b.id === form.buildingId);
  const selectedBlockObj = selectedBuildingObj?.blocks.find((bl) => bl.id === form.blockId);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("rooms.title")}
        subtitle={t("rooms.subtitle")}
        actions={
          canCreate ? (
            <Button variant="primary" onClick={openCreateModal}>
              <Plus className="w-4 h-4" />
              <span>{t("rooms.newRoom")}</span>
            </Button>
          ) : undefined
        }
      />

      {/* Filter Surface (Solid readable controls) */}
      <SurfaceCard className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-2.5" aria-hidden="true" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("rooms.searchPlaceholder")}
              className={`${compactInputCls} ps-9`}
            />
          </div>

          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            aria-label={t("rooms.type")}
            className={compactInputCls}
          >
            <option value="">
              {t("rooms.type")}: {t("common.all")}
            </option>
            {ROOM_TYPES.map((rt) => (
              <option key={rt} value={rt}>
                {t(`roomType.${rt}`)}
              </option>
            ))}
          </select>

          <select
            value={buildingId}
            onChange={(e) => setBuildingId(e.target.value)}
            aria-label={t("common.building")}
            className={compactInputCls}
          >
            <option value="">
              {t("common.building")}: {t("common.all")}
            </option>
            {buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {pickName(b)}
              </option>
            ))}
          </select>

          <input
            type="number"
            min={0}
            value={minCapacity}
            onChange={(e) => setMinCapacity(e.target.value)}
            placeholder={t("rooms.minCapacity")}
            className={compactInputCls}
          />
        </div>

        {/* Availability time range */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 items-end">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {t("common.date")}
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={compactInputCls}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {t("common.startTime")}
            </label>
            <input
              type="time"
              value={startHHMM}
              onChange={(e) => setStartHHMM(e.target.value)}
              className={compactInputCls}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {t("common.endTime")}
            </label>
            <input
              type="time"
              value={endHHMM}
              onChange={(e) => setEndHHMM(e.target.value)}
              className={compactInputCls}
            />
          </div>
          <div className="flex flex-col gap-2 py-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => setAvailableOnly(e.target.checked)}
                className="rounded border-[#CBD2DC] accent-[#B91C1C]"
              />
              <span>{t("rooms.availableOnly")}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#374151] cursor-pointer">
              <input
                type="checkbox"
                checked={wheelchairAccess}
                onChange={(e) => setWheelchairAccess(e.target.checked)}
                className="rounded border-[#CBD2DC] accent-[#B91C1C]"
              />
              <span>{t("common.wheelchairAccess")}</span>
            </label>
          </div>
        </div>

        {/* Equipment selector */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E2E5EA]">
          <span className="text-xs font-semibold text-[#4B5563]">{t("common.equipment")}:</span>
          {FACILITIES_LIST.map((eq) => {
            const active = selectedEquipment.includes(eq);
            return (
              <button
                key={eq}
                type="button"
                aria-pressed={active}
                onClick={() => toggleEquipment(eq)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border ui-transition cursor-pointer ${
                  active
                    ? "bg-[var(--ubma-button)] text-white border-[var(--ubma-button-hover)]"
                    : "bg-[#F9FAFB] text-[#374151] border-[#E2E5EA] hover:bg-[#F1F3F5]"
                }`}
              >
                {t(`facility.${eq}`)}
              </button>
            );
          })}
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#374151] ms-2 cursor-pointer">
            <input
              type="checkbox"
              checked={freeUseOnly}
              onChange={(e) => setFreeUseOnly(e.target.checked)}
              className="rounded border-[#CBD2DC] accent-[#B91C1C]"
            />
            <span>{t("common.freeUseEligible")}</span>
          </label>
          <button
            type="button"
            onClick={() => {
              setQ("");
              setType("");
              setBuildingId("");
              setMinCapacity("");
              setSelectedEquipment([]);
              setWheelchairAccess(false);
              setFreeUseOnly(false);
              setDate("");
              setAvailableOnly(false);
            }}
            className="ms-auto text-xs font-semibold text-[#B91C1C] hover:underline cursor-pointer"
          >
            {t("common.resetFilters")}
          </button>
        </div>
      </SurfaceCard>

      {/* Results */}
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : rooms.length === 0 ? (
        <EmptyState message={t("common.noResults")} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {rooms.map((room) => (
            <SurfaceCard
              key={room.id}
              className="p-4 sm:p-5 flex flex-col justify-between hover:border-[#B91C1C]/50 ui-transition"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-block text-xs font-bold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 rounded ltr-code">
                        {room.code}
                      </span>
                      <StatusBadge
                        kind="allocation"
                        value={room.responsibleUnit ? "ALLOCATED" : "UNALLOCATED"}
                      />
                    </div>
                    <h2 className="text-base font-bold text-[#111827] mt-1.5 truncate">
                      <Link href={`/rooms/${room.id}`} className="hover:text-[#B91C1C] ui-transition">
                        {pickName(room)}
                      </Link>
                    </h2>
                  </div>
                  <StatusBadge
                    kind="room"
                    value={
                      date
                        ? room.slotAvailable
                          ? "AVAILABLE"
                          : room.slotStatus === "MAINTENANCE"
                            ? "MAINTENANCE"
                            : "INACTIVE"
                        : room.status
                    }
                  />
                </div>

                <div className="text-xs text-[#4B5563] mt-2 space-y-1.5">
                  <div>
                    {t(`roomType.${room.type}`)} · {pickName(room.building)} · {room.floor.label}
                  </div>
                  <div>
                    {t("common.unit")}:{" "}
                    <span className="font-semibold text-[#111827]">
                      {room.responsibleUnit ? pickName(room.responsibleUnit) : t("alloc.unallocated")}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1 font-semibold text-[#111827]">
                      <Users className="w-3.5 h-3.5 text-[#6B7280]" />
                      <span className="ltr-code">
                        {room.normalCapacity} / {room.maxCapacity}
                      </span>
                    </span>
                    {room.wheelchairAccess && (
                      <span className="inline-flex items-center gap-1 text-[#047857] font-medium">
                        <Accessibility className="w-3.5 h-3.5" />
                        PMR
                      </span>
                    )}
                    {room.freeUseEligible && (
                      <span className="px-2 py-0.5 rounded bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0] text-[11px] font-semibold">
                        {t("usage.FREE_USE")}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 mt-3">
                  {room.facilities.slice(0, 5).map((f) => (
                    <span
                      key={f}
                      className="px-2 py-0.5 rounded bg-[#F1F3F5] text-[#374151] text-[11px] font-medium"
                    >
                      {t(`facility.${f}`)}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-[#E2E5EA]">
                <Link
                  href={`/rooms/${room.id}`}
                  className="text-xs font-semibold text-[#374151] hover:text-[#B91C1C] inline-flex items-center gap-1.5 ui-transition"
                >
                  <DoorOpen className="w-3.5 h-3.5" />
                  <span>{t("common.details")}</span>
                </Link>
                {room.requestable !== false && (
                  <ButtonLink
                    href={`/reservations/new?roomId=${room.id}${date ? `&date=${date}&start=${startHHMM}&end=${endHHMM}` : ""}`}
                    variant="primary"
                    size="sm"
                  >
                    <CalendarCheck className="w-3.5 h-3.5" />
                    <span>{t("rooms.bookThisRoom")}</span>
                  </ButtonLink>
                )}
              </div>
            </SurfaceCard>
          ))}
        </div>
      )}

      {/* Liquid Glass Create Room Dialog */}
      <GlassModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title={t("rooms.newRoom")}
      >
        {createError && (
          <div className="mb-3">
            <AlertBanner tone="error" role="alert">
              {createError}
            </AlertBanner>
          </div>
        )}

        <form onSubmit={handleCreateRoom} className="space-y-3.5 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>{t("rooms.code")}</label>
              <input
                required
                dir="ltr"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="B1-205"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>{t("rooms.type")}</label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                className={selectCls}
              >
                {ROOM_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {t(`roomType.${rt}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={labelCls}>{t("rooms.name")}</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className={labelCls}>{t("common.building")}</label>
              <select
                value={form.buildingId}
                onChange={(e) => {
                  const b = hierarchyBuildings.find((x) => x.id === e.target.value);
                  const bl = b?.blocks[0];
                  const fl = bl?.floors[0];
                  setForm({
                    ...form,
                    buildingId: e.target.value,
                    blockId: bl?.id || "",
                    floorId: fl?.id || "",
                  });
                }}
                className={compactInputCls}
              >
                {hierarchyBuildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>{t("common.block")}</label>
              <select
                value={form.blockId}
                onChange={(e) => {
                  const bl = selectedBuildingObj?.blocks.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    blockId: e.target.value,
                    floorId: bl?.floors[0]?.id || "",
                  });
                }}
                className={compactInputCls}
              >
                {(selectedBuildingObj?.blocks || []).map((bl) => (
                  <option key={bl.id} value={bl.id}>
                    {bl.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>{t("common.floor")}</label>
              <select
                value={form.floorId}
                onChange={(e) => setForm({ ...form, floorId: e.target.value })}
                className={compactInputCls}
              >
                {(selectedBlockObj?.floors || []).map((fl) => (
                  <option key={fl.id} value={fl.id}>
                    {fl.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className={labelCls}>{t("common.normalCapacity")}</label>
              <input
                type="number"
                min={1}
                value={form.normalCapacity}
                onChange={(e) => setForm({ ...form, normalCapacity: Number(e.target.value) })}
                className={compactInputCls}
              />
            </div>
            <div>
              <label className={labelCls}>{t("common.maxCapacity")}</label>
              <input
                type="number"
                min={1}
                value={form.maxCapacity}
                onChange={(e) => setForm({ ...form, maxCapacity: Number(e.target.value) })}
                className={compactInputCls}
              />
            </div>
            <div>
              <label className={labelCls}>{t("common.unit")}</label>
              <select
                value={form.responsibleUnitId}
                onChange={(e) => setForm({ ...form, responsibleUnitId: e.target.value })}
                className={compactInputCls}
              >
                <option value="">{t("alloc.facultyPool")}</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#374151] cursor-pointer">
              <input
                type="checkbox"
                checked={form.wheelchairAccess}
                onChange={(e) => setForm({ ...form, wheelchairAccess: e.target.checked })}
                className="rounded border-[#CBD2DC] accent-[#B91C1C]"
              />
              <span>{t("common.wheelchairAccess")}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#374151] cursor-pointer">
              <input
                type="checkbox"
                checked={form.freeUseEligible}
                onChange={(e) => setForm({ ...form, freeUseEligible: e.target.checked })}
                className="rounded border-[#CBD2DC] accent-[#B91C1C]"
              />
              <span>{t("common.freeUseEligible")}</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/80">
            <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant="primary">
              {t("common.create")}
            </Button>
          </div>
        </form>
      </GlassModal>
    </div>
  );
}
