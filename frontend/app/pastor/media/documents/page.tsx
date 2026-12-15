"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FileText,
  Plus,
  Search,
  Eye,
  Download,
  Copy,
  Trash2,
  X,
  Loader2,
  AlertCircle,
} from "lucide-react";

type DocumentCategory =
  | "BIBLE_STUDY_GUIDE"
  | "CERTIFICATE_TEMPLATE"
  | "ADMIN_POLICY"
  | "SERMON_OUTLINE"
  | "YOUTH_SUNDAY_SCHOOL"
  | "NGO_REPORT_DOC";

type DocumentFileFormat = "PDF" | "DOCX" | "XLSX" | "PPTX";
type DocumentLanguage = "EN" | "TE" | "HI" | "MULTI";
type DocumentAccessLevel =
  | "PUBLIC_CONGREGATION"
  | "CELL_LEADERS_ONLY"
  | "PASTOR_ADMIN_ONLY";

interface ChurchDocument {
  id: string;
  title: string;
  category: DocumentCategory;
  fileFormat: DocumentFileFormat;
  mimeType: string;
  fileSizeBytes: number;
  languageCode: DocumentLanguage;
  r2ObjectKey: string;
  publicR2Url: string;
  accessLevel: DocumentAccessLevel;
  versionLabel: string;
  updatedAt: string;
}

const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  BIBLE_STUDY_GUIDE: "Bible Study Guides",
  CERTIFICATE_TEMPLATE: "Certificates",
  ADMIN_POLICY: "Admin Policies",
  SERMON_OUTLINE: "Sermon Outlines",
  YOUTH_SUNDAY_SCHOOL: "Youth & Sunday School",
  NGO_REPORT_DOC: "NGO Reports",
};

const ACCESS_LABELS: Record<DocumentAccessLevel, string> = {
  PUBLIC_CONGREGATION: "Public Congregation",
  CELL_LEADERS_ONLY: "Cell Leaders Only",
  PASTOR_ADMIN_ONLY: "Pastor & Admin Only",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function detectFormat(fileName: string): {
  format: DocumentFileFormat;
  mime: string;
} {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".docx")) {
    return {
      format: "DOCX",
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };
  }
  if (lower.endsWith(".xlsx")) {
    return {
      format: "XLSX",
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }
  if (lower.endsWith(".pptx")) {
    return {
      format: "PPTX",
      mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };
  }
  return { format: "PDF", mime: "application/pdf" };
}

export default function PastorDocumentLibraryPage() {
  const [documents, setDocuments] = useState<ChurchDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [langFilter, setLangFilter] = useState<string>("ALL");
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<ChurchDocument | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChurchDocument | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Upload Form
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<DocumentCategory>("BIBLE_STUDY_GUIDE");
  const [languageCode, setLanguageCode] = useState<DocumentLanguage>("EN");
  const [accessLevel, setAccessLevel] =
    useState<DocumentAccessLevel>("PUBLIC_CONGREGATION");
  const [versionLabel, setVersionLabel] = useState("v1.0");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchDocuments = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/media/documents", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.documents)) {
        setDocuments(data.documents);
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
    fetchDocuments();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchDocuments();
    }, 10_000);

    const handleFocus = () => fetchDocuments();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchDocuments();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchDocuments]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((d) => {
      if (categoryFilter !== "ALL" && d.category !== categoryFilter) return false;
      if (langFilter !== "ALL" && d.languageCode !== langFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        CATEGORY_LABELS[d.category].toLowerCase().includes(q) ||
        d.fileFormat.toLowerCase().includes(q) ||
        d.versionLabel.toLowerCase().includes(q)
      );
    });
  }, [documents, categoryFilter, langFilter, searchQuery]);

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!docFile) {
      setFormError("Please select a PDF, DOCX, XLSX, or PPTX file.");
      return;
    }

    setSubmitting(true);
    try {
      const { format, mime } = detectFormat(docFile.name);
      const presignRes = await fetch("/api/pastor/media/documents/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: docFile.name,
          contentType: mime,
          fileSize: docFile.size,
        }),
      });
      const presignData = await presignRes.json();
      if (!presignRes.ok || !presignData?.success) {
        setFormError(presignData?.error || "Failed to presign upload.");
        setSubmitting(false);
        return;
      }

      const res = await fetch("/api/pastor/media/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          category,
          fileFormat: format,
          mimeType: mime,
          fileSizeBytes: docFile.size,
          languageCode,
          r2ObjectKey: presignData.r2ObjectKey,
          publicR2Url: presignData.publicR2Url,
          accessLevel,
          versionLabel,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Failed to register document.");
        return;
      }

      setShowUploadModal(false);
      setTitle("");
      setDocFile(null);
      showToast("Document uploaded to library.");
      await fetchDocuments();
    } catch {
      setFormError("Network error while uploading document.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/pastor/media/documents/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: deleteTarget.updatedAt }),
      });
      if (res.ok) {
        showToast("Document deleted.");
        await fetchDocuments();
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
                Document Library &amp; Study Outlines
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
                DOCUMENT LIBRARY
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              PDF study guides, baptism certificates, administrative policies, and pastoral teaching resources
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowUploadModal(true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Upload Document</span>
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
            {(["ALL", "EN", "TE", "HI"] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setLangFilter(lang)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                  langFilter === lang
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300"
                }`}
              >
                {lang === "ALL" ? "All Languages" : lang}
              </button>
            ))}
          </div>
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
            All Documents
          </button>
          {(Object.keys(CATEGORY_LABELS) as DocumentCategory[]).map((cat) => (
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

      {/* Document Table / Mobile Cards / Empty State */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading document library...</div>
        ) : filteredDocuments.length === 0 ? (
          <div className="min-h-[220px] flex flex-col items-center justify-center p-6 text-center">
            <FileText className="w-8 h-8 text-indigo-500 mb-3" />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              PDF study guides and administrative pastoral document library.
            </p>
            <button
              type="button"
              onClick={() => setShowUploadModal(true)}
              className="mt-4 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Upload First Document</span>
            </button>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-white/[0.06] text-[10px] font-bold tracking-wider uppercase text-slate-400">
                    <th className="py-3.5 px-5">Document Title</th>
                    <th className="py-3.5 px-4">Category</th>
                    <th className="py-3.5 px-4">Format &amp; Size</th>
                    <th className="py-3.5 px-4">Language</th>
                    <th className="py-3.5 px-4">Access Level</th>
                    <th className="py-3.5 px-4">Updated At</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                  {filteredDocuments.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-white">
                        {d.title}{" "}
                        <span className="text-[10px] text-slate-400 font-normal">
                          ({d.versionLabel})
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">{CATEGORY_LABELS[d.category]}</td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-600 text-[10px] font-bold">
                          {d.fileFormat}
                        </span>{" "}
                        <span className="text-slate-400">{formatBytes(d.fileSizeBytes)}</span>
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-600">{d.languageCode}</td>
                      <td className="py-3.5 px-4 text-slate-500">{ACCESS_LABELS[d.accessLevel]}</td>
                      <td className="py-3.5 px-4 text-slate-400">
                        {new Date(d.updatedAt).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {d.fileFormat === "PDF" && (
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(d)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600"
                              title="Preview PDF"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          )}
                          <a
                            href={d.publicR2Url}
                            download
                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600"
                            title="Download"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(d.publicR2Url);
                              showToast("Document URL copied.");
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600"
                            title="Copy Link"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(d)}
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

            <div className="md:hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
              {filteredDocuments.map((d) => (
                <div key={d.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-slate-900 dark:text-white">{d.title}</p>
                    <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-600 text-[10px] font-bold">
                      {d.fileFormat}
                    </span>
                  </div>
                  <p className="text-slate-500">
                    {CATEGORY_LABELS[d.category]} • {d.languageCode} • {formatBytes(d.fileSizeBytes)}
                  </p>
                  <div className="flex items-center justify-between pt-2">
                    <div className="flex gap-3">
                      {d.fileFormat === "PDF" && (
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(d)}
                          className="text-indigo-600 font-bold"
                        >
                          Preview
                        </button>
                      )}
                      <a href={d.publicR2Url} download className="text-slate-600 font-semibold">
                        Download
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(d)}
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

      {/* Upload Document Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleUploadSubmit}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Upload Pastoral Document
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

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Document Title"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {(Object.keys(CATEGORY_LABELS) as DocumentCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>

              <select
                value={languageCode}
                onChange={(e) => setLanguageCode(e.target.value as DocumentLanguage)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                <option value="EN">English (EN)</option>
                <option value="TE">Telugu (TE)</option>
                <option value="HI">Hindi (HI)</option>
                <option value="MULTI">Multilingual</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={accessLevel}
                onChange={(e) => setAccessLevel(e.target.value as DocumentAccessLevel)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {(Object.keys(ACCESS_LABELS) as DocumentAccessLevel[]).map((acc) => (
                  <option key={acc} value={acc}>
                    {ACCESS_LABELS[acc]}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={versionLabel}
                onChange={(e) => setVersionLabel(e.target.value)}
                placeholder="Version (e.g. v1.0)"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
            </div>

            <input
              type="file"
              accept=".pdf,.docx,.xlsx,.pptx,application/pdf"
              onChange={(e) => setDocFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-slate-500"
              required
            />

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
                <span>Upload Document</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inline PDF Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex flex-col p-4">
          <div className="w-full max-w-5xl mx-auto flex-1 flex flex-col bg-white dark:bg-[#0E0F24] rounded-2xl overflow-hidden shadow-2xl">
            <div className="p-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {previewDoc.title}
              </h3>
              <div className="flex items-center gap-2">
                <a
                  href={previewDoc.publicR2Url}
                  download
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold"
                >
                  Download
                </a>
                <button type="button" onClick={() => setPreviewDoc(null)} className="p-1.5 text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <iframe
              src={previewDoc.publicR2Url}
              className="w-full flex-1"
              title={previewDoc.title}
            />
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Delete Document?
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
