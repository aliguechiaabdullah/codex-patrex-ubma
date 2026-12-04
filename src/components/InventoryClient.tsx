"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, Download, Package, Plus, Search } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  AlertBanner,
  Button,
  PageHeader,
  SurfaceCard,
  inputCls,
  labelCls,
  selectCls,
} from "./ui/Primitives";

interface InventoryRow {
  id: string;
  inventoryCode: string;
  description: string;
  category: string;
  condition: string;
  entryDate: string;
  currentRoomId: string;
  currentRoom: {
    id: string;
    code: string;
    name: string;
    ownerScope: string;
  };
  movements: Array<{
    id: string;
    movedAt: string;
    reason: string;
    fromRoom: { code: string } | null;
    toRoom: { code: string };
    actor: { fullName: string };
  }>;
}

interface RoomOption {
  id: string;
  code: string;
  name: string;
}

export function InventoryClient() {
  const { t, locale } = useI18n();
  const [items, setItems] = useState<InventoryRow[]>([]);
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [query, setQuery] = useState("");
  const [roomFilter, setRoomFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  // Move modal state
  const [movingItem, setMovingItem] = useState<InventoryRow | null>(null);
  const [toRoomId, setToRoomId] = useState("");
  const [moveReason, setMoveReason] = useState("");

  // Add item form state
  const [showAdd, setShowAdd] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newCat, setNewCat] = useState("FURNITURE");
  const [newRoomId, setNewRoomId] = useState("");

  const loadInventory = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set("q", query.trim());
      if (roomFilter) qs.set("roomId", roomFilter);
      const res = await fetch(`/api/inventory?${qs.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.items || []);
      setRooms(data.rooms || []);
      setCanManage(Boolean(data.canManage));
      if (!newRoomId && data.rooms?.length) setNewRoomId(data.rooms[0].id);
    } finally {
      setLoading(false);
    }
  }, [query, roomFilter, newRoomId]);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  async function submitMove(e: React.FormEvent) {
    e.preventDefault();
    if (!movingItem || !toRoomId || !moveReason.trim()) return;
    setMsg(null);
    const res = await fetch(`/api/inventory/${movingItem.id}/move`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toRoomId, reason: moveReason.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMsg({ tone: "error", text: data.error || "Move failed" });
    } else {
      setMsg({
        tone: "success",
        text: `Bien ${movingItem.inventoryCode} déplacé avec traçabilité R7.`,
      });
      setMovingItem(null);
      setMoveReason("");
      await loadInventory();
    }
  }

  async function submitAdd(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        inventoryCode: newCode,
        description: newDesc,
        category: newCat,
        roomId: newRoomId,
        entryDate: new Date().toISOString().slice(0, 10),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMsg({ tone: "error", text: data.error || "Create failed" });
    } else {
      setMsg({ tone: "success", text: `Article ${data.item.inventoryCode} enregistré.` });
      setShowAdd(false);
      setNewCode("");
      setNewDesc("");
      await loadInventory();
    }
  }

  const exportUrl = `/api/reports/export?doc=D-03&roomId=${roomFilter}&locale=${locale}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("inv.title")}
        subtitle="M1 / SA-02 — Numéros d'inventaire R7 uniques, suivi de l'état et mouvements atomiques traçables."
        leading={<Package className="w-6 h-6 text-[#B91C1C]" aria-hidden="true" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <a
              href={`${exportUrl}&format=pdf`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#CBD2DC] text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
            >
              <Download className="w-3.5 h-3.5" /> D-03 PDF
            </a>
            <a
              href={`${exportUrl}&format=csv`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#CBD2DC] text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
            >
              <Download className="w-3.5 h-3.5" /> D-03 CSV
            </a>
            {canManage && (
              <Button variant="primary" size="sm" onClick={() => setShowAdd(!showAdd)}>
                <Plus className="w-3.5 h-3.5" /> {t("inv.add")}
              </Button>
            )}
          </div>
        }
      />

      {msg && <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner>}

      {showAdd && canManage && (
        <SurfaceCard className="p-5 border-2 border-[#B91C1C]/30">
          <form onSubmit={submitAdd} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
            <div>
              <label className={labelCls}>N° Inventaire R7</label>
              <input
                required
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="R7-INV-2026-..."
                className={inputCls}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Description</label>
              <input
                required
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Vidéoprojecteur Laser Epson / Chaise Amphi"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Salle actuelle</label>
              <select
                value={newRoomId}
                onChange={(e) => setNewRoomId(e.target.value)}
                className={selectCls}
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} — {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <Button type="submit" variant="primary">
                {t("common.create")}
              </Button>
            </div>
          </form>
        </SurfaceCard>
      )}

      {movingItem && (
        <SurfaceCard className="p-5 border-2 border-[#B91C1C]/40 space-y-3">
          <h2 className="text-sm font-bold text-[#111827]">
            {t("inv.move")} : {movingItem.inventoryCode} ({movingItem.description})
          </h2>
          <form onSubmit={submitMove} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className={labelCls}>Salle de destination</label>
              <select
                required
                value={toRoomId}
                onChange={(e) => setToRoomId(e.target.value)}
                className={selectCls}
              >
                <option value="">Choisir une salle...</option>
                {rooms
                  .filter((r) => r.id !== movingItem.currentRoomId)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} — {r.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Motif du transfert (RG-15/16)</label>
              <input
                required
                value={moveReason}
                onChange={(e) => setMoveReason(e.target.value)}
                placeholder="Réaffectation pédagogique / Remplacement"
                className={inputCls}
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" variant="primary">
                Confirmer transfert
              </Button>
              <Button type="button" variant="ghost" onClick={() => setMovingItem(null)}>
                {t("common.cancel")}
              </Button>
            </div>
          </form>
        </SurfaceCard>
      )}

      <SurfaceCard className="p-4 flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[220px]">
          <label className={labelCls}>Recherche R7 / Description / Salle</label>
          <div className="relative">
            <Search className="w-4 h-4 text-[#6B7280] absolute start-3 top-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="R7-..., Projecteur, AMPHI-1..."
              className={`${inputCls} ps-9`}
            />
          </div>
        </div>
        <div className="w-64">
          <label className={labelCls}>Filtrer par local</label>
          <select
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
            className={selectCls}
          >
            <option value="">Tous les locaux</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code} — {r.name}
              </option>
            ))}
          </select>
        </div>
      </SurfaceCard>

      <SurfaceCard className="overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#4B5563]">{t("common.loading")}</div>
        ) : (
          <table className="w-full text-sm text-start border-collapse">
            <thead>
              <tr className="border-b border-[#E2E5EA] bg-[#F9FAFB] text-xs font-semibold text-[#374151]">
                <th className="py-3 px-4 text-start">N° Inventaire R7</th>
                <th className="py-3 px-4 text-start">Description & Catégorie</th>
                <th className="py-3 px-4 text-start">État</th>
                <th className="py-3 px-4 text-start">Local actuel</th>
                <th className="py-3 px-4 text-start">Dernier mouvement</th>
                <th className="py-3 px-4 text-end">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E5EA]">
              {items.map((item) => {
                const lastMove = item.movements[0];
                return (
                  <tr key={item.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4 font-bold text-[#111827] ltr-code">
                      {item.inventoryCode}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#111827]">{item.description}</div>
                      <div className="text-xs text-[#6B7280]">{item.category}</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold text-[#374151]">
                      {item.condition}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-[#111827] ltr-code">
                        {item.currentRoom.code}
                      </span>
                      <div className="text-xs text-[#6B7280]">{item.currentRoom.name}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#4B5563]">
                      {lastMove ? (
                        <div>
                          {lastMove.fromRoom?.code ?? "INIT"} → {lastMove.toRoom.code} (
                          {lastMove.reason})
                        </div>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-3 px-4 text-end">
                      {canManage && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setMovingItem(item);
                            setToRoomId("");
                          }}
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" /> {t("inv.move")}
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
    </div>
  );
}
