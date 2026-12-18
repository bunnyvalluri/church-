"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { ArrowLeft, Trash2, RotateCcw, ShieldAlert, RefreshCw, Clock, Loader2 } from "lucide-react";

interface TrashItem {
  trashId: string;
  entityType: "EVENT" | "REPORT" | "SERMON";
  entityId: string;
  title: string;
  deletedBy?: string;
  deletedAt: string;
  expiresAt: number;
}

export default function EventManagerTrashPage() {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchTrash = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/event-manager/trash", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to load trash");
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (err: any) {
      setError(err?.message || "Unable to load trash items");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTrash();
  }, [fetchTrash]);

  const handleRestore = async (trashId: string) => {
    setActionId(trashId);
    try {
      const res = await fetch("/api/event-manager/trash", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trashId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Restore failed");
      setItems((prev) => prev.filter((i) => i.trashId !== trashId));
    } catch (err: any) {
      setError(err?.message || "Failed to restore item");
    } finally {
      setActionId(null);
    }
  };

  const handlePurge = async (trashId: string) => {
    setActionId(trashId);
    try {
      const res = await fetch(`/api/event-manager/trash?id=${encodeURIComponent(trashId)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Purge failed");
      setItems((prev) => prev.filter((i) => i.trashId !== trashId));
    } catch (err: any) {
      setError(err?.message || "Failed to purge item");
    } finally {
      setActionId(null);
    }
  };

  const formatRemaining = (expiresAt: number) => {
    const diffMs = Math.max(0, expiresAt - Date.now());
    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);
    if (days > 0) return `${days}d ${hours % 24}h left`;
    return `${hours}h left`;
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070814] text-slate-900 dark:text-slate-100 p-4 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white dark:bg-[#0E1026] border border-slate-200/80 dark:border-violet-500/20 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <Link
              href="/event-manager"
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-lg font-black tracking-tight flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-rose-500" />
                Volatile Encrypted Dustbin
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">
                AES-256-GCM encrypted in Redis with automatic 7-day TTL
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={fetchTrash}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold transition-colors self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="py-16 text-center text-slate-500">
            <Loader2 className="w-8 h-8 animate-spin mx-auto mb-2 text-violet-600" />
            <p className="text-xs font-bold">Decrypting volatile trash vault...</p>
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center bg-white dark:bg-[#0E1026] border border-slate-200/80 dark:border-violet-500/20 rounded-2xl">
            <Trash2 className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600 mb-3" />
            <h3 className="text-sm font-black text-slate-700 dark:text-slate-200">Dustbin is empty</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Deleted events, reports, and sermons appear here before expiring.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => (
              <div
                key={item.trashId}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 bg-white dark:bg-[#0E1026] border border-slate-200/80 dark:border-violet-500/20 rounded-2xl shadow-sm"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 text-[10px] font-black rounded-md bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 uppercase">
                      {item.entityType}
                    </span>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {item.title}
                    </h4>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-semibold">
                    <span>Deleted {new Date(item.deletedAt).toLocaleString("en-IN")}</span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                      <Clock className="w-3 h-3" />
                      {formatRemaining(item.expiresAt)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={actionId === item.trashId}
                    onClick={() => handleRestore(item.trashId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold transition-colors disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore
                  </button>
                  <button
                    type="button"
                    disabled={actionId === item.trashId}
                    onClick={() => handlePurge(item.trashId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 text-xs font-extrabold transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Purge
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
