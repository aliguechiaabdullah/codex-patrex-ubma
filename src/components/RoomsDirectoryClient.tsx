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
  X,
} from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";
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
  slotAvailable: boolean;
  slotStatus: string;
  building: { id: string; code: string; name: string; nameEn: string; nameAr: string };
  floor: { label: string };
  responsibleUnit: { id: string; code: string; name: string; nameEn: string; nameAr: string };
}

export function RoomsDirectoryClient({ user }: { user: SessionUser }) {
  const { t, pickName } = useI18n();
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [buildings, setBuildings] = useState<Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string }>>([]);
  const [units, setUnits] = useState<Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string }>>([]);
  const [loading, setLoading] = useState(true);

  // Filters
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

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [createError, setCreateError] = useState("");
  const [hierarchyBuildings, setHierarchyBuildings] = useState<
    Array<{ id: string; code: string; name: string; blocks: Array<{ id: string; name: string; floors: Array<{ id: string; label: string }> }> }>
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

  const canCreate = ["ATS_STAFF", "FACULTY", "RECTORATE"].includes(user.role);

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
  }, [q, type, buildingId, minCapacity, selectedEquipment, wheelchairAccess, freeUseOnly, date, startHHMM, endHHMM, availableOnly]);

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
      const blds = data.universities?.[0]?.faculties?.[0]?.buildings || [];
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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("rooms.title")}</h1>
          <p className="text-sm text-slate-600 mt-0.5">{t("rooms.subtitle")}</p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer self-start"
          >
            <Plus className="w-4 h-4" />
            <span>{t("rooms.newRoom")}</span>
          </button>
        )}
      </div>

      {/* Combined Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-2.5" aria-hidden="true" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("rooms.searchPlaceholder")}
              className="w-full ps-9 pe-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            aria-label={t("rooms.type")}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="">{t("rooms.type")}: {t("common.all")}</option>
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
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="">{t("common.building")}: {t("common.all")}</option>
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
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>

        {/* Availability time range */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 items-center">
          <div>
            <label className="block text-xs text-slate-500 mb-1">{t("common.date")}</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">{t("common.startTime")}</label>
            <input
              type="time"
              value={startHHMM}
              onChange={(e) => setStartHHMM(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">{t("common.endTime")}</label>
            <input
              type="time"
              value={endHHMM}
              onChange={(e) => setEndHHMM(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="flex flex-col gap-1.5 pt-3 sm:pt-4">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => setAvailableOnly(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>{t("rooms.availableOnly")}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={wheelchairAccess}
                onChange={(e) => setWheelchairAccess(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>{t("common.wheelchairAccess")}</span>
            </label>
          </div>
        </div>

        {/* Equipment pills */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <span className="text-xs font-medium text-slate-500">{t("common.equipment")}:</span>
          {FACILITIES_LIST.map((eq) => {
            const active = selectedEquipment.includes(eq);
            return (
              <button
                key={eq}
                type="button"
                onClick={() => toggleEquipment(eq)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  active
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {t(`facility.${eq}`)}
              </button>
            );
          })}
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 ms-2 cursor-pointer">
            <input
              type="checkbox"
              checked={freeUseOnly}
              onChange={(e) => setFreeUseOnly(e.target.checked)}
              className="rounded border-slate-300"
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
            className="ms-auto text-xs font-medium text-blue-600 hover:underline cursor-pointer"
          >
            {t("common.resetFilters")}
          </button>
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-44 bg-white rounded-xl border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : rooms.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          {t("common.noResults")}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {rooms.map((room) => (
            <div
              key={room.id}
              className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between hover:border-blue-300 transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded ltr-code">
                      {room.code}
                    </span>
                    <h2 className="text-base font-bold text-slate-900 mt-1.5">
                      <Link href={`/rooms/${room.id}`} className="hover:text-blue-600">
                        {pickName(room)}
                      </Link>
                    </h2>
                  </div>
                  <StatusBadge kind="room" value={date ? (room.slotAvailable ? "AVAILABLE" : room.slotStatus === "MAINTENANCE" ? "MAINTENANCE" : "INACTIVE") : room.status} />
                </div>

                <div className="text-xs text-slate-600 mt-2 space-y-1">
                  <div>
                    {t(`roomType.${room.type}`)} · {pickName(room.building)} · {room.floor.label}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      {room.normalCapacity} / {room.maxCapacity}
                    </span>
                    {room.wheelchairAccess && (
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <Accessibility className="w-3.5 h-3.5" />
                        PMR
                      </span>
                    )}
                    {room.freeUseEligible && (
                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-medium">
                        {t("usage.FREE_USE")}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1 mt-3">
                  {room.facilities.slice(0, 5).map((f) => (
                    <span
                      key={f}
                      className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px]"
                    >
                      {t(`facility.${f}`)}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-slate-100">
                <Link
                  href={`/rooms/${room.id}`}
                  className="text-xs font-semibold text-slate-700 hover:text-blue-600 inline-flex items-center gap-1"
                >
                  <DoorOpen className="w-3.5 h-3.5" />
                  <span>{t("common.details")}</span>
                </Link>
                <Link
                  href={`/reservations/new?roomId=${room.id}${date ? `&date=${date}&start=${startHHMM}&end=${endHHMM}` : ""}`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  <CalendarCheck className="w-3.5 h-3.5" />
                  <span>{t("rooms.bookThisRoom")}</span>
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Room Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">{t("rooms.newRoom")}</h2>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-slate-500">
                <X className="w-5 h-5" />
              </button>
            </div>

            {createError && (
              <div className="mb-3 p-2.5 rounded-lg bg-rose-50 text-rose-800 text-xs">{createError}</div>
            )}

            <form onSubmit={handleCreateRoom} className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{t("rooms.code")}</label>
                  <input
                    required
                    dir="ltr"
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                    placeholder="B1-205"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{t("rooms.type")}</label>
                  <select
                    value={form.type}
                    onChange={(e) => setForm({ ...form, type: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  >
                    {ROOM_TYPES.map((rt) => (
                      <option key={rt} value={rt}>{t(`roomType.${rt}`)}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t("rooms.name")}</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.building")}</label>
                  <select
                    value={form.buildingId}
                    onChange={(e) => {
                      const b = hierarchyBuildings.find((x) => x.id === e.target.value);
                      const bl = b?.blocks[0];
                      const fl = bl?.floors[0];
                      setForm({ ...form, buildingId: e.target.value, blockId: bl?.id || "", floorId: fl?.id || "" });
                    }}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    {hierarchyBuildings.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.block")}</label>
                  <select
                    value={form.blockId}
                    onChange={(e) => {
                      const bl = selectedBuildingObj?.blocks.find((x) => x.id === e.target.value);
                      setForm({ ...form, blockId: e.target.value, floorId: bl?.floors[0]?.id || "" });
                    }}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    {(selectedBuildingObj?.blocks || []).map((bl) => (
                      <option key={bl.id} value={bl.id}>{bl.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.floor")}</label>
                  <select
                    value={form.floorId}
                    onChange={(e) => setForm({ ...form, floorId: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    {(selectedBlockObj?.floors || []).map((fl) => (
                      <option key={fl.id} value={fl.id}>{fl.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.normalCapacity")}</label>
                  <input
                    type="number"
                    min={1}
                    value={form.normalCapacity}
                    onChange={(e) => setForm({ ...form, normalCapacity: Number(e.target.value) })}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.maxCapacity")}</label>
                  <input
                    type="number"
                    min={1}
                    value={form.maxCapacity}
                    onChange={(e) => setForm({ ...form, maxCapacity: Number(e.target.value) })}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.unit")}</label>
                  <select
                    value={form.responsibleUnitId}
                    onChange={(e) => setForm({ ...form, responsibleUnitId: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>{u.code}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={form.wheelchairAccess}
                    onChange={(e) => setForm({ ...form, wheelchairAccess: e.target.checked })}
                  />
                  <span>{t("common.wheelchairAccess")}</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={form.freeUseEligible}
                    onChange={(e) => setForm({ ...form, freeUseEligible: e.target.checked })}
                  />
                  <span>{t("common.freeUseEligible")}</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                >
                  {t("common.create")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
