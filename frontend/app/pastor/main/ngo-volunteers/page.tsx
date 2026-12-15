"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Heart,
  Image as ImageIcon,
  Users,
  Search,
  Plus,
  Phone,
  Mail,
  MessageCircle,
  CheckCircle2,
  Rocket,
  Trash2,
  X,
  Loader2,
  AlertCircle,
} from "lucide-react";

type VolunteerStatus = "PENDING" | "APPROVED" | "DEPLOYED" | "REJECTED";

interface NgoVolunteerRequest {
  id: string;
  projectId?: string | null;
  fullName: string;
  phone: string;
  email: string;
  skills?: string | null;
  availability: string;
  status: VolunteerStatus;
  createdAt: string;
  updatedAt: string;
}

interface NgoProjectOption {
  id: string;
  title: string;
}

interface NgoKpis {
  totalCampaigns: number;
  activeCampaigns: number;
  totalMedia: number;
  totalVolunteers: number;
  pendingVolunteers: number;
}

export default function PastorNgoVolunteersPage() {
  const [requests, setRequests] = useState<NgoVolunteerRequest[]>([]);
  const [projects, setProjects] = useState<NgoProjectOption[]>([]);
  const [kpis, setKpis] = useState<NgoKpis>({
    totalCampaigns: 0,
    activeCampaigns: 0,
    totalMedia: 0,
    totalVolunteers: 0,
    pendingVolunteers: 0,
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<NgoVolunteerRequest | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [projectId, setProjectId] = useState<string>("");
  const [skills, setSkills] = useState("Logistics & Food Distribution");
  const [status, setStatus] = useState<VolunteerStatus>("PENDING");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const fetchVolunteers = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/ngo/volunteers", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        setRequests(data.volunteerRequests || []);
        setProjects(data.projects || []);
        if (data.kpis) setKpis(data.kpis);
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

  const projectMap = useMemo(() => {
    const map = new Map<string, string>();
    projects.forEach((p) => map.set(p.id, p.title));
    return map;
  }, [projects]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (!q) return true;
      const projTitle = r.projectId ? projectMap.get(r.projectId) || "" : "General Outreach";
      return (
        r.fullName.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        projTitle.toLowerCase().includes(q) ||
        (r.skills || "").toLowerCase().includes(q)
      );
    });
  }, [requests, searchQuery, statusFilter, projectMap]);

  const handleAddVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/pastor/ngo/volunteers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          phone,
          email,
          projectId: projectId || null,
          skills,
          status,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Failed to register volunteer.");
        return;
      }

      setShowAddModal(false);
      setFullName("");
      setPhone("");
      setEmail("");
      await fetchVolunteers();
    } catch {
      setFormError("Network error while registering volunteer.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusUpdate = async (r: NgoVolunteerRequest, nextStatus: VolunteerStatus) => {
    const res = await fetch(`/api/pastor/ngo/volunteers/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus, updatedAt: r.updatedAt }),
    });
    if (res.ok) {
      await fetchVolunteers();
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/pastor/ngo/volunteers/${deleteTarget.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        await fetchVolunteers();
      }
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-4 md:p-6 pb-24 md:pb-8 space-y-5 overflow-x-hidden">
      {/* 3-Card KPI Summary Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm flex items-start justify-between">
          <div>
            <p className="text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400">
              Outreach Campaigns
            </p>
            <div className="flex items-center gap-2.5 mt-2">
              <span className="text-2xl font-extrabold text-slate-900 dark:text-white">
                {kpis.totalCampaigns}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-300 text-[11px] font-bold">
                {kpis.activeCampaigns} Active
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <Heart className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm flex items-start justify-between">
          <div>
            <p className="text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400">
              Media &amp; Video Logs
            </p>
            <div className="flex items-center gap-2.5 mt-2">
              <span className="text-2xl font-extrabold text-slate-900 dark:text-white">
                {kpis.totalMedia}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 text-[11px] font-bold">
                Gallery Archives
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 flex items-center justify-center">
            <ImageIcon className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm flex items-start justify-between">
          <div>
            <p className="text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400">
              Volunteers Roster
            </p>
            <div className="flex items-center gap-2.5 mt-2">
              <span className="text-2xl font-extrabold text-slate-900 dark:text-white">
                {kpis.totalVolunteers}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 text-[11px] font-bold">
                {kpis.pendingVolunteers > 0 ? `${kpis.pendingVolunteers} Pending` : "Up to date"}
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Segmented Tab Bar + Search & Add Volunteer Toolbar */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="w-full max-w-full overflow-x-auto no-scrollbar">
          <div className="inline-flex items-center gap-1.5 min-w-max">
            <Link
              href="/pastor/main/ngo-projects"
              className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            >
              <Heart className="w-3.5 h-3.5" />
              <span>Projects Roster</span>
            </Link>

            <Link
              href="/pastor/main/ngo-media"
              className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Media Library Logs</span>
            </Link>

            <span className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 bg-indigo-600 text-white shadow-sm">
              <Users className="w-3.5 h-3.5" />
              <span>Volunteer Requests</span>
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <div className="relative sm:w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter volunteers..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Volunteer</span>
          </button>
        </div>
      </div>

      {/* Volunteer Requests Table / Mobile Cards / Visible Empty State */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading volunteer requests...</div>
        ) : filteredRequests.length === 0 ? (
          <div className="min-h-[220px] flex flex-col items-center justify-center p-6 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
              No volunteer applications registered yet.
            </p>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="mt-4 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Add Volunteer</span>
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-white/[0.06] text-[10px] font-bold tracking-wider uppercase text-slate-400">
                    <th className="py-3.5 px-5">Volunteer Name</th>
                    <th className="py-3.5 px-4">Contact Info</th>
                    <th className="py-3.5 px-4">Assigned Initiative</th>
                    <th className="py-3.5 px-4">Skills / Notes</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">Applied Date</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                  {filteredRequests.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-white">
                        {r.fullName}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <a href={`tel:${r.phone}`} className="text-slate-500 hover:text-indigo-600" title={r.phone}>
                            <Phone className="w-3.5 h-3.5" />
                          </a>
                          <a
                            href={`https://wa.me/${r.phone.replace(/\D/g, "")}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-slate-500 hover:text-emerald-600"
                            title="WhatsApp"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>
                          <a href={`mailto:${r.email}`} className="text-slate-500 hover:text-indigo-600" title={r.email}>
                            <Mail className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold">
                          {r.projectId ? projectMap.get(r.projectId) || "Outreach Project" : "General Outreach"}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 max-w-[180px] truncate">
                        {r.skills || "—"}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            r.status === "DEPLOYED"
                              ? "bg-emerald-50 text-emerald-700"
                              : r.status === "APPROVED"
                              ? "bg-indigo-50 text-indigo-700"
                              : r.status === "REJECTED"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-400">
                        {new Date(r.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {r.status === "PENDING" && (
                            <button
                              type="button"
                              onClick={() => handleStatusUpdate(r, "APPROVED")}
                              className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50"
                              title="Approve"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                          )}
                          {r.status === "APPROVED" && (
                            <button
                              type="button"
                              onClick={() => handleStatusUpdate(r, "DEPLOYED")}
                              className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50"
                              title="Deploy"
                            >
                              <Rocket className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                            title="Delete"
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

            {/* Mobile Stacked Cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
              {filteredRequests.map((r) => (
                <div key={r.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-slate-900 dark:text-white">{r.fullName}</p>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 text-[10px] font-bold">
                      {r.status}
                    </span>
                  </div>
                  <p className="text-slate-500">
                    {r.phone} • {r.email}
                  </p>
                  <p className="text-slate-400">{r.skills || "General Outreach"}</p>
                  <div className="flex items-center justify-between pt-2">
                    <div className="flex gap-2">
                      {r.status === "PENDING" && (
                        <button
                          type="button"
                          onClick={() => handleStatusUpdate(r, "APPROVED")}
                          className="text-emerald-600 font-bold"
                        >
                          Approve
                        </button>
                      )}
                      {r.status === "APPROVED" && (
                        <button
                          type="button"
                          onClick={() => handleStatusUpdate(r, "DEPLOYED")}
                          className="text-indigo-600 font-bold"
                        >
                          Deploy
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(r)}
                      className="text-red-500 font-semibold"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Register NGO Volunteer Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleAddVolunteer}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Register NGO Volunteer
              </h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-slate-400">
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
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Volunteer Name"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
            </div>

            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            >
              <option value="">General Outreach</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={skills}
              onChange={(e) => setSkills(e.target.value)}
              placeholder="Skills / Notes (e.g. Medical / First Aid)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Register Volunteer</span>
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
              Remove Volunteer Request?
            </h3>
            <p className="text-xs text-slate-500 mt-2">
              Are you sure you want to remove <span className="font-semibold">{deleteTarget.fullName}</span>?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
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
