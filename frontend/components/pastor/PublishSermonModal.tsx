"use client";

import React, { useState, useEffect, useRef } from "react";
import { X, Upload, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getPastorTranslation } from "@/lib/pastorTranslations";

export interface CreatedSermon {
  id: string;
  title: string;
  scripture?: string | null;
  category: string;
  duration: string;
  status: string;
  mediaUrl?: string | null;
  createdAt: string;
}

interface PublishSermonModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (sermon: CreatedSermon) => void;
}

export default function PublishSermonModal({
  isOpen,
  onClose,
  onCreated,
}: PublishSermonModalProps) {
  const { language } = useLanguage();
  const t = getPastorTranslation(language);

  const [title, setTitle] = useState("");
  const [scripture, setScripture] = useState("");
  const [category, setCategory] = useState("Sunday Worship");
  const [duration, setDuration] = useState("40:00");
  const [status, setStatus] = useState<"Draft" | "Published">("Published");
  const [file, setFile] = useState<File | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadStep, setUploadStep] = useState<"idle" | "presigning" | "uploading" | "saving">("idle");
  const [error, setError] = useState<string | null>(null);

  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setUploadStep("idle");
      setTimeout(() => titleInputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const getMediaType = (mime: string): "audio" | "video" | "image" => {
    if (mime.startsWith("video/")) return "video";
    if (mime.startsWith("audio/")) return "audio";
    return "image";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Sermon title is required.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      let mediaUrl: string | null = null;
      let mediaKey: string | null = null;
      let mediaType: "audio" | "video" | "image" | null = null;

      if (file) {
        setUploadStep("presigning");
        const presignRes = await fetch("/api/pastor/sermons/presign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: file.name,
            contentType: file.type || "application/octet-stream",
            fileSize: file.size,
          }),
        });
        const presignData = await presignRes.json();
        if (!presignRes.ok || !presignData.success) {
          throw new Error(presignData.error || "Failed to prepare media upload.");
        }

        setUploadStep("uploading");
        const putRes = await fetch(presignData.uploadUrl, {
          method: "PUT",
          headers: {
            "Content-Type": file.type || "application/octet-stream",
          },
          body: file,
        });

        if (!putRes.ok) {
          throw new Error("Direct upload to Cloudflare R2 failed.");
        }

        mediaUrl = presignData.publicUrl;
        mediaKey = presignData.objectKey;
        mediaType = getMediaType(file.type);
      }

      setUploadStep("saving");
      const createRes = await fetch("/api/pastor/sermons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          scripture: scripture.trim(),
          category,
          duration: duration.trim() || "40:00",
          status,
          mediaUrl,
          mediaKey,
          mediaType,
        }),
      });

      const createData = await createRes.json();
      if (!createRes.ok || !createData.success) {
        throw new Error(createData.error || "Failed to save sermon.");
      }

      onCreated(createData.sermon);
      setTitle("");
      setScripture("");
      setFile(null);
      onClose();
    } catch (err: any) {
      setError(err?.message || "An unexpected error occurred.");
    } finally {
      setIsSubmitting(false);
      setUploadStep("idle");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-sermon-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white/95 dark:bg-[#0E0F24]/95 backdrop-blur-xl border border-slate-200/80 dark:border-white/10 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/60 dark:border-white/10">
          <div>
            <h2 id="publish-sermon-title" className="text-base font-black text-slate-900 dark:text-white">
              {t.createSermon || "Publish New Sermon"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-gray-400">
              Direct-to-R2 media upload & atomic publishing
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
              Sermon Title *
            </label>
            <input
              ref={titleInputRef}
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Walking in Grace"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                Scripture Reference
              </label>
              <input
                type="text"
                value={scripture}
                onChange={(e) => setScripture(e.target.value)}
                placeholder="e.g., Ephesians 2:8-9"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Sunday Worship">Sunday Worship</option>
                <option value="Bible Study">Bible Study</option>
                <option value="Youth Revival">Youth Revival</option>
                <option value="Special Service">Special Service</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                Duration
              </label>
              <input
                type="text"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                placeholder="40:00"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as "Draft" | "Published")}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Published">Published</option>
                <option value="Draft">Draft</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
              Optional Media (Audio / Video / Thumbnail)
            </label>
            <label className="flex items-center justify-center gap-2 w-full p-4 rounded-xl border-2 border-dashed border-slate-200 dark:border-white/10 hover:border-indigo-400 dark:hover:border-indigo-500/50 cursor-pointer transition-colors bg-slate-50/50 dark:bg-white/[0.02]">
              <Upload className="w-4 h-4 text-indigo-500" />
              <span className="text-xs font-semibold text-slate-600 dark:text-gray-300 truncate">
                {file ? file.name : "Click to select MP3, MP4, WebM, or Image (max 500MB)"}
              </span>
              <input
                type="file"
                accept="audio/*,video/*,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 transition-colors shadow-sm"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {uploadStep === "presigning"
                      ? "Preparing R2..."
                      : uploadStep === "uploading"
                      ? "Uploading to R2..."
                      : "Saving Sermon..."}
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{status === "Published" ? "Publish Sermon" : "Save Draft"}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
