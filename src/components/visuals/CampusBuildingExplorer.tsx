"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Box, Building2, Info, Layers, Wrench } from "lucide-react";

const LazyThreeScene = dynamic(() => import("./CampusBuilding3D"), {
  ssr: false,
  loading: () => (
    <div className="h-[340px] rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-slate-500">
      Chargement du modèle schématique 3D...
    </div>
  ),
});

export interface ScopedExplorerRoom {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  normalCapacity: number;
  buildingCode: string;
  buildingName: string;
  floorLevel: number;
  departmentCode?: string | null;
  slotStatus?: string;
}

export function CampusBuildingExplorer({
  rooms,
  title = "Explorateur Spatial Schématique (Données Réelles du Périmètre)",
  subtitle = "Représentation schématique interactive par bâtiment, étage et local autorisé. Aucune géométrie inventée.",
}: {
  rooms: ScopedExplorerRoom[];
  title?: string;
  subtitle?: string;
}) {
  const [mode, setMode] = useState<"auto" | "2d" | "3d">("auto");
  const [colorBy, setColorBy] = useState<"status" | "department" | "type">("status");
  const [selectedRoom, setSelectedRoom] = useState<ScopedExplorerRoom | null>(
    rooms[0] ?? null
  );
  const [webglReady, setWebglReady] = useState<boolean>(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false);
  const [isMobileNarrow, setIsMobileNarrow] = useState<boolean>(false);

  useEffect(() => {
    const rm = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(rm.matches);
    setIsMobileNarrow(window.innerWidth < 640);
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl") || canvas.getContext("webgl2");
      setWebglReady(Boolean(gl));
    } catch {
      setWebglReady(false);
    }
  }, []);

  const canRender3D = webglReady && !prefersReducedMotion && !isMobileNarrow;
  const effective3D = mode === "3d" ? webglReady : mode === "2d" ? false : canRender3D;

  const byBuilding = useMemo(() => {
    const map = new Map<string, { buildingCode: string; buildingName: string; rooms: ScopedExplorerRoom[] }>();
    for (const r of rooms) {
      const entry = map.get(r.buildingCode) || {
        buildingCode: r.buildingCode,
        buildingName: r.buildingName,
        rooms: [],
      };
      entry.rooms.push(r);
      map.set(r.buildingCode, entry);
    }
    return Array.from(map.values());
  }, [rooms]);

  if (rooms.length === 0) return null;

  return (
    <section className="surface-card rounded-2xl p-4 sm:p-5 space-y-4 ui-enter">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[10px] font-semibold text-slate-700">
              <Info className="w-3 h-3" />
              Vue schématique
            </span>
          </div>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Color mode"
            value={colorBy}
            onChange={(e) => setColorBy(e.target.value as typeof colorBy)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium"
          >
            <option value="status">Disponibilité / Maintenance</option>
            <option value="department">Département</option>
            <option value="type">Catégorie de salle</option>
          </select>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
            <button
              type="button"
              disabled={!webglReady}
              onClick={() => setMode("3d")}
              className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 ${
                effective3D ? "bg-[#047857] text-white" : "text-slate-600 disabled:opacity-40"
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              3D
            </button>
            <button
              type="button"
              onClick={() => setMode("2d")}
              className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 ${
                !effective3D ? "bg-[#047857] text-white" : "text-slate-600"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              2D
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_290px] gap-4">
        <div>
          {effective3D ? (
            <LazyThreeScene
              rooms={rooms}
              colorBy={colorBy}
              selectedId={selectedRoom?.id ?? null}
              onSelect={setSelectedRoom}
            />
          ) : (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 max-h-[340px] overflow-y-auto">
              {byBuilding.map((bld) => (
                <div key={bld.buildingCode} className="space-y-1.5">
                  <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-[#047857]" />
                    <span className="ltr-code">{bld.buildingCode}</span> — {bld.buildingName}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {bld.rooms.slice(0, 16).map((rm) => {
                      const isMaint = rm.status === "MAINTENANCE" || rm.slotStatus === "MAINTENANCE";
                      const isBooked = rm.slotStatus === "BOOKED";
                      const active = selectedRoom?.id === rm.id;
                      return (
                        <button
                          key={rm.id}
                          type="button"
                          onClick={() => setSelectedRoom(rm)}
                          className={`rounded-lg border p-2 text-start ui-transition ${
                            active
                              ? "border-[#047857] ring-2 ring-[#047857]/30 bg-white"
                              : isMaint
                                ? "border-amber-300 bg-amber-50/70 hover:bg-amber-50"
                                : isBooked
                                  ? "border-red-200 bg-red-50/60 hover:bg-red-50"
                                  : "border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50"
                          }`}
                        >
                          <p className="text-[11px] font-bold text-slate-900 ltr-code truncate">{rm.code}</p>
                          <p className="text-[10px] text-slate-600 truncate">Niv. {rm.floorLevel} · {rm.normalCapacity} pl.</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Selected Room Inspector Card */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3">
          {selectedRoom ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-md bg-white border border-slate-200 px-2 py-0.5 text-xs font-bold text-slate-900 ltr-code">
                    {selectedRoom.code}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold inline-flex items-center gap-1 ${
                      selectedRoom.status === "MAINTENANCE"
                        ? "bg-amber-100 text-amber-900"
                        : "bg-emerald-100 text-emerald-900"
                    }`}
                  >
                    {selectedRoom.status === "MAINTENANCE" && <Wrench className="w-3 h-3" />}
                    {selectedRoom.status}
                  </span>
                </div>
                <p className="text-sm font-bold text-slate-900">{selectedRoom.name}</p>
                <dl className="grid grid-cols-2 gap-1.5 text-xs text-slate-600 pt-1">
                  <div>
                    <dt className="text-[10px] text-slate-400 uppercase">Bâtiment</dt>
                    <dd className="font-semibold text-slate-800 ltr-code">{selectedRoom.buildingCode}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400 uppercase">Étage</dt>
                    <dd className="font-semibold text-slate-800">{selectedRoom.floorLevel}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400 uppercase">Capacité</dt>
                    <dd className="font-semibold text-slate-800 ltr-code">{selectedRoom.normalCapacity}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400 uppercase">Affectation</dt>
                    <dd className="font-semibold text-slate-800 truncate">{selectedRoom.departmentCode || "Pool / Central"}</dd>
                  </div>
                </dl>
              </div>
              <Link
                href={`/rooms/${selectedRoom.id}`}
                className="w-full inline-flex items-center justify-center rounded-lg bg-[#047857] hover:bg-[#065f46] text-white text-xs font-semibold py-2 px-3 ui-transition"
              >
                Ouvrir la fiche salle
              </Link>
            </>
          ) : (
            <p className="text-xs text-slate-500 my-auto text-center">
              Cliquez sur un local dans la vue schématique pour consulter ses détails autorisés.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
