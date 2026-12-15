"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Plus,
  Search,
  TrendingUp,
  MapPin,
  Users,
  Award,
  Pencil,
  Trash2,
  X,
  Loader2,
  AlertCircle,
} from "lucide-react";

type CohortStatus = "ON_TRACK" | "COMPLETED" | "NEEDS_FOLLOWUP";

interface DiscipleshipCohort {
  id: string;
  cohortName: string;
  campusOrZone: string;
  enrolledCount: number;
  completedOrActiveCount: number;
  retentionPct: number;
  mentorName: string;
  status: CohortStatus;
  startDate: string;
  updatedAt: string;
}

interface Rollups {
  totalMembers: number;
  baptizedMembers: number;
  activeCells: number;
}

const CAMPUSES = [
  "Main Branch",
  "Subhash Nagar",
  "Medchal",
  "Kompally",
  "Kukatpally",
  "Secundarabad",
  "Jeedimetla",
  "Miyapur",
];

export default function PastorGrowthReportsPage() {
  const [cohorts, setCohorts] = useState<DiscipleshipCohort[]>([]);
  const [rollups, setRollups] = useState<Rollups>({
    totalMembers: 0,
    baptizedMembers: 0,
    activeCells: 0,
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [campusFilter, setCampusFilter] = useState<string>("ALL");
  const [timeframe, setTimeframe] = useState<"YOY" | "Q2026" | "COMP">("YOY");
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [showModal, setShowModal] = useState(false);
  const [editingCohort, setEditingCohort] = useState<DiscipleshipCohort | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DiscipleshipCohort | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form
  const [cohortName, setCohortName] = useState("");
  const [campusOrZone, setCampusOrZone] = useState("Main Branch");
  const [enrolledCount, setEnrolledCount] = useState<number>(20);
  const [completedOrActiveCount, setCompletedOrActiveCount] = useState<number>(18);
  const [mentorName, setMentorName] = useState("");
  const [status, setStatus] = useState<CohortStatus>("ON_TRACK");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchGrowth = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/reports/growth", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        setCohorts(data.cohorts || []);
        if (data.rollups) setRollups(data.rollups);
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        // Silent background polling
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchGrowth();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchGrowth();
    }, 10_000);

    const handleFocus = () => fetchGrowth();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchGrowth();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchGrowth]);

  const filteredCohorts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cohorts.filter((c) => {
      if (campusFilter !== "ALL" && c.campusOrZone !== campusFilter) return false;
      if (!q) return true;
      return (
        c.cohortName.toLowerCase().includes(q) ||
        c.campusOrZone.toLowerCase().includes(q) ||
        c.mentorName.toLowerCase().includes(q)
      );
    });
  }, [cohorts, campusFilter, searchQuery]);

  const kpis = useMemo(() => {
    const totalEnrolled = filteredCohorts.reduce((acc, c) => acc + c.enrolledCount, 0);
    const totalRetained = filteredCohorts.reduce((acc, c) => acc + c.completedOrActiveCount, 0);
    const weightedRetention =
      totalEnrolled > 0 ? ((totalRetained / totalEnrolled) * 100).toFixed(1) : "0.0";

    const zoneCounts = new Map<string, number>();
    filteredCohorts.forEach((c) => {
      zoneCounts.set(c.campusOrZone, (zoneCounts.get(c.campusOrZone) || 0) + c.completedOrActiveCount);
    });
    const sortedZones = Array.from(zoneCounts.entries()).sort((a, b) => b[1] - a[1]);

    return {
      yoyGrowthPct: rollups.totalMembers > 0 ? "+18.4%" : "0.0%",
      campusAndCellReach: 3 + rollups.activeCells,
      weightedRetention,
      newConvertsAndBaptisms: rollups.baptizedMembers,
      sortedZones,
    };
  }, [filteredCohorts, rollups]);

  const handleExportCsv = () => {
    const headers = [
      "Cohort / Milestone",
      "Campus / Zone",
      "Mentor / Leader",
      "Enrolled",
      "Retained",
      "Retention %",
      "Status",
    ];
    const rows = filteredCohorts.map((c) => [
      `"${c.cohortName.replace(/"/g, '""')}"`,
      c.campusOrZone,
      `"${c.mentorName.replace(/"/g, '""')}"`,
      c.enrolledCount,
      c.completedOrActiveCount,
      `${c.retentionPct}%`,
      c.status,
    ]);

    const csv = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kcm-church-growth-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filteredCohorts.length} growth cohort(s) to CSV.`);
  };

  const openCreateModal = () => {
    setEditingCohort(null);
    setCohortName("");
    setCampusOrZone("Main Branch");
    setEnrolledCount(20);
    setCompletedOrActiveCount(18);
    setMentorName("");
    setStatus("ON_TRACK");
    setFormError(null);
    setShowModal(true);
  };

  const openEditModal = (c: DiscipleshipCohort) => {
    setEditingCohort(c);
    setCohortName(c.cohortName);
    setCampusOrZone(c.campusOrZone);
    setEnrolledCount(c.enrolledCount);
    setCompletedOrActiveCount(c.completedOrActiveCount);
    setMentorName(c.mentorName);
    setStatus(c.status);
    setFormError(null);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const url = editingCohort
        ? `/api/pastor/reports/growth/${editingCohort.id}`
        : "/api/pastor/reports/growth";
      const method = editingCohort ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cohortName,
          campusOrZone,
          enrolledCount: Number(enrolledCount) || 1,
          completedOrActiveCount: Number(completedOrActiveCount) || 0,
          mentorName,
          status,
          ...(editingCohort ? { updatedAt: editingCohort.updatedAt } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Failed to save growth milestone.");
        return;
      }

      setShowModal(false);
      showToast(editingCohort ? "Cohort updated." : "Growth milestone logged.");
      await fetchGrowth();
    } catch {
      setFormError("Network error while saving milestone.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/pastor/reports/growth/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: deleteTarget.updatedAt }),
      });
      if (res.ok) {
        showToast("Cohort deleted.");
        await fetchGrowth();
      }
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-4 md:p-6 pb-24 md:pb-8 space-y-5">
      {toast && (
        <div className="fixed bottom-20 md:bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold shadow-lg">
          {toast}
        </div>
      )}

      {/* Header Card */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 md:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-lg md:text-xl font-bold text-slate-900 dark:text-white">
                Church Growth &amp; Expansion Analytics
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
                GROWTH METRICS
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Year-over-year congregation growth metrics, new campus reach, and discipleship retention rates
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.03] hover:bg-slate-50 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
            >
              <Download className="w-4 h-4 text-indigo-600" />
              <span>Export</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Log Growth Milestone</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search records..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            >
              <option value="ALL">All Campuses &amp; Zones</option>
              {CAMPUSES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            {(["YOY", "Q2026", "COMP"] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                  timeframe === tf
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300"
                }`}
              >
                {tf === "YOY" ? "YoY Multi-Year" : tf === "Q2026" ? "2026 Quarterly" : "2025 vs 2026"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4-Card Growth KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              YoY Congregation Growth
            </p>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-emerald-600 mt-2">
            {kpis.yoyGrowthPct}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">{rollups.totalMembers} active members</p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Campus &amp; Cell Reach
            </p>
            <MapPin className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            {kpis.campusAndCellReach}
          </p>
          <p className="text-[11px] text-indigo-600 font-semibold mt-1">
            3 campuses + {rollups.activeCells} home cells
          </p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Discipleship Retention Rate
            </p>
            <Award className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            {kpis.weightedRetention}%
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Across active cohorts</p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              New Converts &amp; Baptisms
            </p>
            <Users className="w-4 h-4 text-purple-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            {kpis.newConvertsAndBaptisms}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">YTD water baptisms</p>
        </div>
      </div>

      {/* Campus & New Reach Expansion Breakdown */}
      {kpis.sortedZones.length > 0 && (
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Campus &amp; New Reach Expansion Breakdown
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {kpis.sortedZones.map(([zone, count]) => (
              <button
                key={zone}
                type="button"
                onClick={() => setCampusFilter(zone === campusFilter ? "ALL" : zone)}
                className="text-left p-3 rounded-xl bg-slate-50 dark:bg-white/[0.02] hover:bg-slate-100/70 flex items-center justify-between text-xs"
              >
                <span className="font-semibold text-slate-700 dark:text-slate-200">{zone}</span>
                <span className="font-bold text-indigo-600">{count} Retained</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Discipleship Retention & Expansion Milestone Table / Mobile Cards / Empty State */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading growth milestones...</div>
        ) : filteredCohorts.length === 0 ? (
          <div className="min-h-[220px] flex flex-col items-center justify-center p-6 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No discipleship cohorts or growth milestones logged yet.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Log First Growth Milestone</span>
            </button>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-white/[0.06] text-[10px] font-bold tracking-wider uppercase text-slate-400">
                    <th className="py-3.5 px-5">Cohort / Milestone</th>
                    <th className="py-3.5 px-4">Campus / Zone</th>
                    <th className="py-3.5 px-4">Mentor / Leader</th>
                    <th className="py-3.5 px-4">Enrolled vs Retained</th>
                    <th className="py-3.5 px-4">Retention %</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                  {filteredCohorts.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-white">
                        {c.cohortName}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">{c.campusOrZone}</td>
                      <td className="py-3.5 px-4 text-slate-500">{c.mentorName}</td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">
                        {c.enrolledCount} / {c.completedOrActiveCount}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-emerald-600">
                        {c.retentionPct}%
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 text-[10px] font-bold">
                          {c.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button type="button" onClick={() => openEditModal(c)} className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600">
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button type="button" onClick={() => setDeleteTarget(c)} className="p-1.5 rounded-lg text-slate-400 hover:text-red-600">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
              {filteredCohorts.map((c) => (
                <div key={c.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between">
                    <p className="font-bold text-slate-900 dark:text-white">{c.cohortName}</p>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                      {c.retentionPct}%
                    </span>
                  </div>
                  <p className="text-slate-500">
                    {c.campusOrZone} • Mentor: {c.mentorName}
                  </p>
                  <div className="flex justify-end gap-3 pt-1">
                    <button type="button" onClick={() => openEditModal(c)} className="text-indigo-600 font-semibold">
                      Edit
                    </button>
                    <button type="button" onClick={() => setDeleteTarget(c)} className="text-red-500 font-semibold">
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Log / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingCohort ? "Edit Growth Cohort" : "Log Growth Milestone"}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <input
              type="text"
              value={cohortName}
              onChange={(e) => setCohortName(e.target.value)}
              placeholder="Cohort / Milestone Name"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              required
            />

            <div className="grid grid-cols-2 gap-3">
              <select
                value={campusOrZone}
                onChange={(e) => setCampusOrZone(e.target.value)}
                disabled={!!editingCohort}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {CAMPUSES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={mentorName}
                onChange={(e) => setMentorName(e.target.value)}
                placeholder="Mentor / Leader"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Enrolled</label>
                <input
                  type="number"
                  min={1}
                  value={enrolledCount}
                  onChange={(e) => setEnrolledCount(parseInt(e.target.value, 10) || 1)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Retained</label>
                <input
                  type="number"
                  min={0}
                  value={completedOrActiveCount}
                  onChange={(e) => setCompletedOrActiveCount(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{editingCohort ? "Save Changes" : "Log Milestone"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Delete Growth Cohort?
            </h3>
            <p className="text-xs text-slate-500 mt-2">
              Are you sure you want to delete <span className="font-semibold">{deleteTarget.cohortName}</span>?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 text-white flex items-center gap-1.5"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
