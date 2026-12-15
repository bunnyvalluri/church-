"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Plus,
  Search,
  Users,
  Droplets,
  Home,
  MapPin,
  Pencil,
  Trash2,
  X,
  Loader2,
  AlertCircle,
} from "lucide-react";

type MemberGender = "MALE" | "FEMALE";
type MemberAgeGroup =
  | "CHILDREN_0_12"
  | "YOUTH_13_24"
  | "YOUNG_ADULTS_25_39"
  | "MIDDLE_AGED_40_59"
  | "SENIORS_60_PLUS";
type BaptismStatus = "BAPTIZED" | "PREPARING" | "NOT_BAPTIZED";
type MembershipStatus = "ACTIVE" | "NEW_CONVERT" | "VISITOR" | "INACTIVE";
type BranchType = "MAIN_BRANCH" | "SUBHASH_NAGAR" | "MEDCHAL";

interface FamilyHousehold {
  id: string;
  familyCode: string;
  headOfFamilyName: string;
  locality: string;
  memberCount: number;
}

interface ChurchMember {
  id: string;
  fullName: string;
  gender: MemberGender;
  ageGroup: MemberAgeGroup;
  phone: string;
  email?: string | null;
  locality: string;
  branch: BranchType;
  family?: { id: string; familyCode: string; headOfFamilyName: string } | null;
  baptismStatus: BaptismStatus;
  baptismDate?: string | null;
  baptizedBy?: string | null;
  membershipStatus: MembershipStatus;
  updatedAt: string;
}

const AGE_GROUP_LABELS: Record<MemberAgeGroup, string> = {
  CHILDREN_0_12: "Children (0–12)",
  YOUTH_13_24: "Youth (13–24)",
  YOUNG_ADULTS_25_39: "Young Adults (25–39)",
  MIDDLE_AGED_40_59: "Middle-Aged (40–59)",
  SENIORS_60_PLUS: "Seniors (60+)",
};

const BRANCH_LABELS: Record<BranchType, string> = {
  MAIN_BRANCH: "Main Branch",
  SUBHASH_NAGAR: "Subhash Nagar",
  MEDCHAL: "Medchal",
};

const BAPTISM_LABELS: Record<BaptismStatus, string> = {
  BAPTIZED: "Baptized",
  PREPARING: "Preparing",
  NOT_BAPTIZED: "Not Baptized",
};

export default function PastorMemberReportsPage() {
  const [members, setMembers] = useState<ChurchMember[]>([]);
  const [households, setHouseholds] = useState<FamilyHousehold[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [branchFilter, setBranchFilter] = useState<string>("ALL");
  const [baptismFilter, setBaptismFilter] = useState<string>("ALL");
  const [localityFilter, setLocalityFilter] = useState<string>("ALL");
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [showModal, setShowModal] = useState(false);
  const [editingMember, setEditingMember] = useState<ChurchMember | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChurchMember | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form
  const [fullName, setFullName] = useState("");
  const [gender, setGender] = useState<MemberGender>("MALE");
  const [ageGroup, setAgeGroup] = useState<MemberAgeGroup>("YOUNG_ADULTS_25_39");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [locality, setLocality] = useState("Kompally");
  const [branch, setBranch] = useState<BranchType>("MAIN_BRANCH");
  const [familyCode, setFamilyCode] = useState("");
  const [baptismStatus, setBaptismStatus] = useState<BaptismStatus>("BAPTIZED");
  const [baptismDate, setBaptismDate] = useState("");
  const [membershipStatus, setMembershipStatus] = useState<MembershipStatus>("ACTIVE");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchMembers = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/reports/members", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        setMembers(data.members || []);
        setHouseholds(data.households || []);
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
    fetchMembers();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchMembers();
    }, 10_000);

    const handleFocus = () => fetchMembers();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchMembers();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchMembers]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (branchFilter !== "ALL" && m.branch !== branchFilter) return false;
      if (baptismFilter !== "ALL" && m.baptismStatus !== baptismFilter) return false;
      if (localityFilter !== "ALL" && m.locality !== localityFilter) return false;
      if (!q) return true;
      return (
        m.fullName.toLowerCase().includes(q) ||
        m.phone.toLowerCase().includes(q) ||
        m.locality.toLowerCase().includes(q) ||
        (m.family?.familyCode || "").toLowerCase().includes(q)
      );
    });
  }, [members, branchFilter, baptismFilter, localityFilter, searchQuery]);

  const kpis = useMemo(() => {
    const total = filteredMembers.length;
    const baptized = filteredMembers.filter((m) => m.baptismStatus === "BAPTIZED").length;
    const preparing = filteredMembers.filter((m) => m.baptismStatus === "PREPARING").length;
    const baptizedPct = total > 0 ? Math.round((baptized / total) * 100) : 0;
    const famCount = households.length;
    const avgFamSize = famCount > 0 ? (members.length / famCount).toFixed(1) : "0.0";
    const localityCounts = new Map<string, number>();
    filteredMembers.forEach((m) => {
      localityCounts.set(m.locality, (localityCounts.get(m.locality) || 0) + 1);
    });
    const sortedLocalities = Array.from(localityCounts.entries()).sort((a, b) => b[1] - a[1]);

    return {
      total,
      baptized,
      preparing,
      baptizedPct,
      famCount,
      avgFamSize,
      localitiesCount: sortedLocalities.length,
      topLocality: sortedLocalities[0]?.[0] || "—",
      sortedLocalities,
    };
  }, [filteredMembers, households.length, members.length]);

  const ageDistribution = useMemo(() => {
    const total = Math.max(1, filteredMembers.length);
    return (Object.keys(AGE_GROUP_LABELS) as MemberAgeGroup[]).map((ag) => {
      const count = filteredMembers.filter((m) => m.ageGroup === ag).length;
      return {
        key: ag,
        label: AGE_GROUP_LABELS[ag],
        count,
        pct: Math.round((count / total) * 100),
      };
    });
  }, [filteredMembers]);

  const handleExportCsv = () => {
    const headers = [
      "Member Name",
      "Gender",
      "Age Group",
      "Phone",
      "Locality",
      "Branch",
      "Family Code",
      "Baptism Status",
      "Membership",
    ];
    const rows = filteredMembers.map((m) => [
      `"${m.fullName.replace(/"/g, '""')}"`,
      m.gender,
      AGE_GROUP_LABELS[m.ageGroup],
      m.phone,
      m.locality,
      BRANCH_LABELS[m.branch],
      m.family?.familyCode || "—",
      BAPTISM_LABELS[m.baptismStatus],
      m.membershipStatus,
    ]);

    const csv = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kcm-member-demographics-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filteredMembers.length} member record(s) to CSV.`);
  };

  const openCreateModal = () => {
    setEditingMember(null);
    setFullName("");
    setGender("MALE");
    setAgeGroup("YOUNG_ADULTS_25_39");
    setPhone("");
    setEmail("");
    setLocality("Kompally");
    setBranch("MAIN_BRANCH");
    setFamilyCode("");
    setBaptismStatus("BAPTIZED");
    setBaptismDate("");
    setMembershipStatus("ACTIVE");
    setFormError(null);
    setShowModal(true);
  };

  const openEditModal = (m: ChurchMember) => {
    setEditingMember(m);
    setFullName(m.fullName);
    setGender(m.gender);
    setAgeGroup(m.ageGroup);
    setPhone(m.phone);
    setEmail(m.email || "");
    setLocality(m.locality);
    setBranch(m.branch);
    setFamilyCode(m.family?.familyCode || "");
    setBaptismStatus(m.baptismStatus);
    setBaptismDate(m.baptismDate ? new Date(m.baptismDate).toISOString().slice(0, 10) : "");
    setMembershipStatus(m.membershipStatus);
    setFormError(null);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const url = editingMember
        ? `/api/pastor/reports/members/${editingMember.id}`
        : "/api/pastor/reports/members";
      const method = editingMember ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          gender,
          ageGroup,
          phone,
          email,
          locality,
          branch,
          familyCode,
          baptismStatus,
          baptismDate: baptismDate || null,
          membershipStatus,
          ...(editingMember ? { updatedAt: editingMember.updatedAt } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Failed to save member.");
        return;
      }

      setShowModal(false);
      showToast(editingMember ? "Member updated." : "Member registered.");
      await fetchMembers();
    } catch {
      setFormError("Network error while saving member.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/pastor/reports/members/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: deleteTarget.updatedAt }),
      });
      if (res.ok) {
        showToast("Member record deleted.");
        await fetchMembers();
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
                Congregation Demographic &amp; Membership Reports
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
                DEMOGRAPHICS &amp; LOGS
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Age group distributions, baptized member logs, family headcount, and area geographical maps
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
              <span>Add Member</span>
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
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            >
              <option value="ALL">All Branches</option>
              {(Object.keys(BRANCH_LABELS) as BranchType[]).map((b) => (
                <option key={b} value={b}>
                  {BRANCH_LABELS[b]}
                </option>
              ))}
            </select>

            <select
              value={baptismFilter}
              onChange={(e) => setBaptismFilter(e.target.value)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            >
              <option value="ALL">All Baptism Statuses</option>
              <option value="BAPTIZED">Baptized</option>
              <option value="PREPARING">Preparing</option>
              <option value="NOT_BAPTIZED">Not Baptized</option>
            </select>

            {localityFilter !== "ALL" && (
              <button
                type="button"
                onClick={() => setLocalityFilter("ALL")}
                className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-600 text-xs font-semibold"
              >
                Area: {localityFilter} ✕
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4-Card Demographic KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Total Registered Members
            </p>
            <Users className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            {kpis.total}
          </p>
          <p className="text-[11px] text-emerald-600 font-semibold mt-1">Active congregation</p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Baptized Believers
            </p>
            <Droplets className="w-4 h-4 text-sky-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            {kpis.baptized}
          </p>
          <p className="text-[11px] text-indigo-600 font-semibold mt-1">
            {kpis.baptizedPct}% Baptized • {kpis.preparing} Preparing
          </p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Family Households
            </p>
            <Home className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            {kpis.famCount}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">{kpis.avgFamSize} members/family</p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Hyderabad Localities
            </p>
            <MapPin className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            {kpis.localitiesCount}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Top: {kpis.topLocality}</p>
        </div>
      </div>

      {/* 2-Column Demographic Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Age Group &amp; Baptism Distribution
          </h2>
          <div className="space-y-2.5">
            {ageDistribution.map((ag) => (
              <div key={ag.key} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300">{ag.label}</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {ag.count} ({ag.pct}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
                  <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${ag.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Area Geographical Distribution
          </h2>
          {kpis.sortedLocalities.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No locality data yet.</p>
          ) : (
            <div className="space-y-2">
              {kpis.sortedLocalities.slice(0, 6).map(([loc, count]) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setLocalityFilter(loc === localityFilter ? "ALL" : loc)}
                  className="w-full text-left p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-white/[0.04] flex items-center justify-between text-xs"
                >
                  <span className="font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{loc}</span>
                  </span>
                  <span className="font-bold text-indigo-600">{count} Members</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Baptized Member & Family Logs Table / Mobile Cards / Empty State */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading member records...</div>
        ) : filteredMembers.length === 0 ? (
          <div className="min-h-[220px] flex flex-col items-center justify-center p-6 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No member demographic records found.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Register First Member</span>
            </button>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-white/[0.06] text-[10px] font-bold tracking-wider uppercase text-slate-400">
                    <th className="py-3.5 px-5">Member Name</th>
                    <th className="py-3.5 px-4">Age Group &amp; Gender</th>
                    <th className="py-3.5 px-4">Family / Household</th>
                    <th className="py-3.5 px-4">Locality &amp; Branch</th>
                    <th className="py-3.5 px-4">Baptism Status</th>
                    <th className="py-3.5 px-4">Membership</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                  {filteredMembers.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-white">
                        {m.fullName}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">
                        {AGE_GROUP_LABELS[m.ageGroup]} • {m.gender}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">
                        {m.family?.familyCode || "—"}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">
                        {m.locality} ({BRANCH_LABELS[m.branch]})
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 text-[10px] font-bold">
                          {BAPTISM_LABELS[m.baptismStatus]}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">{m.membershipStatus}</td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button type="button" onClick={() => openEditModal(m)} className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600">
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button type="button" onClick={() => setDeleteTarget(m)} className="p-1.5 rounded-lg text-slate-400 hover:text-red-600">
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
              {filteredMembers.map((m) => (
                <div key={m.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between">
                    <p className="font-bold text-slate-900 dark:text-white">{m.fullName}</p>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 text-[10px] font-bold">
                      {BAPTISM_LABELS[m.baptismStatus]}
                    </span>
                  </div>
                  <p className="text-slate-500">
                    {AGE_GROUP_LABELS[m.ageGroup]} • {m.locality}
                  </p>
                  <div className="flex justify-end gap-3 pt-1">
                    <button type="button" onClick={() => openEditModal(m)} className="text-indigo-600 font-semibold">
                      Edit
                    </button>
                    <button type="button" onClick={() => setDeleteTarget(m)} className="text-red-500 font-semibold">
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Member Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingMember ? "Edit Member Record" : "Register Church Member"}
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full Name"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Phone (+91...)"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as MemberGender)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
              </select>

              <select
                value={ageGroup}
                onChange={(e) => setAgeGroup(e.target.value as MemberAgeGroup)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {(Object.keys(AGE_GROUP_LABELS) as MemberAgeGroup[]).map((ag) => (
                  <option key={ag} value={ag}>
                    {AGE_GROUP_LABELS[ag]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                placeholder="Locality (e.g. Kompally)"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value as BranchType)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {(Object.keys(BRANCH_LABELS) as BranchType[]).map((b) => (
                  <option key={b} value={b}>
                    {BRANCH_LABELS[b]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={baptismStatus}
                onChange={(e) => setBaptismStatus(e.target.value as BaptismStatus)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                <option value="BAPTIZED">Baptized</option>
                <option value="PREPARING">Preparing</option>
                <option value="NOT_BAPTIZED">Not Baptized</option>
              </select>

              <input
                type="text"
                value={familyCode}
                onChange={(e) => setFamilyCode(e.target.value)}
                placeholder="Family Code (e.g. KCM-FAM-101)"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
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
                <span>{editingMember ? "Save Changes" : "Register Member"}</span>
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
              Delete Member Record?
            </h3>
            <p className="text-xs text-slate-500 mt-2">
              Are you sure you want to delete <span className="font-semibold">{deleteTarget.fullName}</span>?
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
