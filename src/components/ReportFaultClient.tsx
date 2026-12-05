"use client";

import React, { useEffect, useState } from "react";
import { Camera, CheckCircle2, Wrench } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  AlertBanner,
  Button,
  ButtonLink,
  inputCls,
  labelCls,
  PageHeader,
  selectCls,
  SurfaceCard,
} from "./ui/Primitives";

interface RoomOpt {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
}

export function ReportFaultClient() {
  const { t, pickName } = useI18n();
  const [rooms, setRooms] = useState<RoomOpt[]>([]);
  const [roomId, setRoomId] = useState("");
  const [inventoryItems, setInventoryItems] = useState<Array<{ id: string; inventoryCode: string; description: string }>>([]);
  const [inventoryItemId, setInventoryItemId] = useState("");
  const [isBlocking, setIsBlocking] = useState(true);
  const [description, setDescription] = useState("");
  const [urgency, setUrgency] = useState<"LOW" | "MEDIUM" | "HIGH" | "CRITICAL">("HIGH");
  const [category, setCategory] = useState("OTHER");
  const [interventionType, setInterventionType] = useState<"CORRECTIVE" | "PREVENTIVE">("CORRECTIVE");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [receipt, setReceipt] = useState<{
    id: string;
    ticketNumber: string;
    roomCode: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/rooms")
      .then(async (r) => {
        if (r.ok) return r.json();
        const pub = await fetch("/api/calendar/public").then((pr) => pr.json());
        return { rooms: pub.rooms || [] };
      })
      .then((d) => {
        const list: RoomOpt[] = d.rooms || [];
        setRooms(list);
        if (list.length > 0) setRoomId(list[0].id);
      })
      .catch(() => setRooms([]));
  }, []);

  useEffect(() => {
    if (!roomId) return;
    setInventoryItemId("");
    fetch(`/api/inventory?roomId=${roomId}`)
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setInventoryItems(d.items || []))
      .catch(() => setInventoryItems([]));
  }, [roomId]);

  function onPhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    setPhotoFile(file);
    if (file) {
      setPreviewUrl(URL.createObjectURL(file));
    } else {
      setPreviewUrl(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg("");

    const fd = new FormData();
    fd.append("roomId", roomId);
    if (inventoryItemId) fd.append("inventoryItemId", inventoryItemId);
    fd.append("isBlocking", String(isBlocking));
    fd.append("description", description);
    fd.append("urgency", urgency);
    fd.append("category", category);
    fd.append("interventionType", interventionType);
    if (photoFile) {
      fd.append("photo", photoFile);
    }

    try {
      const res = await fetch("/api/maintenance", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to submit report");
        setSubmitting(false);
        return;
      }
      setReceipt({
        id: data.ticket.id,
        ticketNumber: data.ticket.ticketNumber,
        roomCode: data.ticket.room.code,
      });
      setSubmitting(false);
    } catch {
      setErrorMsg("Network error");
      setSubmitting(false);
    }
  }

  if (receipt) {
    return (
      <SurfaceCard className="max-w-md mx-auto p-6 sm:p-8 text-center space-y-4 border-emerald-200">
        <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">{t("maint.receiptTitle")}</h1>
        <p className="text-sm text-slate-600">{t("maint.receiptBody")}</p>
        <div className="p-4 rounded-2xl surface-inset">
          <div className="text-xl font-bold text-[#991B1B] ltr-code">{receipt.ticketNumber}</div>
          <div className="text-xs font-semibold text-slate-500 mt-1 ltr-code">{receipt.roomCode}</div>
        </div>
        <div className="flex flex-col gap-2.5 pt-2">
          <ButtonLink href={`/maintenance/${receipt.id}`} variant="primary" size="lg" className="w-full">
            {t("common.details")}
          </ButtonLink>
          <ButtonLink href="/maintenance" variant="secondary" size="lg" className="w-full">
            {t("maint.title")}
          </ButtonLink>
        </div>
      </SurfaceCard>
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-5">
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <Wrench className="w-5 h-5" />
          </div>
        }
        title={t("maint.reportTitle")}
        subtitle={t("maint.reportSubtitle")}
      />

      {errorMsg && (
        <AlertBanner tone="error" role="alert">
          {errorMsg}
        </AlertBanner>
      )}

      <SurfaceCard className="p-4 sm:p-6">
        <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          <div>
            <label htmlFor="fault-room" className={labelCls}>
              {t("res.room")}
            </label>
            <select
              id="fault-room"
              required
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className={selectCls}
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {pickName(r)}
                </option>
              ))}
            </select>
          </div>

          {inventoryItems.length > 0 && (
            <div>
              <label htmlFor="fault-item" className={labelCls}>
                Équipement R7 concerné (optionnel)
              </label>
              <select
                id="fault-item"
                value={inventoryItemId}
                onChange={(e) => setInventoryItemId(e.target.value)}
                className={selectCls}
              >
                <option value="">Panne générale / Autre équipement</option>
                {inventoryItems.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.inventoryCode} — {it.description}
                  </option>
                ))}
              </select>
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#374151] cursor-pointer">
            <input
              type="checkbox"
              checked={isBlocking}
              onChange={(e) => setIsBlocking(e.target.checked)}
            />
            Panne bloquante (empêche l&apos;usage normal de la salle)
          </label>

          <div>
            <label htmlFor="fault-desc" className={labelCls}>
              {t("maint.description")}
            </label>
            <textarea
              id="fault-desc"
              required
              minLength={3}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex: Climatiseur en panne / Fuite d'eau..."
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="fault-category" className={labelCls}>
                {t("maint.category")}
              </label>
              <select
                id="fault-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={selectCls}
              >
                {["SAFETY", "ACCESSIBILITY", "IT_NETWORK", "ELECTRICAL", "HVAC", "PLUMBING", "STRUCTURAL", "EQUIPMENT", "OTHER"].map((cat) => (
                  <option key={cat} value={cat}>
                    {t(`maintCat.${cat}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fault-itype" className={labelCls}>
                {t("maint.interventionType")}
              </label>
              <select
                id="fault-itype"
                value={interventionType}
                onChange={(e) => setInterventionType(e.target.value as "CORRECTIVE" | "PREVENTIVE")}
                className={selectCls}
              >
                <option value="CORRECTIVE">{t("maintType.CORRECTIVE")}</option>
                <option value="PREVENTIVE">{t("maintType.PREVENTIVE")}</option>
              </select>
            </div>
          </div>

          <div>
            <span className={labelCls}>{t("maint.urgency")}</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const).map((u) => {
                const active = urgency === u;
                return (
                  <button
                    key={u}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setUrgency(u)}
                    className={`py-2.5 px-2 rounded-xl border text-xs font-semibold ui-transition cursor-pointer ${
                      active
                        ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {t(`urgency.${u}`)}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className={labelCls}>{t("maint.photo")}</label>
            <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 hover:bg-[#FEF2F2]/40 hover:border-blue-400 ui-transition cursor-pointer text-center">
              <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
                <Camera className="w-5 h-5" />
              </div>
              <span className="text-xs font-semibold text-slate-700">{t("maint.capturePhoto")}</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={onPhotoChange}
                className="sr-only"
              />
            </label>
            {previewUrl && (
              <img
                src={previewUrl}
                alt="Preview"
                className="mt-2.5 rounded-xl max-h-52 w-full object-cover border border-slate-200"
              />
            )}
          </div>

          <Button type="submit" variant="primary" size="lg" disabled={submitting} className="w-full">
            {submitting ? t("common.loading") : t("maint.submitReport")}
          </Button>
        </form>
      </SurfaceCard>
    </div>
  );
}
