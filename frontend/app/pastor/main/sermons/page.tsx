"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import PastorPageHeader from "@/components/pastor/layout/PastorPageHeader";
import { Play, Plus, Clock, BookOpen, Loader2, X, Trash2, CheckCircle2, AlertCircle } from "lucide-react";
import SermonInlineForm from "@/components/SermonInlineForm";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getPastorTranslation } from "@/lib/pastorTranslations";

class SermonsErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Unexpected error in Sermon Library" };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 space-y-3">
          <h3 className="text-sm font-black">Sermon Library Recovered from Error</h3>
          <p className="text-xs">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: "" })}
            className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition-colors"
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function PastorSermonsContent() {
  const { language } = useLanguage();
  const t = getPastorTranslation(language);

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PUBLISHED" | "DRAFT">("ALL");

  const [sermons, setSermons] = useState<any[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [previewSermon, setPreviewSermon] = useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [successMsg, setSuccessMsg] = useState("");
  const [mounted, setMounted] = useState(false);

  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (isModalOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isModalOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isModalOpen) setIsModalOpen(false);
        if (previewSermon) setPreviewSermon(null);
        if (deleteTarget) setDeleteTarget(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isModalOpen, previewSermon, deleteTarget]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchSermons = useCallback(
    async (cursor?: string, isBackground = false) => {
      if (!cursor && !isBackground) setLoading(true);
      if (cursor) setLoadingMore(true);

      try {
        const params = new URLSearchParams();
        if (debouncedQuery) params.set("q", debouncedQuery);
        if (statusFilter !== "ALL") params.set("status", statusFilter);
        if (cursor) params.set("cursor", cursor);
        params.set("limit", "20");

        const res = await fetch(`/api/pastor/sermons?${params.toString()}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to load sermons");
        }

        if (cursor) {
          setSermons((prev) => [...prev, ...(data.sermons || [])]);
        } else {
          setSermons(Array.isArray(data.sermons) ? data.sermons : []);
        }
        setNextCursor(data.nextCursor || null);
        setHasMore(Boolean(data.hasMore));
        setFetchError(null);
      } catch (err: any) {
        setFetchError(err?.message || "Unable to load sermons");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [debouncedQuery, statusFilter]
  );

  useEffect(() => {
    fetchSermons();
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchSermons(undefined, true);
      }
    }, 10_000);

    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        fetchSermons(undefined, true);
      }
    };
    window.addEventListener("focus", handleFocus);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchSermons]);

  const handleManualRefresh = () => {
    if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
    setLoading(true);
    refreshDebounceRef.current = setTimeout(() => {
      fetchSermons();
    }, 500);
  };

  // Optimistic One-Click Status Toggle
  const handleToggleStatus = async (sermon: any) => {
    const current = (sermon.status || "PUBLISHED").toUpperCase();
    const nextStatus = current === "PUBLISHED" ? "DRAFT" : "PUBLISHED";

    setSermons((prev) =>
      prev.map((s) => (s.id === sermon.id ? { ...s, status: nextStatus } : s))
    );

    try {
      const res = await fetch(`/api/pastor/sermons/${sermon.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error("Failed to update status");
    } catch {
      // Rollback on error
      setSermons((prev) =>
        prev.map((s) => (s.id === sermon.id ? { ...s, status: current } : s))
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    setDeleteTarget(null);
    setSermons((prev) => prev.filter((s) => s.id !== targetId));

    try {
      const res = await fetch(`/api/pastor/sermons/${targetId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete sermon");
      setSuccessMsg("Sermon deleted.");
      setTimeout(() => setSuccessMsg(""), 3000);
    } catch {
      fetchSermons();
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <PastorPageHeader
        title={t.sermonsTitle || "Sermon Management Library"}
        subtitle={t.sermonsSubtitle || "Upload, manage, tag, and publish Sunday Worship messages and Bible Study series"}
        badge={`${sermons.length} ${t.messagesBadge || "MESSAGES"}`}
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={t.searchSermonsPlaceholder || "Search sermons, scriptures, category..."}
        primaryActionLabel={t.uploadSermonBtn || "Upload Sermon"}
        onPrimaryAction={() => setIsModalOpen(true)}
        onRefresh={handleManualRefresh}
      />

      {/* Status Filter Pills */}
      <div className="flex items-center gap-2 flex-wrap">
        {(["ALL", "PUBLISHED", "DRAFT"] as const).map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setStatusFilter(status)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
              statusFilter === status
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-white/70 dark:bg-[#0E0F24]/70 text-slate-600 dark:text-gray-300 border border-slate-200/60 dark:border-white/10 hover:bg-slate-50"
            }`}
          >
            {status === "ALL" ? "All" : status === "PUBLISHED" ? "Published" : "Drafts"}
          </button>
        ))}
        {successMsg && (
          <span className="ml-auto inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4" />
            {successMsg}
          </span>
        )}
      </div>

      {/* Main Content */}
      {fetchError ? (
        <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-8 rounded-2xl border border-rose-200 dark:border-rose-500/20 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
          <p className="text-sm font-bold text-rose-600 dark:text-rose-400">{fetchError}</p>
          <button
            type="button"
            onClick={() => fetchSermons()}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-12 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
          <p className="text-xs font-bold text-slate-400">Loading sermons...</p>
        </div>
      ) : sermons.length === 0 ? (
        <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-12 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] shadow-sm text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-500/20 flex items-center justify-center mx-auto text-indigo-600 dark:text-indigo-400">
            <Play className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-black text-slate-900 dark:text-white">
              {t.noSermonsFound || "No sermons found"}
            </h3>
            <p className="text-xs text-slate-500 dark:text-gray-400 max-w-md mx-auto mt-1">
              {t.sermonsSubtitle || "Upload, manage, tag, and publish Sunday Worship messages and Bible Study series"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{t.uploadSermonBtn || "Upload Sermon"}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sermons.map((s) => {
              const isPublished = (s.status || "PUBLISHED").toUpperCase() === "PUBLISHED";
              const mediaUrl = s.videoUrl || s.audioUrl;
              return (
                <div
                  key={s.id}
                  className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-5 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] shadow-sm flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-black text-slate-900 dark:text-white line-clamp-2">
                        {s.title}
                      </h4>
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(s)}
                        title="Click to toggle Draft / Published"
                        className={`shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-bold border transition-colors ${
                          isPublished
                            ? "bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-500/20"
                            : "bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-950/30 dark:text-amber-400 dark:border-amber-500/20"
                        }`}
                      >
                        {isPublished ? "Published" : "Draft"}
                      </button>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-gray-400 flex-wrap">
                      <span className="inline-flex items-center gap-1">
                        <BookOpen className="w-3.5 h-3.5" />
                        {s.bibleVerse || "Scripture"}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {s.duration || "40:00"}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-white/[0.05]">
                    {mediaUrl ? (
                      <button
                        type="button"
                        onClick={() => setPreviewSermon(s)}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Preview Media
                      </button>
                    ) : (
                      <span className="text-[10px] font-semibold text-slate-400">No media attached</span>
                    )}

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(s)}
                      aria-label={`Delete ${s.title}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {hasMore && nextCursor && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => fetchSermons(nextCursor)}
                className="px-5 py-2.5 rounded-xl bg-white/80 dark:bg-[#0E0F24]/80 border border-slate-200 dark:border-white/10 text-xs font-bold text-slate-700 dark:text-gray-200 hover:bg-slate-50 disabled:opacity-50"
              >
                {loadingMore ? "Loading..." : "Load More Sermons"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Upload Sermon Portal Modal */}
      {mounted &&
        isModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
            <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/10 shadow-2xl p-6">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close modal"
                className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
              <SermonInlineForm
                onClose={() => setIsModalOpen(false)}
                onSuccess={() => {
                  setIsModalOpen(false);
                  setSuccessMsg("Sermon published successfully.");
                  fetchSermons();
                }}
              />
            </div>
          </div>,
          document.body
        )}

      {/* Media Preview Modal */}
      {previewSermon && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/10 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">{previewSermon.title}</h3>
              <button
                type="button"
                onClick={() => setPreviewSermon(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {previewSermon.videoUrl ? (
              <video src={previewSermon.videoUrl} controls className="w-full rounded-xl bg-black max-h-80" />
            ) : (
              <audio src={previewSermon.audioUrl} controls className="w-full" />
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/10 shadow-2xl p-6 space-y-4">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">Delete Sermon?</h3>
            <p className="text-xs text-slate-500 dark:text-gray-400">
              Are you sure you want to remove <strong>{deleteTarget.title}</strong>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PastorSermonsPage() {
  return (
    <SermonsErrorBoundary>
      <PastorSermonsContent />
    </SermonsErrorBoundary>
  );
}
