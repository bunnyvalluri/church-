"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Users,
  UserCheck,
  Sparkles,
  RefreshCw,
  Plus,
  Search,
  Phone,
  Mail,
  MessageCircle,
  CheckCircle2,
  XCircle,
  Trash2,
  X,
  Loader2,
  AlertCircle,
  Calendar,
} from "lucide-react";

type Department =
  | "USHERING"
  | "CHOIR"
  | "SOUND_AV"
  | "SUNDAY_SCHOOL"
  | "COMMUNITY_OUTREACH";

type VolunteerStatus = "PENDING" | "ACTIVE" | "INACTIVE" | "REJECTED";

interface VolunteerShift {
  id: string;
  serviceDate: string;
  roleLabel: string;
  notes?: string | null;
}

interface VolunteerApplication {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  department: Department;
  status: VolunteerStatus;
  availability: string;
  skillsNotes?: string | null;
  isTestRecord: boolean;
  updatedAt: string;
  shifts?: VolunteerShift[];
}

interface KpiCounts {
  totalApplications: number;
  activeServing: number;
  pendingReview: number;
}

const DEPARTMENT_LABELS: Record<Department, string> = {
  USHERING: "Ushering",
  CHOIR: "Choir",
  SOUND_AV: "Sound & AV",
  SUNDAY_SCHOOL: "Sunday School",
  COMMUNITY_OUTREACH: "Community Outreach",
};

const STATUS_LABELS: Record<VolunteerStatus, string> = {
  PENDING: "Pending Review",
  ACTIVE: "Active Serving",
  INACTIVE: "Inactive",
  REJECTED: "Rejected",
};

export default function PastorVolunteersPage() {
  const [volunteers, setVolunteers] = useState<VolunteerApplication[]>([]);
  const [kpis, setKpis] = useState<KpiCounts>({
    totalApplications: 0,
    activeServing: 0,
    pendingReview: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  // Modals & Drawer
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedVolunteer, setSelectedVolunteer] = useState<VolunteerApplication | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: "DELETE_ONE" | "PURGE_TEST";
    target?: VolunteerApplication;
  } | null>(null);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  // Add/Edit form state
  const [formFullName, setFormFullName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formDepartment, setFormDepartment] = useState<Department>("USHERING");
  const [formStatus, setFormStatus] = useState<VolunteerStatus>("PENDING");
  const [formAvailability, setFormAvailability] = useState("Sunday Morning");
  const [formSkillsNotes, setFormSkillsNotes] = useState("");
  const [formIsTest, setFormIsTest] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [purging, setPurging] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchVolunteers = useCallback(async (isManual = false) => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (isManual) setRefreshing(true);

    try {
      const res = await fetch("/api/pastor/volunteers", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        setVolunteers(data.volunteers || []);
        if (data.kpis) setKpis(data.kpis);
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        // Silent background polling error
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchVolunteers();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchVolunteers();
    }, 10_000);

    const handleFocus = () => fetchVolunteers();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchVolunteers();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchVolunteers]);

  // Instant <16ms client-side filtering
  const filteredVolunteers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return volunteers.filter((v) => {
      if (departmentFilter !== "ALL" && v.department !== departmentFilter) return false;
      if (statusFilter !== "ALL" && v.status !== statusFilter) return false;
      if (!q) return true;
      return (
        v.fullName.toLowerCase().includes(q) ||
        v.email.toLowerCase().includes(q) ||
        v.phone.toLowerCase().includes(q)
      );
    });
  }, [volunteers, searchQuery, departmentFilter, statusFilter]);

  const handleCreateVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/pastor/volunteers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: formFullName,
          email: formEmail,
          phone: formPhone,
          department: formDepartment,
          status: formStatus,
          availability: formAvailability,
          skillsNotes: formSkillsNotes,
          isTestRecord: formIsTest,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Failed to add volunteer.");
        return;
      }

      setShowAddModal(false);
      setFormFullName("");
      setFormEmail("");
      setFormPhone("");
      setFormSkillsNotes("");
      setFormIsTest(false);
      showToast("Volunteer added successfully.");
      await fetchVolunteers();
    } catch {
      setFormError("Network error while adding volunteer.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (v: VolunteerApplication, nextStatus: VolunteerStatus) => {
    try {
      const res = await fetch(`/api/pastor/volunteers/${v.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus, updatedAt: v.updatedAt }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        showToast(data?.error || "Failed to update status", "error");
        return;
      }
      showToast(`Updated ${v.fullName} to ${STATUS_LABELS[nextStatus]}.`);
      await fetchVolunteers();
    } catch {
      showToast("Network error updating status", "error");
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    setPurging(true);

    try {
      if (confirmAction.type === "PURGE_TEST") {
        const res = await fetch("/api/pastor/volunteers/test-records", {
          method: "DELETE",
        });
        const data = await res.json();
        if (res.ok && data?.success) {
          showToast(`Cleared ${data.deletedCount ?? 0} test record(s).`);
          await fetchVolunteers();
        } else {
          showToast(data?.error || "Failed to clear test records.", "error");
        }
      } else if (confirmAction.type === "DELETE_ONE" && confirmAction.target) {
        const res = await fetch(`/api/pastor/volunteers/${confirmAction.target.id}`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ updatedAt: confirmAction.target.updatedAt }),
        });
        const data = await res.json();
        if (res.ok && data?.success) {
          showToast(`Removed ${confirmAction.target.fullName}.`);
          if (selectedVolunteer?.id === confirmAction.target.id) {
            setSelectedVolunteer(null);
          }
          await fetchVolunteers();
        } else {
          showToast(data?.error || "Failed to delete volunteer.", "error");
        }
      }
    } catch {
      showToast("Network error.", "error");
    } finally {
      setPurging(false);
      setConfirmAction(null);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-4 md:p-6 space-y-5">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg text-xs font-semibold text-white ${
            toast.type === "error" ? "bg-red-600" : "bg-indigo-600"
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Header Card */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm p-5 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg md:text-xl font-bold text-slate-900 dark:text-white">
              Ministry Volunteer Roster &amp; Applications
            </h1>
            <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[11px] font-bold uppercase tracking-wider">
              {kpis.activeServing} ACTIVE
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Manage volunteer signups for Ushering, Choir, Sound &amp; AV, Sunday School, and Community Outreach
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => fetchVolunteers(true)}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.03] hover:bg-slate-50 dark:hover:bg-white/[0.06] text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add Volunteer</span>
          </button>
        </div>
      </div>

      {/* 3-Card KPI Summary Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm flex items-start justify-between">
          <div>
            <p className="text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400">
              Total Applications
            </p>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
              {kpis.totalApplications}
            </p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <Users className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm flex items-start justify-between">
          <div>
            <p className="text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400">
              Active Serving
            </p>
            <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-2">
              {kpis.activeServing}
            </p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <UserCheck className="w-4 h-4" />
          </div>
        </div>

        <div className="col-span-2 lg:col-span-1 bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm flex items-start justify-between">
          <div>
            <p className="text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400">
              Pending Review
            </p>
            <p className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-2">
              {kpis.pendingReview}
            </p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <Sparkles className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar (375px mobile-safe with min-h-[44px]) */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-4 shadow-sm flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search volunteer name, email, phone..."
            className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
        </div>

        <select
          value={departmentFilter}
          onChange={(e) => setDepartmentFilter(e.target.value)}
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-700 dark:text-slate-200"
        >
          <option value="ALL">All Ministry Departments</option>
          {(Object.keys(DEPARTMENT_LABELS) as Department[]).map((dept) => (
            <option key={dept} value={dept}>
              {DEPARTMENT_LABELS[dept]}
            </option>
          ))}
        </select>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="flex-1 sm:flex-initial min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Statuses</option>
            {(Object.keys(STATUS_LABELS) as VolunteerStatus[]).map((st) => (
              <option key={st} value={st}>
                {STATUS_LABELS[st]}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setConfirmAction({ type: "PURGE_TEST" })}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-300 text-xs font-semibold hover:bg-red-100 dark:hover:bg-red-950/50 whitespace-nowrap"
          >
            Clear Test Records
          </button>
        </div>
      </div>

      {/* Volunteer List or Empty State */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-36 rounded-2xl bg-slate-100 dark:bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      ) : filteredVolunteers.length === 0 ? (
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-12 text-center shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto mb-4">
            <UserCheck className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            No volunteer applications found
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            New signups for choir, ushering, and technical departments will appear here in real time.
          </p>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="mt-5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Add Volunteer</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredVolunteers.map((v) => (
            <div
              key={v.id}
              onClick={() => setSelectedVolunteer(v)}
              className="cursor-pointer bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] hover:border-indigo-300 dark:hover:border-indigo-500/40 p-5 shadow-sm transition-all space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {v.fullName}
                    </h3>
                    {v.isTestRecord && (
                      <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 text-[10px] font-bold uppercase">
                        TEST
                      </span>
                    )}
                  </div>
                  <span className="inline-block mt-1 px-2.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase">
                    {DEPARTMENT_LABELS[v.department]}
                  </span>
                </div>

                <span
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                    v.status === "ACTIVE"
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                      : v.status === "PENDING"
                      ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                      : "bg-slate-100 text-slate-600 dark:bg-white/[0.06] dark:text-slate-300"
                  }`}
                >
                  {STATUS_LABELS[v.status]}
                </span>
              </div>

              <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
                <p className="truncate">{v.email}</p>
                <p>{v.phone} • {v.availability}</p>
              </div>

              <div
                className="pt-3 border-t border-slate-100 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-1.5">
                  <a
                    href={`tel:${v.phone}`}
                    className="p-2 rounded-lg bg-slate-50 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 hover:text-indigo-600"
                    title="Call"
                  >
                    <Phone className="w-3.5 h-3.5" />
                  </a>
                  <a
                    href={`https://wa.me/${v.phone.replace(/\D/g, "")}`}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2 rounded-lg bg-slate-50 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 hover:text-emerald-600"
                    title="WhatsApp"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                  </a>
                  <a
                    href={`mailto:${v.email}`}
                    className="p-2 rounded-lg bg-slate-50 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 hover:text-indigo-600"
                    title="Email"
                  >
                    <Mail className="w-3.5 h-3.5" />
                  </a>
                </div>

                <div className="flex items-center gap-1.5">
                  {v.status !== "ACTIVE" ? (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(v, "ACTIVE")}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(v, "INACTIVE")}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 text-[11px] font-semibold flex items-center gap-1"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Set Inactive</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmAction({ type: "DELETE_ONE", target: v })}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Volunteer Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreateVolunteer}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Add Ministry Volunteer
              </h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={formFullName}
                onChange={(e) => setFormFullName(e.target.value)}
                placeholder="Full Name"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
              <input
                type="tel"
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
            </div>

            <input
              type="email"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              placeholder="Email Address"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={formDepartment}
                onChange={(e) => setFormDepartment(e.target.value as Department)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {(Object.keys(DEPARTMENT_LABELS) as Department[]).map((d) => (
                  <option key={d} value={d}>
                    {DEPARTMENT_LABELS[d]}
                  </option>
                ))}
              </select>

              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as VolunteerStatus)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                <option value="PENDING">Pending Review</option>
                <option value="ACTIVE">Active Serving</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </div>

            <input
              type="text"
              value={formAvailability}
              onChange={(e) => setFormAvailability(e.target.value)}
              placeholder="Sunday Service Availability"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            />

            <textarea
              value={formSkillsNotes}
              onChange={(e) => setFormSkillsNotes(e.target.value)}
              placeholder="Skills or ministry notes..."
              rows={2}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            />

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={formIsTest}
                onChange={(e) => setFormIsTest(e.target.checked)}
                className="rounded"
              />
              <span>Mark as Test Record</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Volunteer</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Glassmorphic Confirmation Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {confirmAction.type === "PURGE_TEST"
                ? "Clear Test Records?"
                : "Remove Volunteer?"}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
              {confirmAction.type === "PURGE_TEST"
                ? "This will permanently delete all volunteer records flagged as test entries (isTestRecord = true). Real volunteer applications will not be affected."
                : `Are you sure you want to remove ${confirmAction.target?.fullName}?`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={purging}
                onClick={handleConfirmAction}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white flex items-center gap-1.5"
              >
                {purging && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Confirm</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slide-over Volunteer Profile & Shift Drawer */}
      {selectedVolunteer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-[#0E0F24] h-full shadow-2xl border-l border-slate-200 dark:border-white/[0.08] p-6 overflow-y-auto space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {selectedVolunteer.fullName}
                </h3>
                <p className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold mt-0.5">
                  {DEPARTMENT_LABELS[selectedVolunteer.department]} •{" "}
                  {STATUS_LABELS[selectedVolunteer.status]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVolunteer(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] space-y-2 text-xs">
              <p>
                <span className="text-slate-400">Email:</span>{" "}
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {selectedVolunteer.email}
                </span>
              </p>
              <p>
                <span className="text-slate-400">Phone:</span>{" "}
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {selectedVolunteer.phone}
                </span>
              </p>
              <p>
                <span className="text-slate-400">Availability:</span>{" "}
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {selectedVolunteer.availability}
                </span>
              </p>
              {selectedVolunteer.skillsNotes && (
                <p>
                  <span className="text-slate-400">Notes:</span>{" "}
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {selectedVolunteer.skillsNotes}
                  </span>
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                <Calendar className="w-4 h-4" />
                <span>Assigned Shifts ({selectedVolunteer.shifts?.length || 0})</span>
              </div>
              {(!selectedVolunteer.shifts || selectedVolunteer.shifts.length === 0) ? (
                <p className="text-xs text-slate-400">No upcoming shifts assigned.</p>
              ) : (
                <div className="space-y-2">
                  {selectedVolunteer.shifts.map((s) => (
                    <div key={s.id} className="p-3 rounded-xl border border-slate-200/70 dark:border-white/[0.06] text-xs">
                      <p className="font-bold text-slate-800 dark:text-slate-200">{s.roleLabel}</p>
                      <p className="text-slate-400 mt-0.5">
                        {new Date(s.serviceDate).toLocaleDateString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
