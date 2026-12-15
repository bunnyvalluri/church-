"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Heart,
  Image as ImageIcon,
  Users,
  Search,
  Plus,
  ExternalLink,
  Copy,
  Trash2,
  Eye,
  X,
  Loader2,
  AlertCircle,
} from "lucide-react";

interface MediaLog {
  id: string;
  projectId: string;
  mediaType: "IMAGE" | "VIDEO";
  r2Key: string;
  publicUrl: string;
  caption?: string | null;
  locationTag?: string | null;
  capturedAt: string;
}

interface NgoKpis {
  totalCampaigns: number;
  activeCampaigns: number;
  totalMedia: number;
  totalVolunteers: number;
}

export default function PastorNgoMediaPage() {
  const [mediaLogs, setMediaLogs] = useState<MediaLog[]>([]);
  const [kpis, setKpis] = useState<NgoKpis>({
    totalCampaigns: 0,
    activeCampaigns: 0,
    totalMedia: 0,
    totalVolunteers: 0,
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [previewItem, setPreviewItem] = useState<MediaLog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaLog | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Add Media Form
  const [caption, setCaption] = useState("");
  const [mediaType, setMediaType] = useState<"IMAGE" | "VIDEO">("IMAGE");
  const [locationTag, setLocationTag] = useState("General");
  const [publicUrl, setPublicUrl] = useState("");
  const [projectId, setProjectId] = useState("default-project");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }, []);

  const fetchMedia = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/ngo/media", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        setMediaLogs(data.mediaLogs || []);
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
    fetchMedia();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchMedia();
    }, 10_000);

    const handleFocus = () => fetchMedia();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchMedia();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchMedia]);

  const filteredMedia = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return mediaLogs;
    return mediaLogs.filter(
      (m) =>
        (m.caption || "").toLowerCase().includes(q) ||
        m.mediaType.toLowerCase().includes(q) ||
        (m.locationTag || "").toLowerCase().includes(q) ||
        m.publicUrl.toLowerCase().includes(q)
    );
  }, [mediaLogs, searchQuery]);

  const handleAddMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/pastor/ngo/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          mediaType,
          r2Key: `external/${Date.now()}`,
          publicUrl,
          caption,
          locationTag,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Failed to add media log.");
        return;
      }

      setShowAddModal(false);
      setCaption("");
      setPublicUrl("");
      showToast("Media log added.");
      await fetchMedia();
    } catch {
      setFormError("Network error while adding media.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/pastor/ngo/media/${deleteTarget.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        showToast("Media log deleted.");
        await fetchMedia();
      }
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handleCopyUrl = (url: string) => {
    navigator.clipboard?.writeText(url);
    showToast("Resource URL copied.");
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-4 md:p-6 pb-24 md:pb-8 space-y-5 overflow-x-hidden">
      {toast && (
        <div className="fixed bottom-20 md:bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold shadow-lg">
          {toast}
        </div>
      )}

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

      {/* Segmented Tab Bar + Search & Add Media Toolbar */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Constrained scrollable container so 375px mobile never overflows */}
        <div className="w-full max-w-full overflow-x-auto no-scrollbar">
          <div className="inline-flex items-center gap-1.5 min-w-max">
            <Link
              href="/pastor/main/ngo-projects"
              className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            >
              <Heart className="w-3.5 h-3.5" />
              <span>Projects Roster</span>
            </Link>

            <span className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 bg-indigo-600 text-white shadow-sm">
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Media Library Logs</span>
            </span>

            <Link
              href="/pastor/main/ngo-volunteers"
              className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Volunteer Requests</span>
            </Link>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <div className="relative sm:w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter media..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Media</span>
          </button>
        </div>
      </div>

      {/* Media Library Table (Desktop) / Cards (Mobile) / Visible Empty State */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading media logs...</div>
        ) : filteredMedia.length === 0 ? (
          <div className="min-h-[220px] flex flex-col items-center justify-center p-6 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
              No media logs found. Click &quot;Add Media&quot; above to link photo feeds or video playlists.
            </p>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="mt-4 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Add Media</span>
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-white/[0.06] text-[10px] font-bold tracking-wider uppercase text-slate-400">
                    <th className="py-3.5 px-5">Media Title</th>
                    <th className="py-3.5 px-4">Type</th>
                    <th className="py-3.5 px-4">Category</th>
                    <th className="py-3.5 px-4">Resource Link</th>
                    <th className="py-3.5 px-4">Created At</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                  {filteredMedia.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-white">
                        {m.caption || "Outreach Media"}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold">
                          {m.mediaType}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">{m.locationTag || "General"}</td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <a
                            href={m.publicUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-indigo-600 hover:underline inline-flex items-center gap-1"
                          >
                            <span>Open</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopyUrl(m.publicUrl)}
                            className="text-slate-400 hover:text-slate-600"
                            title="Copy URL"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-400">
                        {new Date(m.capturedAt).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewItem(m)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(m)}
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

            {/* Mobile Stacked Cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
              {filteredMedia.map((m) => (
                <div key={m.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-slate-900 dark:text-white">
                      {m.caption || "Outreach Media"}
                    </p>
                    <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-600 text-[10px] font-bold">
                      {m.mediaType}
                    </span>
                  </div>
                  <p className="text-slate-500">
                    {m.locationTag || "General"} • {new Date(m.capturedAt).toLocaleDateString()}
                  </p>
                  <div className="flex items-center justify-between pt-2">
                    <a
                      href={m.publicUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-indigo-600 font-semibold inline-flex items-center gap-1"
                    >
                      <span>Open Resource</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(m)}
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

      {/* Add Media Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleAddMedia}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Add NGO Field Media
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
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Media Title / Caption"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              required
            />

            <div className="grid grid-cols-2 gap-3">
              <select
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value as "IMAGE" | "VIDEO")}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                <option value="IMAGE">Photo Feed / Image</option>
                <option value="VIDEO">Video Playlist / MP4</option>
              </select>

              <input
                type="text"
                value={locationTag}
                onChange={(e) => setLocationTag(e.target.value)}
                placeholder="Category (e.g. Food Relief)"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
            </div>

            <input
              type="url"
              value={publicUrl}
              onChange={(e) => setPublicUrl(e.target.value)}
              placeholder="https://... (R2 CDN or External Resource URL)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              required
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
                <span>Save Media</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Preview Lightbox */}
      {previewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#0E0F24] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {previewItem.caption || "Media Preview"}
              </h3>
              <button type="button" onClick={() => setPreviewItem(null)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            {previewItem.mediaType === "IMAGE" ? (
              <img
                src={previewItem.publicUrl}
                alt={previewItem.caption || "Preview"}
                loading="lazy"
                className="w-full max-h-[70vh] object-contain rounded-xl"
              />
            ) : (
              <video src={previewItem.publicUrl} controls className="w-full max-h-[70vh] rounded-xl" />
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Delete Media Log?
            </h3>
            <p className="text-xs text-slate-500 mt-2">
              Are you sure you want to remove{" "}
              <span className="font-semibold">{deleteTarget.caption || "this media log"}</span>?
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
