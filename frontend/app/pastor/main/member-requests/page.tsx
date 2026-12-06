"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import PastorPageHeader from "@/components/pastor/layout/PastorPageHeader";
import { CheckCircle, Clock, Mail, Phone, Loader2, AlertCircle } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getPastorTranslation } from "@/lib/pastorTranslations";

interface MemberRequestItem {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  type: string;
  time: string;
  status: string;
  createdAt: string;
}

class MemberRequestsErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Unexpected error in Member Requests" };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 space-y-3">
          <h3 className="text-sm font-black">Member Requests Recovered from Error</h3>
          <p className="text-xs">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: "" })}
            className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function PastorMemberRequestsContent() {
  const { language } = useLanguage();
  const t = getPastorTranslation(language);

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [requests, setRequests] = useState<MemberRequestItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchRequests = useCallback(
    async (isBackground = false) => {
      if (!isBackground) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (debouncedQuery) params.set("q", debouncedQuery);
        params.set("limit", "50");

        const res = await fetch(`/api/pastor/member-requests?${params.toString()}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to load member requests");
        }

        setRequests(Array.isArray(data.requests) ? data.requests : []);
        setPendingCount(typeof data.pendingCount === "number" ? data.pendingCount : 0);
        setFetchError(null);
      } catch (err: any) {
        setFetchError(err?.message || "Unable to load member requests");
      } finally {
        setLoading(false);
      }
    },
    [debouncedQuery]
  );

  useEffect(() => {
    fetchRequests(false);
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchRequests(true);
      }
    }, 10_000);

    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        fetchRequests(true);
      }
    };
    window.addEventListener("focus", handleFocus);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchRequests]);

  const handleManualRefresh = () => {
    if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
    setLoading(true);
    refreshDebounceRef.current = setTimeout(() => {
      fetchRequests(false);
    }, 500);
  };

  const handleApprove = async (id: string) => {
    const previous = requests;
    setRequests((prev) => prev.map((r) => (r.id === id ? { ...r, status: "Approved" } : r)));
    setPendingCount((c) => Math.max(0, c - 1));

    try {
      const res = await fetch(`/api/pastor/member-requests/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "Approved" }),
      });
      if (!res.ok) throw new Error("Failed to approve request");
      fetchRequests(true);
    } catch {
      setRequests(previous);
      fetchRequests(true);
    }
  };

  const handleExport = () => {
    const params = new URLSearchParams();
    if (debouncedQuery) params.set("q", debouncedQuery);
    window.location.href = `/api/pastor/member-requests/export?${params.toString()}`;
  };

  const getTypeLabel = (type: string) => {
    if (type === "Membership Application") return t.typeMembershipApp || type;
    if (type === "Baptism Request") return t.typeBaptismReq || type;
    if (type === "Transfer Certificate") return t.typeTransferCert || type;
    return type;
  };

  const getStatusLabel = (status: string) => {
    if (status === "Approved") return t.approved || status;
    if (status === "Pending" || status === "New") return t.pending || "Pending";
    return status;
  };

  const isPending = (status: string) => status === "Pending" || status === "New";

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <PastorPageHeader
        title={t.memberRequestsTitle || "Member Applications & Transfer Requests"}
        subtitle={t.memberRequestsSubtitle || "Review, approve, and assign pastoral follow-ups for new believer registrations and membership transfers"}
        badge={`${pendingCount} ${t.pendingBadge || "Pending"}`}
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        onRefresh={handleManualRefresh}
        onExport={handleExport}
      />

      <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl rounded-2xl border border-slate-200/60 dark:border-white/[0.06] shadow-sm overflow-hidden">
        {fetchError ? (
          <div className="p-8 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
            <p className="text-sm font-bold text-rose-600 dark:text-rose-400">{fetchError}</p>
            <button
              type="button"
              onClick={() => fetchRequests(false)}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700"
            >
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
            <p className="text-xs font-bold text-slate-400">Loading member requests...</p>
          </div>
        ) : requests.length === 0 ? (
          <div className="p-12 text-center text-xs font-bold text-slate-400">
            No member requests found.
          </div>
        ) : (
          <>
            {/* Mobile Card View (< md) */}
            <div className="block md:hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
              {requests.map((r) => (
                <div key={r.id} className="p-4 space-y-3.5 hover:bg-slate-50/50 dark:hover:bg-white/[0.02] transition-colors">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-black flex items-center justify-center text-sm shadow-md shrink-0">
                        {r.name.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-slate-900 dark:text-white truncate">{r.name}</h3>
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-500/20 mt-1">
                          {getTypeLabel(r.type)}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border shrink-0 ${
                        r.status === "Approved"
                          ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/20"
                          : "bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-400 border-amber-200 dark:border-amber-500/20"
                      }`}
                    >
                      {getStatusLabel(r.status)}
                    </span>
                  </div>

                  <div className="bg-slate-50/80 dark:bg-white/[0.02] rounded-xl p-3 space-y-1.5 border border-slate-100 dark:border-white/[0.04]">
                    <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-gray-300">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{r.email}</span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-600 dark:text-gray-300">
                      <span className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{r.phone || "N/A"}</span>
                      </span>
                      <span className="flex items-center gap-1 text-[10px] text-slate-400">
                        <Clock className="w-3 h-3" />
                        {r.time || new Date(r.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    {isPending(r.status) ? (
                      <button
                        type="button"
                        onClick={() => handleApprove(r.id)}
                        className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle className="w-4 h-4" />
                        <span>{t.approveApplication || "Approve Application"}</span>
                      </button>
                    ) : (
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5 py-1">
                        <CheckCircle className="w-4 h-4" />
                        <span>{t.approved || "Approved"}</span>
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table View (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-white/[0.04] bg-slate-50/50 dark:bg-white/[0.01]">
                    <th className="p-4 text-[10px] font-black text-slate-400 dark:text-gray-500 uppercase tracking-wider">Applicant Name</th>
                    <th className="p-4 text-[10px] font-black text-slate-400 dark:text-gray-500 uppercase tracking-wider">Request Type</th>
                    <th className="p-4 text-[10px] font-black text-slate-400 dark:text-gray-500 uppercase tracking-wider">Submission Date</th>
                    <th className="p-4 text-[10px] font-black text-slate-400 dark:text-gray-500 uppercase tracking-wider">Status</th>
                    <th className="p-4 text-[10px] font-black text-slate-400 dark:text-gray-500 uppercase tracking-wider text-right">Pastoral Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04]">
                  {requests.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02] transition-colors">
                      <td className="p-4">
                        <p className="text-xs font-bold text-slate-900 dark:text-white">{r.name}</p>
                        <p className="text-[10px] text-slate-400">{r.email} • {r.phone || "N/A"}</p>
                      </td>
                      <td className="p-4">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-500/20">
                          {getTypeLabel(r.type)}
                        </span>
                      </td>
                      <td className="p-4 text-xs text-slate-500 dark:text-gray-400">
                        {r.time || new Date(r.createdAt).toLocaleDateString()}
                      </td>
                      <td className="p-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                            r.status === "Approved"
                              ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/20"
                              : "bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-400 border-amber-200 dark:border-amber-500/20"
                          }`}
                        >
                          {getStatusLabel(r.status)}
                        </span>
                      </td>
                      <td className="p-4 text-right">
                        {isPending(r.status) ? (
                          <button
                            type="button"
                            onClick={() => handleApprove(r.id)}
                            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors shadow-sm"
                          >
                            Approve
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle className="w-3.5 h-3.5" />
                            Approved
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function PastorMemberRequestsPage() {
  return (
    <MemberRequestsErrorBoundary>
      <PastorMemberRequestsContent />
    </MemberRequestsErrorBoundary>
  );
}
