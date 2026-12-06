"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import PastorPageHeader from "@/components/pastor/layout/PastorPageHeader";
import {
  Heart,
  BookOpen,
  Clock,
  CheckCircle,
  Sparkles,
  Loader2,
  Send,
  AlertCircle,
} from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getPastorTranslation } from "@/lib/pastorTranslations";

interface PrayerRequestItem {
  id: string;
  userId: string;
  title: string;
  description: string;
  category: "HEALTH" | "FAMILY" | "FINANCIAL" | "SPIRITUAL" | "GUIDANCE" | "OTHER" | "THANKSGIVING";
  isAnonymous: boolean;
  status: "PENDING" | "PRAYING" | "ANSWERED";
  pastoralNote?: string | null;
  createdAt: string;
  user?: {
    id: string;
    name: string;
    email?: string | null;
    image?: string | null;
  };
}

const LOCALIZED_BIBLE_VERSES: Record<string, Record<string, string>> = {
  HEALTH: {
    en: "Heal me, Lord, and I will be healed; save me and I will be saved, for you are the one I praise. - Jeremiah 17:14",
    te: "యెహోవా, నన్ను స్వస్థపరచుము, అప్పుడు నేను స్వస్థత పొందుదును; నన్ను రక్షించుము, అప్పుడు నేను రక్షింపబడుదును. - యిర్మీయా 17:14",
    hi: "हे यहोवा, मुझे चंगा कर, तब मैं चंगा हो जाऊंगा; मुझे बचा, तब मैं बच जाऊंगा। - यिर्मयाह 17:14",
  },
  FAMILY: {
    en: "As for me and my household, we will serve the Lord. - Joshua 24:15",
    te: "నేనును నా ఇంటివారును యెహోవాను సేవించెదము. - యెహోషువ 24:15",
    hi: "परन्तु मैं तो अपने घराने समेत यहोवा ही की सेवा नित करता रहूंगा। - यहोशू 24:15",
  },
  FINANCIAL: {
    en: "And my God will meet all your needs according to the riches of his glory in Christ Jesus. - Philippians 4:19",
    te: "కాగా దేవుడు తన ఐశ్వర్యము చొప్పున క్రీస్తుయేసునందు మహిమలో మీ ప్రతి అవసరమును తీర్చును. - ఫిలిప్పీయులకు 4:19",
    hi: "मेरा परमेश्वर भी अपने उस धन के अनुसार जो महिमा सहित मसीह यीशु में है तुम्हारी हर एक घटी को पूरा करेगा। - फिलिप्पियों 4:19",
  },
  SPIRITUAL: {
    en: "Draw near to God, and he will draw near to you. - James 4:8",
    te: "దేవునియొద్దకు రండి, అప్పుడాయన మీయొద్దకు వచ్చును. - యాకోబు 4:8",
    hi: "परमेश्वर के निकट आओ, तो वह भी तुम्हारे निकट आएगा। - याकूब 4:8",
  },
  GUIDANCE: {
    en: "Trust in the Lord with all your heart and lean not on your own understanding. - Proverbs 3:5",
    te: "నీ స్వబుద్ధిని ఆధారము చేసికొనక నీ పూర్ణహృదయముతో యెహోవాయందు నమ్మకముంచుము. - సామెతలు 3:5",
    hi: "तू अपनी समझ का सहारा न लेना, वरन सम्पूर्ण मन से यहोवा पर भरोसा रखना। - नीतिवचन 3:5",
  },
  THANKSGIVING: {
    en: "Give thanks to the Lord, for he is good; his love endures forever. - Psalm 107:1",
    te: "యెహోవా దయాళుడు ఆయన కృప నిరంతరముండును, ఆయనకు కృతజ్ఞతాస్తుతులు చెల్లించుడి. - కీర్తనలు 107:1",
    hi: "यहोवा का धन्यवाद करो, क्योंकि वह भला है; उसकी करुणा सदा की है। - भजन संहिता 107:1",
  },
  OTHER: {
    en: "Do not be anxious about anything, but in every situation, by prayer and petition, present your requests to God. - Philippians 4:6",
    te: "దేనినిగూర్చియు చింతపడకుడి గాని ప్రతి విషయములోను ప్రార్థన విజ్ఞాపనములచేత మీ విన్నపములు దేవునికి తెలియజేయుడి. - ఫిలిప్పీయులకు 4:6",
    hi: "किसी भी बात की चिन्ता मत करो, परन्तु हर एक बात में तुम्हारे निवेदन प्रार्थना और बिनती के द्वारा परमेश्वर के सम्मुख उपस्थित किए जाएं। - फिलिप्पियों 4:6",
  },
};

class PrayerRequestsErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Unexpected error in Prayer Requests" };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 space-y-3">
          <h3 className="text-sm font-black">Prayer Workspace Recovered from Error</h3>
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

function PastorPrayerRequestsContent() {
  const { language } = useLanguage();
  const t = getPastorTranslation(language);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING" | "PRAYING" | "ANSWERED">("ALL");
  const [prayers, setPrayers] = useState<PrayerRequestItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"LIST" | "DETAILS">("LIST");
  const [pastoralReply, setPastoralReply] = useState("");
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchPrayers = useCallback(async (isBackground = false) => {
    if (!isBackground) setLoading(true);
    try {
      const res = await fetch("/api/pastor/prayer-requests", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load prayer requests");
      }
      const list: PrayerRequestItem[] = Array.isArray(data.prayers) ? data.prayers : [];
      setPrayers(list);
      setSelectedId((prev) => prev || list[0]?.id || null);
      setFetchError(null);
    } catch (err: any) {
      setFetchError(err?.message || "Unable to load prayer requests");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPrayers(false);
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchPrayers(true);
    }, 10_000);

    const handleFocus = () => {
      if (document.visibilityState === "visible") fetchPrayers(true);
    };
    window.addEventListener("focus", handleFocus);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchPrayers]);

  const handleManualRefresh = () => {
    if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
    setLoading(true);
    refreshDebounceRef.current = setTimeout(() => fetchPrayers(false), 500);
  };

  const handleStatusChange = async (id: string, nextStatus: "PENDING" | "PRAYING" | "ANSWERED") => {
    const previous = prayers;
    setPrayers((prev) => prev.map((p) => (p.id === id ? { ...p, status: nextStatus } : p)));

    try {
      const res = await fetch(`/api/pastor/prayer-requests/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error("Failed to update status");
      fetchPrayers(true);
    } catch {
      setPrayers(previous);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPrayer || !pastoralReply.trim()) return;
    setIsSendingReply(true);
    try {
      const res = await fetch(`/api/pastor/prayer-requests/${selectedPrayer.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pastoralNote: pastoralReply.trim() }),
      });
      if (res.ok) {
        setPrayers((prev) =>
          prev.map((p) =>
            p.id === selectedPrayer.id ? { ...p, pastoralNote: pastoralReply.trim() } : p
          )
        );
        setPastoralReply("");
      }
    } finally {
      setIsSendingReply(false);
    }
  };

  const filteredPrayers = prayers.filter((p) => {
    const matchesStatus = statusFilter === "ALL" || p.status === statusFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const selectedPrayer =
    filteredPrayers.find((p) => p.id === selectedId) || filteredPrayers[0] || null;

  const totalCount = prayers.length;
  const pendingCount = prayers.filter((p) => p.status === "PENDING").length;
  const prayingCount = prayers.filter((p) => p.status === "PRAYING").length;
  const answeredCount = prayers.filter((p) => p.status === "ANSWERED").length;

  const getSuggestedVerse = (category: string) => {
    const langKey = language === "te" || language === "hi" ? language : "en";
    return LOCALIZED_BIBLE_VERSES[category]?.[langKey] || LOCALIZED_BIBLE_VERSES.OTHER[langKey];
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <PastorPageHeader
        title={t.navPrayerRequests || "Prayer Requests"}
        subtitle="Intercede for members, track requests, and share testimonies."
        badge={`${pendingCount} PENDING`}
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search prayer requests..."
        onRefresh={handleManualRefresh}
      />

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-4 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black text-slate-400 uppercase">TOTAL</p>
            <p className="text-2xl font-black text-slate-900 dark:text-white">{totalCount}</p>
          </div>
          <Heart className="w-5 h-5 text-purple-500" />
        </div>
        <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-4 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black text-slate-400 uppercase">PENDING</p>
            <p className="text-2xl font-black text-amber-600">{pendingCount}</p>
          </div>
          <Clock className="w-5 h-5 text-amber-500" />
        </div>
        <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-4 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black text-slate-400 uppercase">PRAYING</p>
            <p className="text-2xl font-black text-indigo-600">{prayingCount}</p>
          </div>
          <Sparkles className="w-5 h-5 text-indigo-500" />
        </div>
        <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-4 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black text-slate-400 uppercase">ANSWERED</p>
            <p className="text-2xl font-black text-emerald-600">{answeredCount}</p>
          </div>
          <CheckCircle className="w-5 h-5 text-emerald-500" />
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex items-center gap-2 flex-wrap">
        {(["ALL", "PENDING", "PRAYING", "ANSWERED"] as const).map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setStatusFilter(status)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
              statusFilter === status
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-white/70 dark:bg-[#0E0F24]/70 text-slate-600 dark:text-gray-300 border border-slate-200/60 dark:border-white/10"
            }`}
          >
            {status === "ALL" ? "All Requests" : status}
          </button>
        ))}
      </div>

      {/* Mobile Tab Switcher */}
      <div className="flex lg:hidden rounded-xl bg-white/70 dark:bg-[#0E0F24]/70 p-1 border border-slate-200/60 dark:border-white/10">
        <button
          type="button"
          onClick={() => setMobileTab("LIST")}
          className={`flex-1 py-2 text-xs font-bold rounded-lg ${
            mobileTab === "LIST" ? "bg-indigo-600 text-white" : "text-slate-500"
          }`}
        >
          LIST ({filteredPrayers.length})
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("DETAILS")}
          className={`flex-1 py-2 text-xs font-bold rounded-lg ${
            mobileTab === "DETAILS" ? "bg-indigo-600 text-white" : "text-slate-500"
          }`}
        >
          DETAILS
        </button>
      </div>

      {fetchError ? (
        <div className="p-8 rounded-2xl bg-white/70 dark:bg-[#0E0F24]/70 border border-rose-200 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
          <p className="text-sm font-bold text-rose-600">{fetchError}</p>
          <button
            type="button"
            onClick={() => fetchPrayers(false)}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="p-12 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
          <p className="text-xs font-bold text-slate-400">Loading prayer requests...</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left List */}
          <div className={`lg:col-span-5 space-y-3 ${mobileTab === "DETAILS" ? "hidden lg:block" : ""}`}>
            {filteredPrayers.map((p) => {
              const isUrgent = p.status === "PENDING" && p.category === "HEALTH";
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(p.id);
                    setMobileTab("DETAILS");
                  }}
                  className={`w-full text-left p-4 rounded-2xl border transition-all bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl ${
                    selectedPrayer?.id === p.id
                      ? "border-indigo-500 ring-2 ring-indigo-500/20"
                      : "border-slate-200/60 dark:border-white/[0.06]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-gray-300">
                        {p.status}
                      </span>
                      {isUrgent && (
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-rose-50 text-rose-600 border border-rose-200">
                          URGENT
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400">
                      {new Date(p.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white line-clamp-1">{p.title}</h4>
                  <p className="text-xs text-slate-500 dark:text-gray-400 line-clamp-2 mt-1">{p.description}</p>
                  <div className="flex items-center justify-between mt-3 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                    <span>{p.category}</span>
                    <span className="text-slate-400">{p.isAnonymous ? "Anonymous Believer" : p.user?.name || "Member"}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Detail Panel */}
          <div className={`lg:col-span-7 ${mobileTab === "LIST" ? "hidden lg:block" : ""}`}>
            {selectedPrayer ? (
              <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-6 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-black uppercase text-indigo-600 dark:text-indigo-400">
                      {selectedPrayer.category}
                    </span>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white mt-0.5">
                      {selectedPrayer.title}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Submitted: {new Date(selectedPrayer.createdAt).toLocaleString()} •{" "}
                      {selectedPrayer.isAnonymous ? "Anonymous Believer" : selectedPrayer.user?.name || "Member"}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {(["PENDING", "PRAYING", "ANSWERED"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleStatusChange(selectedPrayer.id, st)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-colors ${
                          selectedPrayer.status === st
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white dark:bg-white/5 text-slate-600 dark:text-gray-300 border-slate-200 dark:border-white/10 hover:bg-slate-50"
                        }`}
                      >
                        {st === "PENDING" ? "Pending" : st === "PRAYING" ? "Praying" : "Answered"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-100 dark:border-white/5 text-sm text-slate-700 dark:text-gray-200">
                  {selectedPrayer.description}
                </div>

                <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-500/20 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-black text-indigo-700 dark:text-indigo-300">
                    <BookOpen className="w-4 h-4" />
                    <span>Suggested Intercession Scripture</span>
                  </div>
                  <p className="text-xs italic text-indigo-900 dark:text-indigo-200">
                    &ldquo;{getSuggestedVerse(selectedPrayer.category)}&rdquo;
                  </p>
                </div>

                {!selectedPrayer.isAnonymous && (
                  <form onSubmit={handleSendReply} className="space-y-2 pt-2 border-t border-slate-100 dark:border-white/5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-gray-300">
                      Send Pastoral Blessing / Scripture Reply
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={pastoralReply}
                        onChange={(e) => setPastoralReply(e.target.value)}
                        placeholder="Write a pastoral prayer or encouragement..."
                        className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="submit"
                        disabled={isSendingReply || !pastoralReply.trim()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              <div className="p-12 text-center text-xs font-bold text-slate-400">
                Select a prayer request to view details.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function PastorPrayerRequestsPage() {
  return (
    <PrayerRequestsErrorBoundary>
      <PastorPrayerRequestsContent />
    </PrayerRequestsErrorBoundary>
  );
}
