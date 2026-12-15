"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image as ImageIcon,
  Plus,
  Search,
  Upload,
  X,
  ChevronLeft,
  ChevronRight,
  Download,
  Trash2,
  Star,
  Loader2,
  AlertCircle,
  Lock,
  Globe,
} from "lucide-react";

type PhotoAlbumCategory =
  | "SUNDAY_WORSHIP"
  | "YOUTH_VBS"
  | "BAPTISM_SERVICE"
  | "NGO_OUTREACH"
  | "SPECIAL_CONVENTION";

interface PhotoAlbum {
  id: string;
  title: string;
  category: PhotoAlbumCategory;
  eventDate: string;
  branch: string;
  coverR2Url?: string | null;
  photoCount: number;
  isPublic: boolean;
}

interface GalleryPhoto {
  id: string;
  albumId: string;
  caption?: string | null;
  r2ObjectKey: string;
  publicR2Url: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  createdAt: string;
}

const CATEGORY_LABELS: Record<PhotoAlbumCategory, string> = {
  SUNDAY_WORSHIP: "Sunday Worship",
  YOUTH_VBS: "Youth & VBS",
  BAPTISM_SERVICE: "Baptism Services",
  NGO_OUTREACH: "NGO Outreach",
  SPECIAL_CONVENTION: "Special Conventions",
};

async function compressImageClientSide(
  file: File
): Promise<{ blob: Blob; width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new window.Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const maxDim = 2048;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx?.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          resolve({ blob: blob || file, width, height });
        },
        "image/webp",
        0.85
      );
    };
    img.src = url;
  });
}

export default function PastorPhotoGalleryPage() {
  const [albums, setAlbums] = useState<PhotoAlbum[]>([]);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<"ALBUMS" | "PHOTOS">("ALBUMS");
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Upload Modal
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [targetAlbumId, setTargetAlbumId] = useState<string>("NEW");
  const [newAlbumTitle, setNewAlbumTitle] = useState("");
  const [newAlbumCategory, setNewAlbumCategory] =
    useState<PhotoAlbumCategory>("SUNDAY_WORSHIP");
  const [newAlbumPublic, setNewAlbumPublic] = useState(true);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({});
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Lightbox & Delete
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GalleryPhoto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchGallery = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/media/gallery/albums", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        setAlbums(data.albums || []);
        setPhotos(data.photos || []);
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
    fetchGallery();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchGallery();
    }, 10_000);

    const handleFocus = () => fetchGallery();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchGallery();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchGallery]);

  const filteredAlbums = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return albums.filter((a) => {
      if (categoryFilter !== "ALL" && a.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        CATEGORY_LABELS[a.category].toLowerCase().includes(q) ||
        a.branch.toLowerCase().includes(q)
      );
    });
  }, [albums, categoryFilter, searchQuery]);

  const filteredPhotos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return photos.filter((p) => {
      if (selectedAlbumId && p.albumId !== selectedAlbumId) return false;
      if (!q) return true;
      return (p.caption || "").toLowerCase().includes(q);
    });
  }, [photos, selectedAlbumId, searchQuery]);

  // Keyboard navigation for lightbox
  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxIndex(null);
      if (e.key === "ArrowRight") {
        setLightboxIndex((i) =>
          i !== null && i < filteredPhotos.length - 1 ? i + 1 : i
        );
      }
      if (e.key === "ArrowLeft") {
        setLightboxIndex((i) => (i !== null && i > 0 ? i - 1 : i));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxIndex, filteredPhotos.length]);

  const handleBatchUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    if (selectedFiles.length === 0) {
      setUploadError("Please select at least one image.");
      return;
    }

    setUploading(true);
    try {
      let albumId = targetAlbumId;
      if (albumId === "NEW") {
        const albRes = await fetch("/api/pastor/media/gallery/albums", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: newAlbumTitle || "Sunday Worship Album",
            category: newAlbumCategory,
            isPublic: newAlbumPublic,
          }),
        });
        const albData = await albRes.json();
        if (!albRes.ok || !albData?.success) {
          setUploadError(albData?.error || "Failed to create album.");
          setUploading(false);
          return;
        }
        albumId = albData.album.id;
      }

      for (const file of selectedFiles) {
        setUploadProgress((p) => ({ ...p, [file.name]: 20 }));
        const { blob, width, height } = await compressImageClientSide(file);
        setUploadProgress((p) => ({ ...p, [file.name]: 50 }));

        const presignRes = await fetch("/api/pastor/media/gallery/presign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: file.name,
            contentType: "image/webp",
            fileSize: blob.size,
          }),
        });
        const presignData = await presignRes.json();
        if (!presignRes.ok || !presignData?.success) continue;

        setUploadProgress((p) => ({ ...p, [file.name]: 80 }));

        await fetch("/api/pastor/media/gallery/photos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            albumId,
            caption: file.name.replace(/\.[^/.]+$/, ""),
            r2ObjectKey: presignData.r2ObjectKey,
            publicR2Url: presignData.publicR2Url,
            width,
            height,
            fileSizeBytes: blob.size,
          }),
        });

        setUploadProgress((p) => ({ ...p, [file.name]: 100 }));
      }

      setShowUploadModal(false);
      setSelectedFiles([]);
      setUploadProgress({});
      setNewAlbumTitle("");
      showToast(`Uploaded ${selectedFiles.length} photo(s) to gallery.`);
      await fetchGallery();
    } catch {
      setUploadError("Upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  const handleSetCover = async (photo: GalleryPhoto) => {
    const res = await fetch(`/api/pastor/media/gallery/photos/${photo.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ setAsCover: true }),
    });
    if (res.ok) {
      showToast("Album cover updated.");
      await fetchGallery();
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/pastor/media/gallery/photos/${deleteTarget.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setLightboxIndex(null);
        showToast("Photo deleted.");
        await fetchGallery();
      }
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const activePhoto =
    lightboxIndex !== null ? filteredPhotos[lightboxIndex] || null : null;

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
                Photo Gallery &amp; Event Photography
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
                PHOTO LIBRARY
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              High-resolution event photography, Sunday worship snapshots, and outreach photo albums
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowUploadModal(true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Upload Photos</span>
          </button>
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

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setViewMode("ALBUMS");
                setSelectedAlbumId(null);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                viewMode === "ALBUMS"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300"
              }`}
            >
              Albums View
            </button>
            <button
              type="button"
              onClick={() => setViewMode("PHOTOS")}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                viewMode === "PHOTOS"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300"
              }`}
            >
              All Photos Stream
            </button>
          </div>
        </div>

        {/* Category Filter Pills */}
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
            All Albums
          </button>
          {(Object.keys(CATEGORY_LABELS) as PhotoAlbumCategory[]).map((cat) => (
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

      {/* Gallery Content */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-56 rounded-2xl bg-slate-100 dark:bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      ) : viewMode === "ALBUMS" && !selectedAlbumId ? (
        filteredAlbums.length === 0 ? (
          <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] min-h-[220px] flex flex-col items-center justify-center p-6 text-center shadow-sm">
            <ImageIcon className="w-8 h-8 text-indigo-500 mb-3" />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Photo gallery albums and worship event photography will appear here.
            </p>
            <button
              type="button"
              onClick={() => setShowUploadModal(true)}
              className="mt-4 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Upload className="w-4 h-4" />
              <span>Upload First Album</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredAlbums.map((alb) => (
              <div
                key={alb.id}
                onClick={() => {
                  setSelectedAlbumId(alb.id);
                  setViewMode("PHOTOS");
                }}
                className="cursor-pointer bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] overflow-hidden shadow-sm hover:border-indigo-300 transition-all"
              >
                <div className="h-44 bg-slate-100 dark:bg-white/[0.04] relative">
                  {alb.coverR2Url ? (
                    <img
                      src={alb.coverR2Url}
                      alt={alb.title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-300">
                      <ImageIcon className="w-10 h-10" />
                    </div>
                  )}
                  <span className="absolute top-3 right-3 px-2.5 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-bold">
                    {alb.photoCount} Photos
                  </span>
                </div>
                <div className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase text-indigo-600">
                      {CATEGORY_LABELS[alb.category]}
                    </span>
                    {alb.isPublic ? (
                      <Globe className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {alb.title}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {new Date(alb.eventDate).toLocaleDateString()}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-4">
          {selectedAlbumId && (
            <button
              type="button"
              onClick={() => {
                setSelectedAlbumId(null);
                setViewMode("ALBUMS");
              }}
              className="text-xs font-bold text-indigo-600 hover:underline"
            >
              ← Back to Albums
            </button>
          )}
          {filteredPhotos.length === 0 ? (
            <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-12 text-center text-xs text-slate-400">
              No photos found.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {filteredPhotos.map((ph, idx) => (
                <div
                  key={ph.id}
                  onClick={() => setLightboxIndex(idx)}
                  className="cursor-pointer rounded-xl overflow-hidden border border-slate-200/70 dark:border-white/[0.06] bg-slate-100 dark:bg-white/[0.04] aspect-square"
                >
                  <img
                    src={ph.publicR2Url}
                    alt={ph.caption || "Gallery photo"}
                    loading="lazy"
                    className="w-full h-full object-cover hover:scale-105 transition-transform"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Batch Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleBatchUpload}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Upload Event Photos (Cloudflare R2)
              </h3>
              <button type="button" onClick={() => setShowUploadModal(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            {uploadError && (
              <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{uploadError}</span>
              </div>
            )}

            <select
              value={targetAlbumId}
              onChange={(e) => setTargetAlbumId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            >
              <option value="NEW">+ Create New Album</option>
              {albums.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>

            {targetAlbumId === "NEW" && (
              <div className="space-y-3">
                <input
                  type="text"
                  value={newAlbumTitle}
                  onChange={(e) => setNewAlbumTitle(e.target.value)}
                  placeholder="New Album Title"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                  required
                />
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={newAlbumCategory}
                    onChange={(e) => setNewAlbumCategory(e.target.value as PhotoAlbumCategory)}
                    className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                  >
                    {(Object.keys(CATEGORY_LABELS) as PhotoAlbumCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={newAlbumPublic}
                      onChange={(e) => setNewAlbumPublic(e.target.checked)}
                    />
                    <span>Public Website</span>
                  </label>
                </div>
              </div>
            )}

            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setSelectedFiles(Array.from(e.target.files || []))}
              className="w-full text-xs text-slate-500"
            />

            {selectedFiles.length > 0 && (
              <div className="space-y-1.5">
                {selectedFiles.map((f) => (
                  <div key={f.name} className="text-xs flex items-center justify-between">
                    <span className="truncate max-w-[240px]">{f.name}</span>
                    <span className="font-bold text-indigo-600">{uploadProgress[f.name] || 0}%</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowUploadModal(false)} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5"
              >
                {uploading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Upload</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full-Screen Lightbox */}
      {activePhoto && lightboxIndex !== null && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col justify-between p-4">
          <div className="flex items-center justify-between text-white">
            <span className="text-xs font-semibold">{activePhoto.caption || "Photo"}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSetCover(activePhoto)}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1"
              >
                <Star className="w-3.5 h-3.5" />
                <span>Set Cover</span>
              </button>
              <a
                href={activePhoto.publicR2Url}
                download
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <Download className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => setDeleteTarget(activePhoto)}
                className="p-2 rounded-lg bg-red-600/80 hover:bg-red-600"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center relative">
            <button
              type="button"
              disabled={lightboxIndex === 0}
              onClick={() => setLightboxIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
              className="absolute left-2 p-2 rounded-full bg-white/10 text-white disabled:opacity-30"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <img
              src={activePhoto.publicR2Url}
              alt={activePhoto.caption || "Preview"}
              className="max-h-[75vh] max-w-full object-contain rounded-lg"
            />
            <button
              type="button"
              disabled={lightboxIndex >= filteredPhotos.length - 1}
              onClick={() =>
                setLightboxIndex((i) =>
                  i !== null && i < filteredPhotos.length - 1 ? i + 1 : i
                )
              }
              className="absolute right-2 p-2 rounded-full bg-white/10 text-white disabled:opacity-30"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Delete Photo?
            </h3>
            <p className="text-xs text-slate-500 mt-2">
              This will permanently remove the photo from the gallery and Cloudflare R2.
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
