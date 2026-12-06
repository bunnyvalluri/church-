"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import PastorPageHeader from "@/components/pastor/layout/PastorPageHeader";
import { MessageSquare, Send, Loader2, AlertCircle } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getPastorTranslation } from "@/lib/pastorTranslations";

interface PastoralReplyItem {
  id: string;
  senderRole: string;
  body: string;
  createdAt: string;
}

interface PastoralInquiryItem {
  id: string;
  ticketCode: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  unreadByPastor: boolean;
  lastMessageAt: string;
  replies: PastoralReplyItem[];
}

class MessagesErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Unexpected error in Pastoral Messages" };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 space-y-3">
          <h3 className="text-sm font-black">Pastoral Inbox Recovered from Error</h3>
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

function PastorMessagesContent() {
  const { language } = useLanguage();
  const t = getPastorTranslation(language);

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "OPEN" | "IN_PROGRESS" | "RESOLVED">("ALL");

  const [inquiries, setInquiries] = useState<PastoralInquiryItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"INBOX" | "THREAD">("INBOX");

  const [replyBody, setReplyBody] = useState("");
  const [replyStatus, setReplyStatus] = useState<"OPEN" | "IN_PROGRESS" | "RESOLVED">("IN_PROGRESS");
  const [isSending, setIsSending] = useState(false);

  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchInquiries = useCallback(
    async (isBackground = false) => {
      if (!isBackground) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (debouncedQuery) params.set("q", debouncedQuery);
        if (statusFilter !== "ALL") params.set("status", statusFilter);

        const res = await fetch(`/api/pastor/messages?${params.toString()}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to load messages");
        }
        const list: PastoralInquiryItem[] = Array.isArray(data.inquiries) ? data.inquiries : [];
        setInquiries(list);
        setUnreadCount(typeof data.unreadCount === "number" ? data.unreadCount : 0);
        setSelectedId((prev) => prev || list[0]?.id || null);
        setFetchError(null);
      } catch (err: any) {
        setFetchError(err?.message || "Unable to load messages");
      } finally {
        setLoading(false);
      }
    },
    [debouncedQuery, statusFilter]
  );

  useEffect(() => {
    fetchInquiries(false);
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchInquiries(true);
    }, 8_000);

    const handleFocus = () => {
      if (document.visibilityState === "visible") fetchInquiries(true);
    };
    window.addEventListener("focus", handleFocus);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchInquiries]);

  const handleManualRefresh = () => {
    if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
    setLoading(true);
    refreshDebounceRef.current = setTimeout(() => fetchInquiries(false), 500);
  };

  const handleSelectInquiry = async (inq: PastoralInquiryItem) => {
    setSelectedId(inq.id);
    setMobileTab("THREAD");
    if (inq.unreadByPastor) {
      setInquiries((prev) =>
        prev.map((item) => (item.id === inq.id ? { ...item, unreadByPastor: false } : item))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      fetch(`/api/pastor/messages/${inq.id}/read`, { method: "PATCH" }).catch(() => {});
    }
  };

  const selectedInquiry = inquiries.find((i) => i.id === selectedId) || inquiries[0] || null;

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInquiry || !replyBody.trim()) return;
    setIsSending(true);
    const text = replyBody.trim();
    setReplyBody("");

    try {
      const res = await fetch(`/api/pastor/messages/${selectedInquiry.id}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text, status: replyStatus }),
      });
      if (!res.ok) throw new Error("Failed to send reply");
      fetchInquiries(true);
    } catch {
      setReplyBody(text);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <PastorPageHeader
        title={t.messagesTitle || "Pastoral Messages & Helpline Inquiries"}
        subtitle={t.messagesSubtitle || "Direct communication inbox for church member inquiries, pastoral counseling, and guidance messages"}
        badge={unreadCount > 0 ? `${unreadCount} UNREAD` : t.messagesBadge || "INQUIRIES INBOX"}
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={t.messagesPlaceholder || "Search pastoral messages..."}
        onRefresh={handleManualRefresh}
      />

      {/* Status Filter Tabs */}
      <div className="flex items-center gap-2 flex-wrap">
        {(["ALL", "OPEN", "IN_PROGRESS", "RESOLVED"] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
              statusFilter === st
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-white/70 dark:bg-[#0E0F24]/70 text-slate-600 dark:text-gray-300 border border-slate-200/60 dark:border-white/10"
            }`}
          >
            {st === "ALL" ? "All" : st.replace("_", " ")}
          </button>
        ))}
      </div>

      {fetchError ? (
        <div className="p-8 rounded-2xl bg-white/70 dark:bg-[#0E0F24]/70 border border-rose-200 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
          <p className="text-sm font-bold text-rose-600">{fetchError}</p>
          <button
            type="button"
            onClick={() => fetchInquiries(false)}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="p-12 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
          <p className="text-xs font-bold text-slate-400">Loading pastoral inbox...</p>
        </div>
      ) : inquiries.length === 0 ? (
        <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-8 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] shadow-sm space-y-4 text-center">
          <MessageSquare className="w-10 h-10 text-slate-300 dark:text-gray-600 mx-auto" />
          <p className="text-xs text-slate-500 dark:text-gray-400 font-medium">
            {t.noMessagesText || "Pastoral inbox messages and counseling tickets appear here."}
          </p>
        </div>
      ) : (
        <>
          <div className="flex lg:hidden rounded-xl bg-white/70 dark:bg-[#0E0F24]/70 p-1 border border-slate-200/60 dark:border-white/10">
            <button
              type="button"
              onClick={() => setMobileTab("INBOX")}
              className={`flex-1 py-2 text-xs font-bold rounded-lg ${
                mobileTab === "INBOX" ? "bg-indigo-600 text-white" : "text-slate-500"
              }`}
            >
              INBOX ({inquiries.length})
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("THREAD")}
              className={`flex-1 py-2 text-xs font-bold rounded-lg ${
                mobileTab === "THREAD" ? "bg-indigo-600 text-white" : "text-slate-500"
              }`}
            >
              THREAD
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className={`lg:col-span-5 space-y-3 ${mobileTab === "THREAD" ? "hidden lg:block" : ""}`}>
              {inquiries.map((inq) => (
                <button
                  key={inq.id}
                  type="button"
                  onClick={() => handleSelectInquiry(inq)}
                  className={`w-full text-left p-4 rounded-2xl border transition-all bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl ${
                    selectedInquiry?.id === inq.id
                      ? "border-indigo-500 ring-2 ring-indigo-500/20"
                      : "border-slate-200/60 dark:border-white/[0.06]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[10px] font-black text-indigo-600 dark:text-indigo-400">
                      {inq.ticketCode}
                    </span>
                    <span className="text-[10px] font-bold text-slate-400">{inq.status}</span>
                  </div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white line-clamp-1">
                    {inq.subject}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">{inq.senderName}</p>
                </button>
              ))}
            </div>

            <div className={`lg:col-span-7 ${mobileTab === "INBOX" ? "hidden lg:block" : ""}`}>
              {selectedInquiry && (
                <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-6 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] space-y-4">
                  <div className="border-b border-slate-100 dark:border-white/10 pb-3">
                    <span className="text-[10px] font-black text-indigo-600">{selectedInquiry.ticketCode}</span>
                    <h3 className="text-base font-black text-slate-900 dark:text-white">
                      {selectedInquiry.subject}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {selectedInquiry.senderName} • {selectedInquiry.senderEmail}
                    </p>
                  </div>

                  <div className="space-y-3 max-h-80 overflow-y-auto">
                    {selectedInquiry.replies.map((r) => (
                      <div
                        key={r.id}
                        className={`p-3 rounded-xl text-xs ${
                          r.senderRole === "PASTOR"
                            ? "bg-indigo-50 dark:bg-indigo-950/30 text-indigo-900 dark:text-indigo-100 ml-6"
                            : "bg-slate-50 dark:bg-white/5 text-slate-700 dark:text-gray-200 mr-6"
                        }`}
                      >
                        <p className="font-bold text-[10px] mb-1 opacity-70">{r.senderRole}</p>
                        <p>{r.body}</p>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleSendReply} className="space-y-2 pt-2 border-t border-slate-100 dark:border-white/10">
                    <div className="flex gap-2">
                      <select
                        value={replyStatus}
                        onChange={(e) => setReplyStatus(e.target.value as any)}
                        className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs font-bold"
                      >
                        <option value="OPEN">OPEN</option>
                        <option value="IN_PROGRESS">IN PROGRESS</option>
                        <option value="RESOLVED">RESOLVED</option>
                      </select>
                      <input
                        type="text"
                        value={replyBody}
                        onChange={(e) => setReplyBody(e.target.value)}
                        placeholder="Write a pastoral reply..."
                        className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={isSending || !replyBody.trim()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function PastorMessagesPage() {
  return (
    <MessagesErrorBoundary>
      <PastorMessagesContent />
    </MessagesErrorBoundary>
  );
}
