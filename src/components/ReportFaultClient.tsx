"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Camera, CheckCircle2, Wrench } from "lucide-react";
import { useI18n } from "./I18nProvider";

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
  const [description, setDescription] = useState("");
  const [urgency, setUrgency] = useState<"LOW" | "MEDIUM" | "HIGH" | "CRITICAL">("HIGH");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [receipt, setReceipt] = useState<{ id: string; ticketNumber: string; roomCode: string } | null>(null);

  useEffect(() => {
    fetch("/api/rooms")
      .then((r) => r.json())
      .then((d) => {
        const list: RoomOpt[] = d.rooms || [];
        setRooms(list);
        if (list.length > 0) setRoomId(list[0].id);
      });
  }, []);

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
    fd.append("description", description);
    fd.append("urgency", urgency);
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
      <div className="max-w-md mx-auto bg-white rounded-xl border border-emerald-200 p-6 text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">{t("maint.receiptTitle")}</h1>
        <p className="text-sm text-slate-600">{t("maint.receiptBody")}</p>
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-xl font-bold text-blue-700 ltr-code">{receipt.ticketNumber}</div>
          <div className="text-xs text-slate-500 mt-0.5 ltr-code">{receipt.roomCode}</div>
        </div>
        <div className="flex flex-col gap-2 pt-2">
          <Link
            href={`/maintenance/${receipt.id}`}
            className="w-full py-2.5 px-4 rounded-lg bg-blue-600 text-white text-sm font-semibold"
          >
            {t("common.details")}
          </Link>
          <Link
            href="/maintenance"
            className="w-full py-2.5 px-4 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium"
          >
            {t("maint.title")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="flex items-center gap-2">
        <Wrench className="w-5 h-5 text-amber-600 shrink-0" />
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900">{t("maint.reportTitle")}</h1>
          <p className="text-xs text-slate-600">{t("maint.reportSubtitle")}</p>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 space-y-4 text-sm">
        <div>
          <label htmlFor="fault-room" className="block text-xs font-semibold text-slate-700 mb-1">
            {t("res.room")}
          </label>
          <select
            id="fault-room"
            required
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
            className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-sm"
          >
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code} — {pickName(r)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="fault-desc" className="block text-xs font-semibold text-slate-700 mb-1">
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
            className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
          />
        </div>

        <div>
          <span className="block text-xs font-semibold text-slate-700 mb-1.5">{t("maint.urgency")}</span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setUrgency(u)}
                className={`py-2 px-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                  urgency === u
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-50 text-slate-700 border-slate-200"
                }`}
              >
                {t(`urgency.${u}`)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t("maint.photo")}</label>
          <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer text-center">
            <Camera className="w-6 h-6 text-blue-600" />
            <span className="text-xs font-medium text-slate-700">{t("maint.capturePhoto")}</span>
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
              className="mt-2 rounded-lg max-h-48 w-full object-cover border border-slate-200"
            />
          )}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
        >
          {submitting ? t("common.loading") : t("maint.submitReport")}
        </button>
      </form>
    </div>
  );
}
