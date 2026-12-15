"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Plus,
  Search,
  Users,
  UserPlus,
  TrendingUp,
  BarChart3,
  Pencil,
  Trash2,
  X,
  Loader2,
  AlertCircle,
} from "lucide-react";

type AttendanceBranch = "MAIN_BRANCH" | "SUBHASH_NAGAR" | "MEDCHAL" | "ALL_CAMPUSES";
type AttendanceServiceType =
  | "SUNDAY_FIRST_SERVICE"
  | "SUNDAY_SECOND_SERVICE"
  | "FRIDAY_FASTING_PRAYER"
  | "YOUTH_FELLOWSHIP"
  | "SPECIAL_REVIVAL";

interface WorshipAttendanceLog {
  id: string;
  serviceDate: string;
  branch: AttendanceBranch;
  serviceType: AttendanceServiceType;
  adultsCount: number;
  youthCount: number;
  childrenCount: number;
  firstTimeVisitors: number;
  totalHeadcount: number;
  usherLeaderName: string;
  notes?: string | null;
  updatedAt: string;
}

const BRANCH_LABELS: Record<AttendanceBranch, string> = {
  MAIN_BRANCH: "Main Branch",
  SUBHASH_NAGAR: "Subhash Nagar",
  MEDCHAL: "Medchal",
  ALL_CAMPUSES: "All Campuses",
};

const SERVICE_LABELS: Record<AttendanceServiceType, string> = {
  SUNDAY_FIRST_SERVICE: "Sunday 1st Service",
  SUNDAY_SECOND_SERVICE: "Sunday 2nd Service",
  FRIDAY_FASTING_PRAYER: "Friday Fasting Prayer",
  YOUTH_FELLOWSHIP: "Youth Fellowship",
  SPECIAL_REVIVAL: "Special Revival",
};

export default function PastorAttendanceReportsPage() {
  const [logs, setLogs] = useState<WorshipAttendanceLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [branchFilter, setBranchFilter] = useState<string>("ALL");
  const [timeframe, setTimeframe] = useState<"4W" | "12W" | "YTD">("12W");
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [showModal, setShowModal] = useState(false);
  const [editingLog, setEditingLog] = useState<WorshipAttendanceLog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WorshipAttendanceLog | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form
  const [serviceDate, setServiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [branch, setBranch] = useState<AttendanceBranch>("MAIN_BRANCH");
  const [serviceType, setServiceType] = useState<AttendanceServiceType>("SUNDAY_FIRST_SERVICE");
  const [adultsCount, setAdultsCount] = useState<number>(0);
  const [youthCount, setYouthCount] = useState<number>(0);
  const [childrenCount, setChildrenCount] = useState<number>(0);
  const [firstTimeVisitors, setFirstTimeVisitors] = useState<number>(0);
  const [usherLeaderName, setUsherLeaderName] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchLogs = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/reports/attendance", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.logs)) {
        setLogs(data.logs);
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
    fetchLogs();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchLogs();
    }, 10_000);

    const handleFocus = () => fetchLogs();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchLogs();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchLogs]);

  const filteredLogs = useMemo(() => {
    const now = Date.now();
    const cutoffMs =
      timeframe === "4W"
        ? 28 * 86400_000
        : timeframe === "12W"
        ? 84 * 86400_000
        : 365 * 86400_000;
    const q = searchQuery.trim().toLowerCase();

    return logs.filter((l) => {
      if (branchFilter !== "ALL" && l.branch !== branchFilter) return false;
      if (now - new Date(l.serviceDate).getTime() > cutoffMs) return false;
      if (!q) return true;
      return (
        BRANCH_LABELS[l.branch].toLowerCase().includes(q) ||
        SERVICE_LABELS[l.serviceType].toLowerCase().includes(q) ||
        l.usherLeaderName.toLowerCase().includes(q) ||
        new Date(l.serviceDate).toLocaleDateString().toLowerCase().includes(q)
      );
    });
  }, [logs, branchFilter, timeframe, searchQuery]);

  const kpis = useMemo(() => {
    const latest = filteredLogs[0]?.totalHeadcount ?? 0;
    const prev = filteredLogs[1]?.totalHeadcount ?? 0;
    const deltaPct = prev > 0 ? Math.round(((latest - prev) / prev) * 100) : 0;
    const visitors = filteredLogs.reduce((acc, l) => acc + l.firstTimeVisitors, 0);
    const totalSum = filteredLogs.reduce((acc, l) => acc + l.totalHeadcount, 0);
    const avg = filteredLogs.length > 0 ? Math.round(totalSum / filteredLogs.length) : 0;
    const visitorPct = totalSum > 0 ? Math.round((visitors / totalSum) * 100) : 0;

    return {
      weeklyTotal: latest,
      deltaPct,
      firstTimeVisitors: visitors,
      visitorPct,
      avgSunday: avg,
      growthRate: deltaPct,
    };
  }, [filteredLogs]);

  const chartPoints = useMemo(() => {
    const slice = [...filteredLogs].slice(0, 8).reverse();
    const maxVal = Math.max(1, ...slice.map((s) => s.totalHeadcount));
    return slice.map((s) => ({
      id: s.id,
      label: new Date(s.serviceDate).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      total: s.totalHeadcount,
      visitors: s.firstTimeVisitors,
      heightPct: Math.round((s.totalHeadcount / maxVal) * 100),
    }));
  }, [filteredLogs]);

  const handleExportCsv = () => {
    const headers = [
      "Service Date",
      "Branch",
      "Service Type",
      "Adults",
      "Youth",
      "Kids",
      "First-Time Visitors",
      "Total Headcount",
      "Recorded By",
    ];
    const rows = filteredLogs.map((l) => [
      new Date(l.serviceDate).toISOString().slice(0, 10),
      BRANCH_LABELS[l.branch],
      SERVICE_LABELS[l.serviceType],
      l.adultsCount,
      l.youthCount,
      l.childrenCount,
      l.firstTimeVisitors,
      l.totalHeadcount,
      `"${l.usherLeaderName.replace(/"/g, '""')}"`,
    ]);

    const csv = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kcm-attendance-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filteredLogs.length} attendance record(s) to CSV.`);
  };

  const openCreateModal = () => {
    setEditingLog(null);
    setServiceDate(new Date().toISOString().slice(0, 10));
    setBranch("MAIN_BRANCH");
    setServiceType("SUNDAY_FIRST_SERVICE");
    setAdultsCount(0);
    setYouthCount(0);
    setChildrenCount(0);
    setFirstTimeVisitors(0);
    setUsherLeaderName("");
    setNotes("");
    setFormError(null);
    setShowModal(true);
  };

  const openEditModal = (log: WorshipAttendanceLog) => {
    setEditingLog(log);
    setServiceDate(new Date(log.serviceDate).toISOString().slice(0, 10));
    setBranch(log.branch);
    setServiceType(log.serviceType);
    setAdultsCount(log.adultsCount);
    setYouthCount(log.youthCount);
    setChildrenCount(log.childrenCount);
    setFirstTimeVisitors(log.firstTimeVisitors);
    setUsherLeaderName(log.usherLeaderName);
    setNotes(log.notes || "");
    setFormError(null);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const url = editingLog
        ? `/api/pastor/reports/attendance/${editingLog.id}`
        : "/api/pastor/reports/attendance";
      const method = editingLog ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceDate,
          branch,
          serviceType,
          adultsCount: Number(adultsCount) || 0,
          youthCount: Number(youthCount) || 0,
          childrenCount: Number(childrenCount) || 0,
          firstTimeVisitors: Number(firstTimeVisitors) || 0,
          usherLeaderName,
          notes,
          ...(editingLog ? { updatedAt: editingLog.updatedAt } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Failed to save attendance record.");
        return;
      }

      setShowModal(false);
      showToast(editingLog ? "Attendance updated." : "Attendance logged.");
      await fetchLogs();
    } catch {
      setFormError("Network error while saving attendance.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/pastor/reports/attendance/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: deleteTarget.updatedAt }),
      });
      if (res.ok) {
        showToast("Attendance record deleted.");
        await fetchLogs();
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
                Worship Attendance Analytics &amp; Service Reports
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
                ATTENDANCE ANALYTICS
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Weekly congregation headcount, first-time visitor stats, service breakdown, and growth trends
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
              <span>Log Attendance</span>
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
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="ALL">All Branches</option>
              {(Object.keys(BRANCH_LABELS) as AttendanceBranch[]).map((b) => (
                <option key={b} value={b}>
                  {BRANCH_LABELS[b]}
                </option>
              ))}
            </select>

            {(["4W", "12W", "YTD"] as const).map((tf) => (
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
                {tf === "4W" ? "Last 4 Weeks" : tf === "12W" ? "Last 12 Weeks" : "Year to Date"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4-Card KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Weekly Total Headcount
            </p>
            <Users className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            {kpis.weeklyTotal}
          </p>
          <p className="text-[11px] font-semibold text-emerald-600 mt-1">
            {kpis.deltaPct >= 0 ? `+${kpis.deltaPct}%` : `${kpis.deltaPct}%`} vs last week
          </p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              First-Time Visitors
            </p>
            <UserPlus className="w-4 h-4 text-purple-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            {kpis.firstTimeVisitors}
          </p>
          <p className="text-[11px] font-semibold text-indigo-600 mt-1">
            {kpis.visitorPct}% of total attendance
          </p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Avg Sunday Attendance
            </p>
            <BarChart3 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            {kpis.avgSunday}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Rolling average</p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Monthly Growth Rate
            </p>
            <TrendingUp className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            {kpis.growthRate >= 0 ? `+${kpis.growthRate}%` : `${kpis.growthRate}%`}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Trajectory</p>
        </div>
      </div>

      {/* Lightweight Responsive Trend Visualization */}
      {chartPoints.length > 0 && (
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Weekly Headcount &amp; Visitor Trend
          </h2>
          <div className="h-44 flex items-end gap-2 sm:gap-4 pt-4">
            {chartPoints.map((pt) => (
              <div key={pt.id} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                  {pt.total}
                </span>
                <div className="w-full max-w-[40px] h-28 bg-slate-100 dark:bg-white/[0.04] rounded-t-lg flex items-end overflow-hidden">
                  <div
                    className="w-full bg-indigo-600 rounded-t-lg transition-all"
                    style={{ height: `${Math.max(8, pt.heightPct)}%` }}
                  />
                </div>
                <span className="text-[10px] text-slate-400 truncate w-full text-center">
                  {pt.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Service Attendance Ledger Table / Mobile Cards / Empty State */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading attendance records...</div>
        ) : filteredLogs.length === 0 ? (
          <div className="min-h-[220px] flex flex-col items-center justify-center p-6 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No service attendance records found for the selected filters.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Log First Service Attendance</span>
            </button>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-white/[0.06] text-[10px] font-bold tracking-wider uppercase text-slate-400">
                    <th className="py-3.5 px-5">Service Date</th>
                    <th className="py-3.5 px-4">Branch</th>
                    <th className="py-3.5 px-4">Service Type</th>
                    <th className="py-3.5 px-4">Adults / Youth / Kids</th>
                    <th className="py-3.5 px-4">First-Time Visitors</th>
                    <th className="py-3.5 px-4">Total Headcount</th>
                    <th className="py-3.5 px-4">Recorded By</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                  {filteredLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-white">
                        {new Date(l.serviceDate).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">
                        {BRANCH_LABELS[l.branch]}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">
                        {SERVICE_LABELS[l.serviceType]}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">
                        {l.adultsCount} / {l.youthCount} / {l.childrenCount}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-indigo-600">
                        {l.firstTimeVisitors}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                        {l.totalHeadcount}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">{l.usherLeaderName}</td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(l)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(l)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                          >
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
              {filteredLogs.map((l) => (
                <div key={l.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">
                        {new Date(l.serviceDate).toLocaleDateString()} • {BRANCH_LABELS[l.branch]}
                      </p>
                      <p className="text-slate-500">{SERVICE_LABELS[l.serviceType]}</p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-600 font-bold">
                      {l.totalHeadcount}
                    </span>
                  </div>
                  <p className="text-slate-400">
                    Visitors: {l.firstTimeVisitors} • Recorded by {l.usherLeaderName}
                  </p>
                  <div className="flex justify-end gap-3 pt-1">
                    <button type="button" onClick={() => openEditModal(l)} className="text-indigo-600 font-semibold">
                      Edit
                    </button>
                    <button type="button" onClick={() => setDeleteTarget(l)} className="text-red-500 font-semibold">
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Log / Edit Attendance Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingLog ? "Edit Service Attendance" : "Log Service Attendance"}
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="date"
                value={serviceDate}
                onChange={(e) => setServiceDate(e.target.value)}
                disabled={!!editingLog}
                className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value as AttendanceBranch)}
                disabled={!!editingLog}
                className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {(Object.keys(BRANCH_LABELS) as AttendanceBranch[]).map((b) => (
                  <option key={b} value={b}>
                    {BRANCH_LABELS[b]}
                  </option>
                ))}
              </select>
              <select
                value={serviceType}
                onChange={(e) => setServiceType(e.target.value as AttendanceServiceType)}
                disabled={!!editingLog}
                className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {(Object.keys(SERVICE_LABELS) as AttendanceServiceType[]).map((s) => (
                  <option key={s} value={s}>
                    {SERVICE_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Adults</label>
                <input
                  type="number"
                  min={0}
                  value={adultsCount}
                  onChange={(e) => setAdultsCount(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Youth</label>
                <input
                  type="number"
                  min={0}
                  value={youthCount}
                  onChange={(e) => setYouthCount(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Kids</label>
                <input
                  type="number"
                  min={0}
                  value={childrenCount}
                  onChange={(e) => setChildrenCount(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Visitors</label>
                <input
                  type="number"
                  min={0}
                  value={firstTimeVisitors}
                  onChange={(e) => setFirstTimeVisitors(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                />
              </div>
            </div>

            <input
              type="text"
              value={usherLeaderName}
              onChange={(e) => setUsherLeaderName(e.target.value)}
              placeholder="Usher Leader / Recorded By"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              required
            />

            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional service notes..."
              rows={2}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            />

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
                <span>{editingLog ? "Save Changes" : "Log Attendance"}</span>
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
              Delete Attendance Record?
            </h3>
            <p className="text-xs text-slate-500 mt-2">
              Are you sure you want to delete the attendance record for{" "}
              <span className="font-semibold">
                {new Date(deleteTarget.serviceDate).toLocaleDateString()}
              </span>
              ?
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
