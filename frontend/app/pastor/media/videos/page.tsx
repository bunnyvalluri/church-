"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Video,
  Plus,
  Search,
  Play,
  Trash2,
  Copy,
  X,
  Loader2,
  AlertCircle,
  Globe,
  Lock,
} from "lucide-react";

type VideoCategory =
  | "SUNDAY_LIVE_STREAM"
  | "SERMON_HIGHLIGHT"
  | "TESTIMONY_DOCUMENTARY"
  | "YOUTH_WORSHIP"
  | "CONFERENCE_BROADCAST";

type VideoSourceType = "CLOUDFLARE_R2" | "YOUTUBE";

interface VideoArchiveItem {
  id: string;
  title: string;
  category: VideoCategory;
  sourceType: VideoSourceType;
  playbackUrl: string;
  youtubeVideoId?: string | null;
  r2ObjectKey?: string | null;
  thumbnailR2Url: string;
  speakerName: string;
  durationLabel?: string | null;
  recordedDate: string;
  isPublic: boolean;
  updatedAt: string;
}

const CATEGORY_LABELS: Record<VideoCategory, string> = {
  SUNDAY_LIVE_STREAM: "Sunday Live Streams",
  SERMON_HIGHLIGHT: "Sermon Highlights",
  TESTIMONY_DOCUMENTARY: "Testimony Documentaries",
  YOUTH_WORSHIP: "Youth & Worship",
  CONFERENCE_BROADCAST: "Conference Broadcasts",
};

function extractYouTubeId(url: string): string | null {
  const match = url.match(
    /(?:youtube\.com\/(?:watch\?v=|live\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match ? match[1] : null;
}

export default function PastorVideoArchivesPage() {
  const [videos, setVideos] = useState<VideoArchiveItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [playerVideo, setPlayerVideo] = useState<VideoArchiveItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VideoArchiveItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Upload Form
  const [sourceMode, setSourceMode] = useState<VideoSourceType>("YOUTUBE");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<VideoCategory>("SUNDAY_LIVE_STREAM");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [speakerName, setSpeakerName] = useState("Pastor Kristhuraju");
  const [durationLabel, setDurationLabel] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchVideos = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/media/videos", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.videos)) {
        setVideos(data.videos);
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
    fetchVideos();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchVideos();
    }, 10_000);

    const handleFocus = () => fetchVideos();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchVideos();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchVideos]);

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return videos.filter((v) => {
      if (categoryFilter !== "ALL" && v.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        CATEGORY_LABELS[v.category].toLowerCase().includes(q) ||
        v.speakerName.toLowerCase().includes(q)
      );
    });
  }, [videos, categoryFilter, searchQuery]);

  const extractedYtId = useMemo(() => extractYouTubeId(youtubeUrl), [youtubeUrl]);

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      let playbackUrl = "";
      let youtubeVideoId: string | null = null;
      let r2ObjectKey: string | null = null;
      let thumbnailR2Url = "https://cdn.kcmchurch.org/placeholders/video-thumb.webp";

      if (sourceMode === "YOUTUBE") {
        if (!extractedYtId) {
          setFormError("Please enter a valid YouTube watch, live, or youtu.be URL.");
          setSubmitting(false);
          return;
        }
        youtubeVideoId = extractedYtId;
        playbackUrl = `https://www.youtube.com/watch?v=${extractedYtId}`;
        thumbnailR2Url = `https://i.ytimg.com/vi/${extractedYtId}/hqdefault.jpg`;
      } else {
        if (!videoFile) {
          setFormError("Please select an MP4, WebM, or MOV video file.");
          setSubmitting(false);
          return;
        }
        const presignRes = await fetch("/api/pastor/media/videos/presign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: videoFile.name,
            contentType: videoFile.type || "video/mp4",
            fileSize: videoFile.size,
          }),
        });
        const presignData = await presignRes.json();
        if (!presignRes.ok || !presignData?.success) {
          setFormError(presignData?.error || "Failed to presign video upload.");
          setSubmitting(false);
          return;
        }
        r2ObjectKey = presignData.r2ObjectKey;
        playbackUrl = presignData.playbackUrl;
      }

      const res = await fetch("/api/pastor/media/videos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          category,
          sourceType: sourceMode,
          playbackUrl,
          youtubeVideoId,
          r2ObjectKey,
          thumbnailR2Url,
          speakerName,
          durationLabel,
          isPublic,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Failed to archive video.");
        return;
      }

      setShowUploadModal(false);
      setTitle("");
      setYoutubeUrl("");
      setVideoFile(null);
      showToast("Broadcast video archived.");
      await fetchVideos();
    } catch {
      setFormError("Network error while archiving video.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/pastor/media/videos/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: deleteTarget.updatedAt }),
      });
      if (res.ok) {
        showToast("Video archive deleted.");
        await fetchVideos();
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
                Video Archives &amp; Broadcast Recording
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
                VIDEO LIBRARY
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Sunday live stream archives, sermon highlights, testimony documentaries, and broadcast media
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowUploadModal(true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Upload Video</span>
          </button>
        </div>

        <div className="relative w-full lg:w-72 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-[calc(50%+4px)] -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search records..."
            className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter("ALL")}
            className={`px-3 py-1 rounded-full text-[11px] font-bold ${
              categoryFilter === "ALL"
                ? "bg-slate-800 text-white dark:bg-white dark:text-slate-900"
                : "bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300"
            }`}
          >
            All Broadcasts
          </button>
          {(Object.keys(CATEGORY_LABELS) as VideoCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat === categoryFilter ? "ALL" : cat)}
              className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                categoryFilter === cat
                  ? "bg-indigo-600 text-white"
                  : "bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300"
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      {/* 16:9 Broadcast Card Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-60 rounded-2xl bg-slate-100 dark:bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] min-h-[220px] flex flex-col items-center justify-center p-6 text-center shadow-sm">
          <Video className="w-8 h-8 text-indigo-500 mb-3" />
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Video broadcast archives and sermon recordings will appear here.
          </p>
          <button
            type="button"
            onClick={() => setShowUploadModal(true)}
            className="mt-4 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Upload First Video</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredVideos.map((v) => (
            <div
              key={v.id}
              className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] overflow-hidden shadow-sm flex flex-col justify-between"
            >
              <div
                onClick={() => setPlayerVideo(v)}
                className="cursor-pointer relative aspect-video bg-slate-900 group"
              >
                <img
                  src={v.thumbnailR2Url}
                  alt={v.title}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:opacity-80 transition-opacity"
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-11 h-11 rounded-full bg-indigo-600/90 text-white flex items-center justify-center shadow-lg">
                    <Play className="w-5 h-5 ml-0.5" />
                  </div>
                </div>
                {v.durationLabel && (
                  <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-white text-[10px] font-bold">
                    {v.durationLabel}
                  </span>
                )}
              </div>

              <div className="p-4 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase">
                  <span className="text-indigo-600">{CATEGORY_LABELS[v.category]}</span>
                  <span className="text-slate-400">
                    {v.sourceType === "YOUTUBE" ? "YouTube" : "R2 CDN"}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2">
                  {v.title}
                </h3>
                <p className="text-xs text-slate-500">
                  {v.speakerName} • {new Date(v.recordedDate).toLocaleDateString()}
                </p>

                <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                    {v.isPublic ? <Globe className="w-3.5 h-3.5 text-emerald-500" /> : <Lock className="w-3.5 h-3.5" />}
                    <span>{v.isPublic ? "Public" : "Private"}</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(v.playbackUrl);
                        showToast("Video link copied.");
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(v)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Dual-Source Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleUploadSubmit}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Archive Broadcast Video
              </h3>
              <button type="button" onClick={() => setShowUploadModal(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSourceMode("YOUTUBE")}
                className={`py-2 rounded-xl text-xs font-bold ${
                  sourceMode === "YOUTUBE"
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 dark:bg-white/[0.04] text-slate-600"
                }`}
              >
                YouTube Link
              </button>
              <button
                type="button"
                onClick={() => setSourceMode("CLOUDFLARE_R2")}
                className={`py-2 rounded-xl text-xs font-bold ${
                  sourceMode === "CLOUDFLARE_R2"
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 dark:bg-white/[0.04] text-slate-600"
                }`}
              >
                Cloudflare R2 Upload
              </button>
            </div>

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Video / Sermon Title"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              required
            />

            {sourceMode === "YOUTUBE" ? (
              <div className="space-y-2">
                <input
                  type="url"
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="https://youtube.com/watch?v=... or https://youtu.be/..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                  required
                />
                {extractedYtId && (
                  <img
                    src={`https://i.ytimg.com/vi/${extractedYtId}/hqdefault.jpg`}
                    alt="YouTube preview"
                    className="w-full h-36 object-cover rounded-xl"
                  />
                )}
              </div>
            ) : (
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-500"
                required
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as VideoCategory)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {(Object.keys(CATEGORY_LABELS) as VideoCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={durationLabel}
                onChange={(e) => setDurationLabel(e.target.value)}
                placeholder="Duration (e.g. 01:18:45)"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowUploadModal(false)} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Archive Video</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Theater Video Player Modal */}
      {playerVideo && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col justify-center p-4">
          <div className="w-full max-w-4xl mx-auto space-y-3">
            <div className="flex items-center justify-between text-white">
              <h3 className="text-sm font-bold">{playerVideo.title}</h3>
              <button type="button" onClick={() => setPlayerVideo(null)} className="p-2 rounded-lg bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-video w-full rounded-xl overflow-hidden bg-black">
              {playerVideo.sourceType === "YOUTUBE" && playerVideo.youtubeVideoId ? (
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${playerVideo.youtubeVideoId}?autoplay=1`}
                  className="w-full h-full"
                  allow="autoplay; encrypted-media"
                  allowFullScreen
                />
              ) : (
                <video
                  src={playerVideo.playbackUrl}
                  controls
                  playsInline
                  preload="metadata"
                  className="w-full h-full"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Delete Video Archive?
            </h3>
            <p className="text-xs text-slate-500 mt-2">
              Are you sure you want to delete <span className="font-semibold">{deleteTarget.title}</span>?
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
