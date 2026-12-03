"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Receipt,
  Download,
  Search,
  CheckCircle2,
  Clock,
  RefreshCw,
} from "lucide-react";
import { useMemberPortalContext } from "@/components/member/MemberPortalContext";
import { MemberErrorBoundary } from "@/components/member/MemberErrorBoundary";

export interface DonationHistoryRecord {
  id: string;
  amount: number;
  currency: string;
  purpose: string;
  purposeName?: string;
  branchName?: string;
  branch?: string | { name: string };
  paymentMethod: string;
  status: string;
  createdAt: string;
  receiptNumber?: string;
  receipt?: {
    id: string;
    receiptNumber: string;
    htmlUrl?: string;
  } | null;
}

export default function MemberGivingHistory() {
  const portalCtx = useMemberPortalContext();
  const [standaloneHistory, setStandaloneHistory] = useState<DonationHistoryRecord[]>([]);
  const [standaloneLoading, setStandaloneLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStatus, setSelectedStatus] = useState("ALL");

  const loadHistory = useCallback(async (silent = false) => {
    if (portalCtx) {
      if (!silent) await portalCtx.refreshNow(false);
      return;
    }
    if (!silent) setRefreshing(true);
    try {
      const res = await fetch("/api/member/donations?limit=30", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        const payload = json?.data ?? json;
        if (json.success && Array.isArray(payload?.donations)) {
          setStandaloneHistory(payload.donations);
        }
      }
    } catch (err) {
      console.error("[MEMBER_GIVING_HISTORY] Failed to load:", err);
    } finally {
      setStandaloneLoading(false);
      setRefreshing(false);
    }
  }, [portalCtx]);

  useEffect(() => {
    if (!portalCtx) {
      loadHistory(true);
    }
  }, [portalCtx, loadHistory]);

  const history: DonationHistoryRecord[] = portalCtx
    ? portalCtx.donations.map((d) => ({
        id: d.id,
        amount: d.amount,
        currency: d.currency,
        purpose: d.purpose,
        purposeName: d.purpose,
        branchName: d.branch,
        paymentMethod: d.paymentMethod,
        status: d.status,
        createdAt: d.createdAt,
        receiptNumber: d.receipt?.receiptNumber,
        receipt: d.receipt,
      }))
    : standaloneHistory;

  const loading = portalCtx ? portalCtx.loading : standaloneLoading;

  const filteredHistory = history.filter((item) => {
    const branchLabel =
      typeof item.branch === "string"
        ? item.branch
        : item.branch?.name || item.branchName || "";
    const receiptNum = item.receipt?.receiptNumber || item.receiptNumber || "";

    const matchesSearch =
      (item.purposeName || item.purpose || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      branchLabel.toLowerCase().includes(searchQuery.toLowerCase()) ||
      receiptNum.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesStatus = selectedStatus === "ALL" || item.status === selectedStatus;
    return matchesSearch && matchesStatus;
  });

  return (
    <MemberErrorBoundary compact sectionName="Giving History" onRetry={() => loadHistory(false)}>
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 dark:border-slate-800 pb-5">
          <div>
            <h3 className="text-xl font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
              <Receipt className="w-5 h-5 text-violet-600 dark:text-violet-400" />
              Your Giving History &amp; Tax Receipts
            </h3>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
              Track all your contributions, view tax exemption certificates, and download official 80G PDF receipts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search purpose or receipt..."
                className="pl-9 pr-3 py-2 text-xs font-medium rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
            </div>

            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="px-3 py-2 text-xs font-bold rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-800 dark:text-slate-200"
            >
              <option value="ALL">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="PENDING">Pending</option>
            </select>

            <button
              type="button"
              onClick={() => loadHistory(false)}
              disabled={refreshing || portalCtx?.syncing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 dark:bg-slate-800 text-xs font-bold text-gray-700 dark:text-slate-200 hover:bg-violet-50 dark:hover:bg-violet-950/40 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing || portalCtx?.syncing ? "animate-spin" : ""}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 py-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-2xl bg-gray-100 dark:bg-slate-800/60 animate-pulse" />
            ))}
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="text-center py-10 px-4 rounded-2xl border border-dashed border-gray-200 dark:border-slate-800">
            <Receipt className="w-8 h-8 text-gray-400 mx-auto mb-2" />
            <p className="text-sm font-bold text-gray-800 dark:text-slate-200">
              No donation records found
            </p>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
              Completed offerings and 80G tax receipts appear here automatically in real time.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 dark:border-slate-800 text-xs text-gray-500 dark:text-slate-400 uppercase tracking-wider font-semibold">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Purpose / Cause</th>
                  <th className="py-3 px-4">Branch</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">80G Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-800 font-medium">
                {filteredHistory.map((item) => {
                  const dateStr = new Date(item.createdAt).toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  });
                  const isCompleted = item.status === "COMPLETED";
                  const branchLabel =
                    typeof item.branch === "string"
                      ? item.branch
                      : item.branch?.name || item.branchName || "Main Church";
                  const receiptNum = item.receipt?.receiptNumber || item.receiptNumber;

                  return (
                    <tr key={item.id} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/40 transition">
                      <td className="py-3.5 px-4 text-gray-600 dark:text-slate-400 text-xs whitespace-nowrap">
                        {dateStr}
                      </td>
                      <td className="py-3.5 px-4 text-gray-900 dark:text-white font-bold">
                        <div>{item.purposeName || item.purpose}</div>
                        {receiptNum && (
                          <div className="text-[10px] font-mono text-gray-400">{receiptNum}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-gray-600 dark:text-slate-400 text-xs">
                        {branchLabel}
                      </td>
                      <td className="py-3.5 px-4 font-black text-gray-900 dark:text-white">
                        ₹{item.amount.toLocaleString("en-IN")}
                      </td>
                      <td className="py-3.5 px-4">
                        {isCompleted ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                            <CheckCircle2 className="w-3 h-3" /> Completed
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[11px] font-bold">
                            <Clock className="w-3 h-3" /> {item.status}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {isCompleted ? (
                          <a
                            href={item.receipt?.htmlUrl || `/api/donations/receipt/${item.id}?format=html`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/40 border border-violet-200 dark:border-violet-800 text-xs font-bold transition"
                          >
                            <Download className="w-3.5 h-3.5" /> PDF Receipt
                          </a>
                        ) : (
                          <span className="text-xs text-gray-400 font-normal">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </MemberErrorBoundary>
  );
}
