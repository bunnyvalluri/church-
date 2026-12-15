"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Plus,
  Search,
  IndianRupee,
  TrendingUp,
  TrendingDown,
  ShieldCheck,
  Pencil,
  Trash2,
  X,
  Loader2,
  AlertCircle,
} from "lucide-react";

type EntryType =
  | "TITHE_OFFERING"
  | "PROJECT_DONATION"
  | "MINISTRY_EXPENSE"
  | "NGO_DISBURSEMENT"
  | "UTILITY_OPERATIONS";
type Direction = "CREDIT" | "DEBIT";
type FundCategory =
  | "GENERAL_TITHES"
  | "BUILDING_FUND"
  | "NGO_OUTREACH"
  | "MISSIONS_EVANGELISM"
  | "YOUTH_SUNDAY_SCHOOL"
  | "ADMIN_UTILITIES";
type PaymentMethod = "UPI" | "RAZORPAY" | "BANK_TRANSFER" | "CASH" | "CHEQUE";

interface FinancialLedgerEntry {
  id: string;
  transactionDate: string;
  entryType: EntryType;
  direction: Direction;
  fundCategory: FundCategory;
  amountInr: number;
  paymentMethod: PaymentMethod;
  upiRefOrTxId?: string | null;
  partyName: string;
  panNumber?: string | null;
  is80GEligible: boolean;
  receiptNumber?: string | null;
  notes?: string | null;
  updatedAt: string;
}

const FUND_LABELS: Record<FundCategory, string> = {
  GENERAL_TITHES: "General Tithes",
  BUILDING_FUND: "Building Fund",
  NGO_OUTREACH: "NGO Outreach",
  MISSIONS_EVANGELISM: "Missions & Evangelism",
  YOUTH_SUNDAY_SCHOOL: "Youth & Sunday School",
  ADMIN_UTILITIES: "Admin & Utilities",
};

const ENTRY_LABELS: Record<EntryType, string> = {
  TITHE_OFFERING: "Tithe / Offering",
  PROJECT_DONATION: "Project Donation",
  MINISTRY_EXPENSE: "Ministry Expense",
  NGO_DISBURSEMENT: "NGO Disbursement",
  UTILITY_OPERATIONS: "Utility / Operations",
};

export default function PastorFinanceReportsPage() {
  const [entries, setEntries] = useState<FinancialLedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "INCOME" | "EXPENSE" | "80G">("ALL");
  const [fundFilter, setFundFilter] = useState<string>("ALL");
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [showModal, setShowModal] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FinancialLedgerEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FinancialLedgerEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form
  const [transactionDate, setTransactionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [entryType, setEntryType] = useState<EntryType>("TITHE_OFFERING");
  const [direction, setDirection] = useState<Direction>("CREDIT");
  const [fundCategory, setFundCategory] = useState<FundCategory>("GENERAL_TITHES");
  const [amountInr, setAmountInr] = useState<number>(1000);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("UPI");
  const [upiRefOrTxId, setUpiRefOrTxId] = useState("");
  const [partyName, setPartyName] = useState("");
  const [panNumber, setPanNumber] = useState("");
  const [is80GEligible, setIs80GEligible] = useState(false);
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchEntries = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/reports/finance", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.entries)) {
        setEntries(data.entries);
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
    fetchEntries();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchEntries();
    }, 10_000);

    const handleFocus = () => fetchEntries();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchEntries();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (typeFilter === "INCOME" && e.direction !== "CREDIT") return false;
      if (typeFilter === "EXPENSE" && e.direction !== "DEBIT") return false;
      if (typeFilter === "80G" && !e.is80GEligible) return false;
      if (fundFilter !== "ALL" && e.fundCategory !== fundFilter) return false;
      if (!q) return true;
      return (
        e.partyName.toLowerCase().includes(q) ||
        (e.upiRefOrTxId || "").toLowerCase().includes(q) ||
        (e.receiptNumber || "").toLowerCase().includes(q) ||
        FUND_LABELS[e.fundCategory].toLowerCase().includes(q)
      );
    });
  }, [entries, typeFilter, fundFilter, searchQuery]);

  const kpis = useMemo(() => {
    let credits = 0;
    let debits = 0;
    let tax80GTotal = 0;
    let tax80GCount = 0;

    filteredEntries.forEach((e) => {
      if (e.direction === "CREDIT") credits += e.amountInr;
      else debits += e.amountInr;

      if (e.is80GEligible) {
        tax80GTotal += e.amountInr;
        tax80GCount += 1;
      }
    });

    return {
      credits,
      debits,
      netSurplus: credits - debits,
      tax80GTotal,
      tax80GCount,
    };
  }, [filteredEntries]);

  const fundBreakdown = useMemo(() => {
    const totalCredits = Math.max(1, kpis.credits);
    return (Object.keys(FUND_LABELS) as FundCategory[]).map((fc) => {
      const sum = filteredEntries
        .filter((e) => e.fundCategory === fc && e.direction === "CREDIT")
        .reduce((acc, e) => acc + e.amountInr, 0);
      return {
        key: fc,
        label: FUND_LABELS[fc],
        amount: sum,
        pct: Math.round((sum / totalCredits) * 100),
      };
    });
  }, [filteredEntries, kpis.credits]);

  const handleExportCsv = () => {
    const headers = [
      "Date",
      "Direction",
      "Entry Type",
      "Fund Category",
      "Donor / Vendor",
      "Payment Mode",
      "UPI / TX Ref",
      "Amount (INR)",
      "80G Eligible",
      "Receipt Number",
    ];
    const rows = filteredEntries.map((e) => [
      new Date(e.transactionDate).toISOString().slice(0, 10),
      e.direction,
      ENTRY_LABELS[e.entryType],
      FUND_LABELS[e.fundCategory],
      `"${e.partyName.replace(/"/g, '""')}"`,
      e.paymentMethod,
      e.upiRefOrTxId || "—",
      e.amountInr,
      e.is80GEligible ? "YES" : "NO",
      e.receiptNumber || "—",
    ]);

    const csv = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kcm-financial-audit-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filteredEntries.length} ledger entry(ies) to CSV.`);
  };

  const openCreateModal = () => {
    setEditingEntry(null);
    setTransactionDate(new Date().toISOString().slice(0, 10));
    setEntryType("TITHE_OFFERING");
    setDirection("CREDIT");
    setFundCategory("GENERAL_TITHES");
    setAmountInr(1000);
    setPaymentMethod("UPI");
    setUpiRefOrTxId("");
    setPartyName("");
    setPanNumber("");
    setIs80GEligible(false);
    setNotes("");
    setFormError(null);
    setShowModal(true);
  };

  const openEditModal = (e: FinancialLedgerEntry) => {
    setEditingEntry(e);
    setAmountInr(e.amountInr);
    setPartyName(e.partyName);
    setIs80GEligible(e.is80GEligible);
    setNotes(e.notes || "");
    setFormError(null);
    setShowModal(true);
  };

  const handleSave = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const url = editingEntry
        ? `/api/pastor/reports/finance/${editingEntry.id}`
        : "/api/pastor/reports/finance";
      const method = editingEntry ? "PATCH" : "POST";

      const payload = editingEntry
        ? {
            amountInr: Number(amountInr) || 1,
            partyName,
            is80GEligible,
            notes,
            updatedAt: editingEntry.updatedAt,
          }
        : {
            transactionDate,
            entryType,
            direction,
            fundCategory,
            amountInr: Number(amountInr) || 1,
            paymentMethod,
            upiRefOrTxId,
            partyName,
            panNumber,
            is80GEligible,
            notes,
          };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Failed to save financial entry.");
        return;
      }

      setShowModal(false);
      showToast(editingEntry ? "Ledger entry updated." : "Financial entry recorded.");
      await fetchEntries();
    } catch {
      setFormError("Network error while saving entry.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/pastor/reports/finance/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: deleteTarget.updatedAt }),
      });
      if (res.ok) {
        showToast("Ledger entry deleted.");
        await fetchEntries();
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
                Ministry Financial Audit &amp; Giving Reports
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
                AUDIT LEDGER
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Monthly tithes vs expenses, project fund distribution, UPI ledger exports, and tax summaries
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.03] hover:bg-slate-50 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
            >
              <Download className="w-4 h-4 text-indigo-600" />
              <span>Export</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Record Entry</span>
            </button>
          </div>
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

          <div className="flex flex-wrap items-center gap-2">
            {(["ALL", "INCOME", "EXPENSE", "80G"] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTypeFilter(tf)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                  typeFilter === tf
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300"
                }`}
              >
                {tf === "ALL" ? "All" : tf === "INCOME" ? "Tithes & Income" : tf === "EXPENSE" ? "Expenses" : "80G Eligible"}
              </button>
            ))}

            <select
              value={fundFilter}
              onChange={(e) => setFundFilter(e.target.value)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            >
              <option value="ALL">All Funds</option>
              {(Object.keys(FUND_LABELS) as FundCategory[]).map((fc) => (
                <option key={fc} value={fc}>
                  {FUND_LABELS[fc]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 4-Card Financial KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Monthly Tithes &amp; Giving
            </p>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-emerald-600 mt-2">
            ₹{kpis.credits.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Total CREDIT inflows</p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Ministry Expenses
            </p>
            <TrendingDown className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-extrabold text-rose-600 mt-2">
            ₹{kpis.debits.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Total DEBIT outflows</p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Net Surplus / Reserve
            </p>
            <IndianRupee className="w-4 h-4 text-indigo-600" />
          </div>
          <p
            className={`text-2xl font-extrabold mt-2 ${
              kpis.netSurplus >= 0 ? "text-emerald-600" : "text-rose-600"
            }`}
          >
            ₹{kpis.netSurplus.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Credits − Debits</p>
        </div>

        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              80G Tax-Exempt Summary
            </p>
            <ShieldCheck className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            ₹{kpis.tax80GTotal.toLocaleString()}
          </p>
          <p className="text-[11px] text-indigo-600 font-semibold mt-1">
            {kpis.tax80GCount} tax receipt(s)
          </p>
        </div>
      </div>

      {/* Project & Fund Distribution Breakdown */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
          Project &amp; Fund Distribution Breakdown
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {fundBreakdown.map((fb) => (
            <button
              key={fb.key}
              type="button"
              onClick={() => setFundFilter(fb.key === fundFilter ? "ALL" : fb.key)}
              className="text-left p-3 rounded-xl bg-slate-50 dark:bg-white/[0.02] hover:bg-slate-100/70 space-y-1.5"
            >
              <div className="flex justify-between text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">{fb.label}</span>
                <span className="font-bold text-indigo-600">
                  ₹{fb.amount.toLocaleString()} ({fb.pct}%)
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200/70 dark:bg-white/[0.06] overflow-hidden">
                <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${fb.pct}%` }} />
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* UPI & Audit Ledger Table / Mobile Cards / Empty State */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading financial ledger...</div>
        ) : filteredEntries.length === 0 ? (
          <div className="min-h-[220px] flex flex-col items-center justify-center p-6 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No financial ledger entries recorded yet.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Record First Ledger Entry</span>
            </button>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-white/[0.06] text-[10px] font-bold tracking-wider uppercase text-slate-400">
                    <th className="py-3.5 px-5">Date</th>
                    <th className="py-3.5 px-4">TX / UPI Ref</th>
                    <th className="py-3.5 px-4">Fund &amp; Type</th>
                    <th className="py-3.5 px-4">Donor / Vendor</th>
                    <th className="py-3.5 px-4">Mode</th>
                    <th className="py-3.5 px-4">Amount (₹)</th>
                    <th className="py-3.5 px-4">Tax / 80G</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                  {filteredEntries.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3.5 px-5 text-slate-500">
                        {new Date(e.transactionDate).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                        {e.upiRefOrTxId || "—"}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {FUND_LABELS[e.fundCategory]}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white">
                        {e.partyName}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">{e.paymentMethod}</td>
                      <td
                        className={`py-3.5 px-4 font-bold ${
                          e.direction === "CREDIT" ? "text-emerald-600" : "text-rose-600"
                        }`}
                      >
                        {e.direction === "CREDIT" ? "+" : "-"}₹{e.amountInr.toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4">
                        {e.is80GEligible ? (
                          <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 text-[10px] font-bold">
                            {e.receiptNumber || "80G"}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button type="button" onClick={() => openEditModal(e)} className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600">
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button type="button" onClick={() => setDeleteTarget(e)} className="p-1.5 rounded-lg text-slate-400 hover:text-red-600">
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
              {filteredEntries.map((e) => (
                <div key={e.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{e.partyName}</p>
                      <p className="text-slate-500">{FUND_LABELS[e.fundCategory]} • {e.paymentMethod}</p>
                    </div>
                    <span
                      className={`font-bold ${
                        e.direction === "CREDIT" ? "text-emerald-600" : "text-rose-600"
                      }`}
                    >
                      {e.direction === "CREDIT" ? "+" : "-"}₹{e.amountInr.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-1 text-slate-400">
                    <span>{new Date(e.transactionDate).toLocaleDateString()}</span>
                    <div className="flex gap-3">
                      <button type="button" onClick={() => openEditModal(e)} className="text-indigo-600 font-semibold">
                        Edit
                      </button>
                      <button type="button" onClick={() => setDeleteTarget(e)} className="text-red-500 font-semibold">
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Record / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingEntry ? "Edit Financial Entry" : "Record Financial Entry"}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {!editingEntry && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="date"
                  value={transactionDate}
                  onChange={(e) => setTransactionDate(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                  required
                />
                <select
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as Direction)}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                >
                  <option value="CREDIT">Credit (+ Inflow)</option>
                  <option value="DEBIT">Debit (- Expense)</option>
                </select>
                <select
                  value={fundCategory}
                  onChange={(e) => setFundCategory(e.target.value as FundCategory)}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                >
                  {(Object.keys(FUND_LABELS) as FundCategory[]).map((fc) => (
                    <option key={fc} value={fc}>
                      {FUND_LABELS[fc]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                placeholder="Donor or Vendor Name"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
              <input
                type="number"
                min={1}
                value={amountInr}
                onChange={(e) => setAmountInr(parseInt(e.target.value, 10) || 1)}
                placeholder="Amount (₹ INR)"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
            </div>

            {!editingEntry && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                >
                  <option value="UPI">UPI</option>
                  <option value="RAZORPAY">Razorpay</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CASH">Cash</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
                <input
                  type="text"
                  value={upiRefOrTxId}
                  onChange={(e) => setUpiRefOrTxId(e.target.value)}
                  placeholder="UPI / TX Ref ID (optional)"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                />
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={is80GEligible}
                onChange={(e) => setIs80GEligible(e.target.checked)}
                className="rounded"
              />
              <span>80G Tax-Exempt Eligible</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{editingEntry ? "Save Changes" : "Record Entry"}</span>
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
              Delete Financial Entry?
            </h3>
            <p className="text-xs text-slate-500 mt-2">
              Are you sure you want to delete the ₹{deleteTarget.amountInr.toLocaleString()} entry for{" "}
              <span className="font-semibold">{deleteTarget.partyName}</span>?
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
