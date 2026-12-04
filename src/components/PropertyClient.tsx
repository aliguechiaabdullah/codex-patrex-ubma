"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Download, FileText, Plus, Upload } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  Button,
  compactInputCls,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";

interface PropertyResponse {
  universities: Array<{
    id: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    faculties: Array<{
      id: string;
      code: string;
      name: string;
      nameEn: string;
      nameAr: string;
      buildings: Array<{
        id: string;
        code: string;
        name: string;
        nameEn: string;
        nameAr: string;
        constructionYear: number;
        totalAreaSqm: number;
        blocks: Array<{
          id: string;
          code: string;
          name: string;
          floors: Array<{
            id: string;
            levelNumber: number;
            label: string;
            rooms: Array<{
              id: string;
              code: string;
              name: string;
              nameEn: string;
              nameAr: string;
              areaSqm: number;
              constructionYear: number | null;
              condition: string | null;
              estimatedValue: number | null;
              responsibleUnit: { code: string; name: string; nameEn: string; nameAr: string } | null;
            }>;
          }>;
        }>;
      }>;
    }>;
  }>;
  centralBuildings?: Array<{
    id: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    constructionYear: number;
    totalAreaSqm: number;
  }>;
  plans: Array<{
    id: string;
    title: string;
    fileType: string;
    fileName: string;
    storagePath: string;
    building: { code: string; name: string } | null;
    room: { code: string; name: string } | null;
  }>;
  conditionReports: Array<{
    id: string;
    year: number;
    title: string;
    summary: string;
    totalBudget: number;
    findings: Array<{
      id: string;
      title: string;
      description: string;
      category?: string;
      isMajor?: boolean;
      priority: string;
      estimatedBudget: number;
      status: string;
      building: { code: string; name: string };
      room: { code: string; name: string } | null;
    }>;
  }>;
  canManage: boolean;
}

export function PropertyClient() {
  const { t, pickName } = useI18n();
  const [data, setData] = useState<PropertyResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [planTitle, setPlanTitle] = useState("");
  const [planBuildingId, setPlanBuildingId] = useState("");
  const [planFile, setPlanFile] = useState<File | null>(null);

  const [findingTitle, setFindingTitle] = useState("");
  const [findingDesc, setFindingDesc] = useState("");
  const [findingCategory, setFindingCategory] = useState<"SAFETY" | "ACCESSIBILITY" | "STRUCTURAL" | "MEP" | "ENERGY" | "OTHER">("SAFETY");
  const [findingIsMajor, setFindingIsMajor] = useState(true);
  const [findingPriority, setFindingPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "CRITICAL">(
    "HIGH"
  );
  const [findingBudget, setFindingBudget] = useState("450000");

  async function load() {
    setLoading(true);
    const res = await fetch("/api/property");
    if (res.ok) {
      const json: PropertyResponse = await res.json();
      setData(json);
      const firstBld = json.universities?.[0]?.faculties?.[0]?.buildings?.[0]?.id || "";
      if (!planBuildingId && firstBld) setPlanBuildingId(firstBld);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function uploadPlan(e: React.FormEvent) {
    e.preventDefault();
    if (!planFile || !planTitle) return;
    const fd = new FormData();
    fd.append("title", planTitle);
    if (planBuildingId) fd.append("buildingId", planBuildingId);
    fd.append("file", planFile);
    const res = await fetch("/api/property/plans", { method: "POST", body: fd });
    if (res.ok) {
      setPlanTitle("");
      setPlanFile(null);
      load();
    }
  }

  async function addFinding(e: React.FormEvent) {
    e.preventDefault();
    const reportId = data?.conditionReports?.[0]?.id;
    if (!reportId || !planBuildingId) return;
    const res = await fetch("/api/property/findings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reportId,
        buildingId: planBuildingId,
        title: findingTitle,
        description: findingDesc,
        category: findingCategory,
        isMajor: findingIsMajor,
        priority: findingPriority,
        estimatedBudget: Number(findingBudget),
      }),
    });
    if (res.ok) {
      setFindingTitle("");
      setFindingDesc("");
      load();
    }
  }

  if (loading || !data) return <LoadingSkeleton rows={3} />;

  const buildings = data.universities?.[0]?.faculties?.[0]?.buildings || [];

  return (
    <div className="space-y-6">
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
        }
        title={t("prop.title")}
        subtitle={t("prop.hierarchy")}
      />

      <div className="space-y-4">
        {data.universities.map((uni) => (
          <SurfaceCard key={uni.id} className="p-5 space-y-4">
            <div className="font-bold text-slate-900 text-base">
              <span className="ltr-code text-[#991B1B]">{uni.code}</span> — {pickName(uni)}
            </div>
            {uni.faculties.map((fac) => (
              <div key={fac.id} className="ps-4 border-s-2 border-[#FECACA] space-y-4">
                <div className="font-semibold text-slate-800 text-sm">
                  <span className="ltr-code">{fac.code}</span> — {pickName(fac)}
                </div>
                {fac.buildings.map((bld) => (
                  <details
                    key={bld.id}
                    open
                    className="surface-inset rounded-xl p-3.5"
                  >
                    <summary className="cursor-pointer font-bold text-sm text-slate-900 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="ltr-code text-[#991B1B]">{bld.code}</span> — {pickName(bld)}
                      </span>
                      <span className="text-xs text-slate-500 font-medium ltr-code">
                        {bld.totalAreaSqm} m² · {bld.constructionYear}
                      </span>
                    </summary>
                    <div className="mt-3 space-y-2.5 ps-3">
                      {bld.blocks.map((blk) => (
                        <div key={blk.id} className="space-y-2">
                          <div className="text-xs font-bold text-slate-700">
                            {blk.name} ({blk.code})
                          </div>
                          {blk.floors.map((flr) => (
                            <div
                              key={flr.id}
                              className="ps-3 border-s border-slate-300 space-y-1.5"
                            >
                              <div className="text-xs font-semibold text-slate-600">{flr.label}</div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                {flr.rooms.map((rm) => (
                                  <Link
                                    key={rm.id}
                                    href={`/rooms/${rm.id}`}
                                    className="p-2.5 rounded-xl bg-white border border-slate-200/90 hover:border-blue-400 ui-transition text-xs"
                                  >
                                    <div className="font-bold text-[#991B1B] ltr-code">{rm.code}</div>
                                    <div className="font-semibold text-slate-900 truncate">
                                      {pickName(rm)}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5 ltr-code">
                                      {rm.areaSqm} m² · {rm.condition ?? "N/A"} ·{" "}
                                      {rm.estimatedValue !== null
                                        ? `${(rm.estimatedValue / 1000000).toFixed(1)}M DZD`
                                        : t("rep.missingData")}
                                    </div>
                                  </Link>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
            ))}
          </SurfaceCard>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SurfaceCard className="p-5 space-y-4">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#B91C1C]" />
            <span>{t("prop.plans")}</span>
          </h2>
          {data.canManage && (
            <form onSubmit={uploadPlan} className="space-y-2.5 p-3.5 rounded-xl surface-inset text-xs">
              <input
                required
                value={planTitle}
                onChange={(e) => setPlanTitle(e.target.value)}
                placeholder={t("prop.uploadPlan")}
                className={compactInputCls}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={planBuildingId}
                  onChange={(e) => setPlanBuildingId(e.target.value)}
                  className={compactInputCls}
                >
                  {buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {pickName(b)}
                    </option>
                  ))}
                </select>
                <input
                  type="file"
                  accept=".pdf,.dwg"
                  required
                  onChange={(e) => setPlanFile(e.target.files?.[0] || null)}
                  className="text-xs file:me-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:bg-slate-200 file:text-slate-800 file:font-semibold"
                />
              </div>
              <Button type="submit" variant="primary" size="sm">
                <Upload className="w-3.5 h-3.5" />
                <span>{t("prop.uploadPlan")}</span>
              </Button>
            </form>
          )}
          <ul className="divide-y divide-slate-100 text-xs">
            {data.plans.map((p) => (
              <li key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-slate-900">{p.title}</div>
                  <div className="text-slate-500 ltr-code">
                    {p.fileName} ({p.fileType})
                  </div>
                </div>
                <a
                  href={`/api/files/${p.storagePath}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold ui-transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t("common.download")}</span>
                </a>
              </li>
            ))}
          </ul>
        </SurfaceCard>

        <SurfaceCard className="p-5 space-y-4">
          <h2 className="font-bold text-slate-900">{t("prop.annualReport")}</h2>
          {data.conditionReports.map((rep) => (
            <div key={rep.id} className="space-y-3 text-xs">
              <div className="p-3.5 rounded-xl surface-inset">
                <div className="font-bold text-slate-900">
                  {rep.title} ({rep.year})
                </div>
                <div className="text-slate-600 mt-0.5">{rep.summary}</div>
                <div className="font-bold text-[#991B1B] mt-1.5 ltr-code">
                  Budget estimé total: {rep.totalBudget.toLocaleString()} DZD
                </div>
              </div>
              <ul className="divide-y divide-slate-100">
                {rep.findings.map((f) => (
                  <li key={f.id} className="py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-900">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{f.title}</span>
                        {(f.isMajor || f.category === "SAFETY" || f.category === "ACCESSIBILITY") && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                            {t(`findCat.${f.category || "SAFETY"}`)} · {t("prop.majorFinding")}
                          </span>
                        )}
                      </div>
                      <span className="ltr-code text-slate-700">
                        {f.estimatedBudget.toLocaleString()} DZD
                      </span>
                    </div>
                    <div className="text-slate-600 mt-0.5">{f.description}</div>
                    <div className="text-slate-400 mt-0.5 ltr-code">
                      {f.building.code} · {f.priority}
                    </div>
                  </li>
                ))}
              </ul>

              {data.canManage && (
                <form onSubmit={addFinding} className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="font-semibold text-slate-700">{t("prop.addFinding")}</div>
                  <input
                    required
                    value={findingTitle}
                    onChange={(e) => setFindingTitle(e.target.value)}
                    placeholder="Titre du constat..."
                    className={compactInputCls}
                  />
                  <input
                    required
                    value={findingDesc}
                    onChange={(e) => setFindingDesc(e.target.value)}
                    placeholder="Description / travaux prioritaires..."
                    className={compactInputCls}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={findingCategory}
                      onChange={(e) =>
                        setFindingCategory(
                          e.target.value as "SAFETY" | "ACCESSIBILITY" | "STRUCTURAL" | "MEP" | "ENERGY" | "OTHER"
                        )
                      }
                      className={compactInputCls}
                    >
                      {["SAFETY", "ACCESSIBILITY", "STRUCTURAL", "MEP", "ENERGY", "OTHER"].map((cat) => (
                        <option key={cat} value={cat}>
                          {t(`findCat.${cat}`)}
                        </option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 px-2">
                      <input
                        type="checkbox"
                        checked={findingIsMajor}
                        onChange={(e) => setFindingIsMajor(e.target.checked)}
                        className="rounded border-slate-300 text-[#B91C1C]"
                      />
                      <span>{t("prop.majorFinding")}</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={findingPriority}
                      onChange={(e) =>
                        setFindingPriority(e.target.value as "LOW" | "MEDIUM" | "HIGH" | "CRITICAL")
                      }
                      className={compactInputCls}
                    >
                      <option value="LOW">{t("urgency.LOW")}</option>
                      <option value="MEDIUM">{t("urgency.MEDIUM")}</option>
                      <option value="HIGH">{t("urgency.HIGH")}</option>
                      <option value="CRITICAL">{t("urgency.CRITICAL")}</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      value={findingBudget}
                      onChange={(e) => setFindingBudget(e.target.value)}
                      className={compactInputCls}
                    />
                  </div>
                  <Button type="submit" variant="secondary" size="sm">
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t("prop.addFinding")}</span>
                  </Button>
                </form>
              )}
            </div>
          ))}
        </SurfaceCard>
      </div>
    </div>
  );
}
