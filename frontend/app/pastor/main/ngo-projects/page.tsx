"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Heart,
  Image as ImageIcon,
  Users,
  Search,
  Plus,
  MapPin,
  Pencil,
  Trash2,
  X,
  Loader2,
  AlertCircle,
  CheckCircle2,
  XCircle,
} from "lucide-react";

type NgoTab = "PROJECTS" | "MEDIA" | "VOLUNTEERS";
type ProjectStatus = "ACTIVE" | "PLANNED" | "COMPLETED" | "PAUSED";
type VolunteerReqStatus = "PENDING" | "APPROVED" | "DEPLOYED" | "REJECTED";

interface NgoProject {
  id: string;
  title: string;
  slug: string;
  category: string;
  location: string;
  description: string;
  status: ProjectStatus;
  goalAmount: number;
  raisedAmount: number;
  beneficiariesCount: number;
  coverImageUrl?: string | null;
  updatedAt: string;
}

interface NgoFieldMedia {
  id: string;
  projectId: string;
  mediaType: "IMAGE" | "VIDEO";
  publicUrl: string;
  caption?: string | null;
  locationTag?: string | null;
  capturedAt: string;
  project?: { id: string; title: string };
}

interface NgoVolunteerRequest {
  id: string;
  projectId?: string | null;
  fullName: string;
  phone: string;
  email: string;
  skills?: string | null;
  availability: string;
  status: VolunteerReqStatus;
  updatedAt: string;
  project?: { id: string; title: string } | null;
}

interface NgoKpis {
  totalCampaigns: number;
  activeCampaigns: number;
  totalMedia: number;
  totalVolunteers: number;
}

const CATEGORIES = [
  "Food Relief",
  "Medical Camp",
  "Education Aid",
  "Orphanage & Elder Care",
  "Disaster Relief",
];

export default function PastorNgoProjectsPage() {
  const [activeTab, setActiveTab] = useState<NgoTab>("PROJECTS");
  const [projects, setProjects] = useState<NgoProject[]>([]);
  const [mediaLogs, setMediaLogs] = useState<NgoFieldMedia[]>([]);
  const [volunteerRequests, setVolunteerRequests] = useState<NgoVolunteerRequest[]>([]);
  const [kpis, setKpis] = useState<NgoKpis>({
    totalCampaigns: 0,
    activeCampaigns: 0,
    totalMedia: 0,
    totalVolunteers: 0,
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");

  // Modals
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [editingProject, setEditingProject] = useState<NgoProject | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NgoProject | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Project Form
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Food Relief");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [goalAmount, setGoalAmount] = useState<number>(50000);
  const [raisedAmount, setRaisedAmount] = useState<number>(0);
  const [beneficiariesCount, setBeneficiariesCount] = useState<number>(100);
  const [status, setStatus] = useState<ProjectStatus>("ACTIVE");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const fetchData = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/ngo/projects", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        setProjects(data.projects || []);
        setMediaLogs(data.mediaLogs || []);
        setVolunteerRequests(data.volunteerRequests || []);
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
    fetchData();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchData();
    }, 10_000);

    const handleFocus = () => fetchData();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchData();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchData]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.location.toLowerCase().includes(q)
    );
  }, [projects, searchQuery]);

  const filteredMedia = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return mediaLogs;
    return mediaLogs.filter(
      (m) =>
        (m.caption || "").toLowerCase().includes(q) ||
        (m.locationTag || "").toLowerCase().includes(q) ||
        (m.project?.title || "").toLowerCase().includes(q)
    );
  }, [mediaLogs, searchQuery]);

  const filteredVolunteers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return volunteerRequests;
    return volunteerRequests.filter(
      (v) =>
        v.fullName.toLowerCase().includes(q) ||
        v.email.toLowerCase().includes(q) ||
        (v.skills || "").toLowerCase().includes(q)
    );
  }, [volunteerRequests, searchQuery]);

  const openCreateModal = () => {
    setEditingProject(null);
    setTitle("");
    setCategory("Food Relief");
    setLocation("");
    setDescription("");
    setGoalAmount(50000);
    setRaisedAmount(0);
    setBeneficiariesCount(100);
    setStatus("ACTIVE");
    setFormError(null);
    setShowProjectModal(true);
  };

  const openEditModal = (p: NgoProject) => {
    setEditingProject(p);
    setTitle(p.title);
    setCategory(p.category);
    setLocation(p.location);
    setDescription(p.description);
    setGoalAmount(p.goalAmount);
    setRaisedAmount(p.raisedAmount);
    setBeneficiariesCount(p.beneficiariesCount);
    setStatus(p.status);
    setFormError(null);
    setShowProjectModal(true);
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const url = editingProject
        ? `/api/pastor/ngo/projects/${editingProject.id}`
        : "/api/pastor/ngo/projects";
      const method = editingProject ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          category,
          location,
          description,
          goalAmount: Number(goalAmount) || 0,
          raisedAmount: Number(raisedAmount) || 0,
          beneficiariesCount: Number(beneficiariesCount) || 0,
          status,
          ...(editingProject ? { updatedAt: editingProject.updatedAt } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Failed to save project.");
        return;
      }

      setShowProjectModal(false);
      await fetchData();
    } catch {
      setFormError("Network error while saving project.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/pastor/ngo/projects/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: deleteTarget.updatedAt }),
      });
      if (res.ok) {
        await fetchData();
      }
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handleVolunteerStatus = async (reqItem: NgoVolunteerRequest, nextStatus: VolunteerReqStatus) => {
    const res = await fetch(`/api/pastor/ngo/volunteers/${reqItem.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus, updatedAt: reqItem.updatedAt }),
    });
    if (res.ok) {
      await fetchData();
    }
  };

  const searchPlaceholder =
    activeTab === "PROJECTS"
      ? "Filter projects..."
      : activeTab === "MEDIA"
      ? "Filter media logs..."
      : "Filter volunteer requests...";

  return (
    <div className="w-full max-w-7xl mx-auto p-4 md:p-6 space-y-5">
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
                Up to date
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Segmented Tab Bar + Search & Add Project Toolbar */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Scrollable on 375px mobile so no tab clips awkwardly */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 lg:pb-0">
          <button
            type="button"
            onClick={() => setActiveTab("PROJECTS")}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              activeTab === "PROJECTS"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            }`}
          >
            <Heart className="w-3.5 h-3.5" />
            <span>Projects Roster</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("MEDIA")}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              activeTab === "MEDIA"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Media Library Logs</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("VOLUNTEERS")}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              activeTab === "VOLUNTEERS"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Volunteer Requests</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative sm:w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Project</span>
          </button>
        </div>
      </div>

      {/* Tab Content */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2].map((n) => (
            <div key={n} className="h-44 rounded-2xl bg-slate-100 dark:bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      ) : activeTab === "PROJECTS" ? (
        filteredProjects.length === 0 ? (
          <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-12 text-center shadow-sm">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto mb-4">
              <Heart className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              No NGO Projects Found
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
              Create your first community outreach project to track field initiatives, goals, and raised funding.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Create First Project</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredProjects.map((p) => {
              const pct = p.goalAmount > 0 ? Math.min(100, Math.round((p.raisedAmount / p.goalAmount) * 100)) : 0;
              return (
                <div
                  key={p.id}
                  className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm space-y-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase">
                        {p.category} • {p.status}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-2">
                        {p.title}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>{p.location}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(p)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                    {p.description}
                  </p>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        ₹{p.raisedAmount.toLocaleString()} raised
                      </span>
                      <span className="text-slate-400">
                        Goal: ₹{p.goalAmount.toLocaleString()} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
                      <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06] flex justify-between text-xs text-slate-500">
                    <span>Target Beneficiaries</span>
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      {p.beneficiariesCount} People
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : activeTab === "MEDIA" ? (
        filteredMedia.length === 0 ? (
          <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-12 text-center text-xs text-slate-500">
            No field media logs uploaded yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            {filteredMedia.map((m) => (
              <div
                key={m.id}
                className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] overflow-hidden shadow-sm"
              >
                {m.mediaType === "IMAGE" ? (
                  <img
                    src={m.publicUrl}
                    alt={m.caption || "Field media"}
                    loading="lazy"
                    className="w-full h-44 object-cover"
                  />
                ) : (
                  <video src={m.publicUrl} controls className="w-full h-44 object-cover" />
                )}
                <div className="p-3 text-xs">
                  <p className="font-bold text-slate-900 dark:text-white truncate">
                    {m.project?.title || "Outreach Media"}
                  </p>
                  {m.caption && <p className="text-slate-500 mt-0.5 truncate">{m.caption}</p>}
                </div>
              </div>
            ))}
          </div>
        )
      ) : filteredVolunteers.length === 0 ? (
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-12 text-center text-xs text-slate-500">
          No NGO volunteer requests found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredVolunteers.map((v) => (
            <div
              key={v.id}
              className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm space-y-3"
            >
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{v.fullName}</h3>
                  <p className="text-xs text-slate-500">{v.email} • {v.phone}</p>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase">
                  {v.status}
                </span>
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => handleVolunteerStatus(v, "APPROVED")}
                  className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleVolunteerStatus(v, "REJECTED")}
                  className="px-3 py-1.5 rounded-lg bg-red-50 text-red-700 text-xs font-bold flex items-center gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Decline</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Project Modal */}
      {showProjectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveProject}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingProject ? "Edit NGO Project" : "Create NGO Project"}
              </h3>
              <button type="button" onClick={() => setShowProjectModal(false)} className="text-slate-400">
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
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Project Title"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Location (e.g. Hyderabad)"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
            </div>

            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Project description and outreach goals..."
              rows={3}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              required
            />

            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                min={0}
                value={goalAmount}
                onChange={(e) => setGoalAmount(parseInt(e.target.value, 10) || 0)}
                placeholder="Goal (₹)"
                className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
              <input
                type="number"
                min={0}
                value={raisedAmount}
                onChange={(e) => setRaisedAmount(parseInt(e.target.value, 10) || 0)}
                placeholder="Raised (₹)"
                className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
              <input
                type="number"
                min={0}
                value={beneficiariesCount}
                onChange={(e) => setBeneficiariesCount(parseInt(e.target.value, 10) || 0)}
                placeholder="Beneficiaries"
                className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowProjectModal(false)}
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
                <span>{editingProject ? "Save Changes" : "Create Project"}</span>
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
              Delete NGO Project?
            </h3>
            <p className="text-xs text-slate-500 mt-2">
              Are you sure you want to delete <span className="font-semibold">{deleteTarget.title}</span>?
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
