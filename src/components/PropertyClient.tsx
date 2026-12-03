"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Download, FileText, Plus, Upload } from "lucide-react";
import { useI18n } from "./I18nProvider";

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
              constructionYear: number;
              condition: string;
              estimatedValue: number;
              responsibleUnit: { code: string; name: string; nameEn: string; nameAr: string };
            }>;
          }>;
        }>;
      }>;
    }>;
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

  // Plan upload
  const [planTitle, setPlanTitle] = useState("");
  const [planBuildingId, setPlanBuildingId] = useState("");
  const [planFile, setPlanFile] = useState<File | null>(null);

  // Finding form
  const [findingTitle, setFindingTitle] = useState("");
  const [findingDesc, setFindingDesc] = useState("");
  const [findingPriority, setFindingPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "CRITICAL">("HIGH");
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

  if (loading || !data) return <div className="h-48 bg-white rounded-xl border animate-pulse" />;

  const buildings = data.universities?.[0]?.faculties?.[0]?.buildings || [];

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <Building2 className="w-6 h-6 text-blue-600" />
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("prop.title")}</h1>
        </div>
        <p className="text-xs text-slate-600 mt-1">{t("prop.hierarchy")}</p>
      </div>

      {/* Hierarchy Tree */}
      <div className="space-y-4">
        {data.universities.map((uni) => (
          <div key={uni.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="font-bold text-slate-900 text-base">
              <span className="ltr-code text-blue-700">{uni.code}</span> — {pickName(uni)}
            </div>
            {uni.faculties.map((fac) => (
              <div key={fac.id} className="ps-4 border-s-2 border-blue-200 space-y-4">
                <div className="font-semibold text-slate-800 text-sm">
                  <span className="ltr-code">{fac.code}</span> — {pickName(fac)}
                </div>
                {fac.buildings.map((bld) => (
                  <details key={bld.id} open className="bg-slate-50 rounded-lg border border-slate-200 p-3">
                    <summary className="cursor-pointer font-semibold text-sm text-slate-900 flex items-center justify-between">
                      <span>
                        <span className="ltr-code text-blue-700">{bld.code}</span> — {pickName(bld)}
                      </span>
                      <span className="text-xs text-slate-500 font-normal">
                        {bld.totalAreaSqm} m² · {bld.constructionYear}
                      </span>
                    </summary>
                    <div className="mt-3 space-y-2 ps-3">
                      {bld.blocks.map((blk) => (
                        <div key={blk.id} className="space-y-1.5">
                          <div className="text-xs font-bold text-slate-700">{blk.name} ({blk.code})</div>
                          {blk.floors.map((flr) => (
                            <div key={flr.id} className="ps-3 border-s border-slate-300 space-y-1">
                              <div className="text-xs font-medium text-slate-600">{flr.label}</div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                {flr.rooms.map((rm) => (
                                  <Link
                                    key={rm.id}
                                    href={`/rooms/${rm.id}`}
                                    className="p-2 rounded bg-white border border-slate-200 hover:border-blue-300 text-xs"
                                  >
                                    <div className="font-bold text-blue-700 ltr-code">{rm.code}</div>
                                    <div className="font-medium text-slate-900 truncate">{pickName(rm)}</div>
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                      {rm.areaSqm} m² · {rm.condition} · {(rm.estimatedValue / 1000000).toFixed(1)}M DZD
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
          </div>
        ))}
      </div>

      {/* Plans & Annual Condition Report */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="font-semibold text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-600" />
            <span>{t("prop.plans")}</span>
          </h2>
          {data.canManage && (
            <form onSubmit={uploadPlan} className="space-y-2 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <input
                required
                value={planTitle}
                onChange={(e) => setPlanTitle(e.target.value)}
                placeholder={t("prop.uploadPlan")}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={planBuildingId}
                  onChange={(e) => setPlanBuildingId(e.target.value)}
                  className="px-2 py-1.5 rounded border border-slate-300 bg-white"
                >
                  {buildings.map((b) => (
                    <option key={b.id} value={b.id}>{b.code} — {pickName(b)}</option>
                  ))}
                </select>
                <input
                  type="file"
                  accept=".pdf,.dwg"
                  required
                  onChange={(e) => setPlanFile(e.target.files?.[0] || null)}
                  className="text-xs"
                />
              </div>
              <button type="submit" className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-blue-600 text-white font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{t("prop.uploadPlan")}</span>
              </button>
            </form>
          )}
          <ul className="divide-y divide-slate-100 text-xs">
            {data.plans.map((p) => (
              <li key={p.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-slate-900">{p.title}</div>
                  <div className="text-slate-500 ltr-code">{p.fileName} ({p.fileType})</div>
                </div>
                <a
                  href={`/api/files/${p.storagePath}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t("common.download")}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="font-semibold text-slate-900">{t("prop.annualReport")}</h2>
          {data.conditionReports.map((rep) => (
            <div key={rep.id} className="space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-bold text-slate-900">{rep.title} ({rep.year})</div>
                <div className="text-slate-600 mt-0.5">{rep.summary}</div>
                <div className="font-bold text-blue-700 mt-1 ltr-code">
                  Budget estimé total: {rep.totalBudget.toLocaleString()} DZD
                </div>
              </div>
              <ul className="divide-y divide-slate-100">
                {rep.findings.map((f) => (
                  <li key={f.id} className="py-2">
                    <div className="flex items-center justify-between font-semibold text-slate-900">
                      <span>{f.title}</span>
                      <span className="ltr-code text-slate-700">{f.estimatedBudget.toLocaleString()} DZD</span>
                    </div>
                    <div className="text-slate-600">{f.description}</div>
                    <div className="text-slate-400 mt-0.5">{f.building.code} · {f.priority}</div>
                  </li>
                ))}
              </ul>

              {data.canManage && (
                <form onSubmit={addFinding} className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="font-semibold text-slate-700">{t("prop.addFinding")}</div>
                  <input
                    required
                    value={findingTitle}
                    onChange={(e) => setFindingTitle(e.target.value)}
                    placeholder="Titre du constat..."
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300"
                  />
                  <input
                    required
                    value={findingDesc}
                    onChange={(e) => setFindingDesc(e.target.value)}
                    placeholder="Description / travaux prioritaires..."
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={findingPriority}
                      onChange={(e) => setFindingPriority(e.target.value as "LOW" | "MEDIUM" | "HIGH" | "CRITICAL")}
                      className="px-2 py-1.5 rounded border border-slate-300 bg-white"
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
                      className="px-2.5 py-1.5 rounded border border-slate-300"
                    />
                  </div>
                  <button type="submit" className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-slate-900 text-white font-semibold cursor-pointer">
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t("prop.addFinding")}</span>
                  </button>
                </form>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
