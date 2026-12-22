"use client";

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import dynamic from "next/dynamic";
import PastorPageHeader from "@/components/pastor/layout/PastorPageHeader";
import type { CreatedSermon } from "@/components/pastor/PublishSermonModal";

const PublishSermonModal = dynamic(
  () => import("@/components/pastor/PublishSermonModal"),
  { ssr: false }
);
import { Users, Play, Heart, Calendar, TrendingUp, RefreshCw, AlertCircle, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getPastorTranslation } from "@/lib/pastorTranslations";

interface SearchResultItem {
  id: string;
  type: "sermon" | "member_request" | "prayer_request" | "event";
  title: string;
  subtitle: string;
  href: string;
}

export default function PastorDashboardPage() {
  const router = useRouter();
  const { language } = useLanguage();
  const t = getPastorTranslation(language);

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchPopover, setShowSearchPopover] = useState(false);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);

  const [sermonsCount, setSermonsCount] = useState<number>(0);
  const [publishedSermonsCount, setPublishedSermonsCount] = useState<number>(0);
  const [memberRequestsCount, setMemberRequestsCount] = useState<number>(0);
  const [newMemberRequestsCount, setNewMemberRequestsCount] = useState<number>(0);
  const [prayerRequestsCount, setPrayerRequestsCount] = useState<number>(0);
  const [urgentPrayersCount, setUrgentPrayersCount] = useState<number>(0);
  const [eventsCount, setEventsCount] = useState<number>(0);
  const [recentSermons, setRecentSermons] = useState<CreatedSermon[]>([]);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [isPublishModalOpen, setIsPublishModalOpen] = useState<boolean>(false);

  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFetchAtRef = useRef<number>(0);

  const fetchSummary = useCallback(async (isBackground = false) => {
    const now = Date.now();
    if (isBackground && now - lastFetchAtRef.current < 15_000) {
      return;
    }
    lastFetchAtRef.current = now;
    if (!isBackground) {
      setIsRefreshing(true);
    }
    try {
      const res = await fetch("/api/pastor/dashboard/summary", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load dashboard metrics");
      }

      setSermonsCount(data.metrics.sermons.total);
      setPublishedSermonsCount(data.metrics.sermons.published);
      setMemberRequestsCount(data.metrics.memberRequests.total);
      setNewMemberRequestsCount(data.metrics.memberRequests.pending);
      setPrayerRequestsCount(data.metrics.prayerRequests.total);
      setUrgentPrayersCount(data.metrics.prayerRequests.urgent);
      setEventsCount(data.metrics.events.upcoming);
      setRecentSermons(Array.isArray(data.recentSermons) ? data.recentSermons : []);
      setLastSyncedAt(data.syncedAt ? new Date(data.syncedAt) : new Date());
      setFetchError(null);
    } catch (err: any) {
      setFetchError(err?.message || "Unable to sync dashboard");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  // Initial load + 60s visibility-aware polling + throttled window focus revalidation
  useEffect(() => {
    fetchSummary(false);

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchSummary(true);
      }
    }, 60_000);

    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        fetchSummary(true);
      }
    };

    window.addEventListener("focus", handleFocus);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchSummary]);

  // 500ms debounced manual refresh
  const handleManualRefresh = useCallback(() => {
    if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
    setIsRefreshing(true);
    refreshDebounceRef.current = setTimeout(() => {
      fetchSummary(false);
    }, 500);
  }, [fetchSummary]);

  // 250ms debounced searchQuery
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Global quick-jump search
  useEffect(() => {
    if (debouncedQuery.length < 2) {
      setSearchResults([]);
      setShowSearchPopover(false);
      setActiveSearchIndex(-1);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    setShowSearchPopover(true);

    fetch(`/api/pastor/search?q=${encodeURIComponent(debouncedQuery)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data.success) {
          setSearchResults(data.results || []);
          setActiveSearchIndex(-1);
        }
      })
      .catch(() => {
        if (!cancelled) setSearchResults([]);
      })
      .finally(() => {
        if (!cancelled) setIsSearching(false);
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedQuery]);

  // Keyboard navigation for search popover
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!showSearchPopover || searchResults.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveSearchIndex((prev) => (prev + 1) % searchResults.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveSearchIndex((prev) => (prev <= 0 ? searchResults.length - 1 : prev - 1));
    } else if (e.key === "Enter" && activeSearchIndex >= 0) {
      e.preventDefault();
      const target = searchResults[activeSearchIndex];
      if (target) {
        setShowSearchPopover(false);
        router.push(target.href);
      }
    } else if (e.key === "Escape") {
      setShowSearchPopover(false);
    }
  };

  // Filtered recentSermons
  const filteredRecentSermons = useMemo(() => {
    if (!debouncedQuery) return recentSermons;
    const q = debouncedQuery.toLowerCase();
    return recentSermons.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.scripture && s.scripture.toLowerCase().includes(q)) ||
        s.category.toLowerCase().includes(q)
    );
  }, [recentSermons, debouncedQuery]);

  // Optimistic UI update on sermon creation
  const handleSermonCreated = (newSermon: CreatedSermon) => {
    setRecentSermons((prev) => [newSermon, ...prev].slice(0, 3));
    setSermonsCount((prev) => prev + 1);
    if (newSermon.status === "Published") {
      setPublishedSermonsCount((prev) => prev + 1);
    }
    fetchSummary(true);
  };

  const stats = [
    {
      title: t.navSermons,
      value: sermonsCount.toString(),
      change: `${publishedSermonsCount} Published`,
      href: "/pastor/main/sermons",
      icon: Play,
      color: "text-violet-600 bg-violet-50 dark:bg-violet-950/30 border-violet-200 dark:border-violet-500/20",
    },
    {
      title: t.navMemberRequests,
      value: memberRequestsCount.toString(),
      change: `${newMemberRequestsCount} New / Pending`,
      href: "/pastor/main/member-requests",
      icon: Users,
      color: "text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/20",
    },
    {
      title: t.navPrayerRequests,
      value: prayerRequestsCount.toString(),
      change: `${urgentPrayersCount} Urgent / Pending`,
      href: "/pastor/main/prayer-requests",
      icon: Heart,
      color: "text-rose-600 bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/20",
    },
    {
      title: t.navEvents,
      value: eventsCount.toString(),
      change: t.next30Days,
      href: "/pastor/main/events",
      icon: Calendar,
      color: "text-blue-600 bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-500/20",
    },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="relative" onKeyDown={handleSearchKeyDown}>
        <PastorPageHeader
          title={t.overviewWorkspace}
          subtitle={t.dashboardSubtitle}
          badge={t.pastorPortal}
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t.searchRecords}
          primaryActionLabel={t.createSermon}
          onPrimaryAction={() => setIsPublishModalOpen(true)}
          onRefresh={handleManualRefresh}
        />

        {/* Last synced & live indicator */}
        <div className="flex items-center justify-end gap-2 mt-1.5 px-1 text-[10px] font-semibold text-slate-400 dark:text-gray-500">
          <RefreshCw className={`w-3 h-3 ${isRefreshing ? "animate-spin text-indigo-500" : ""}`} />
          <span>
            {lastSyncedAt
              ? `Last synced ${lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
              : "Syncing..."}
          </span>
        </div>

        {/* Global Quick-Jump Search Popover */}
        {showSearchPopover && (
          <div className="absolute left-0 right-0 top-full mt-2 z-40 max-w-xl rounded-2xl bg-white/95 dark:bg-[#0E0F24]/95 backdrop-blur-xl border border-slate-200/80 dark:border-white/10 shadow-xl p-2">
            {isSearching ? (
              <div className="p-3 text-xs font-semibold text-slate-400 flex items-center gap-2">
                <Search className="w-3.5 h-3.5 animate-pulse" />
                <span>Searching records...</span>
              </div>
            ) : searchResults.length === 0 ? (
              <div className="p-3 text-xs font-semibold text-slate-400 flex items-center justify-between">
                <span>No matching records found.</span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setShowSearchPopover(false);
                  }}
                  className="text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  Clear search
                </button>
              </div>
            ) : (
              <ul role="listbox" className="space-y-1 max-h-64 overflow-y-auto">
                {searchResults.map((item, idx) => (
                  <li key={`${item.type}-${item.id}`} role="option" aria-selected={idx === activeSearchIndex}>
                    <Link
                      href={item.href}
                      onClick={() => setShowSearchPopover(false)}
                      className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors ${
                        idx === activeSearchIndex
                          ? "bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300"
                          : "hover:bg-slate-50 dark:hover:bg-white/5 text-slate-700 dark:text-gray-200"
                      }`}
                    >
                      <div>
                        <p className="font-bold">{item.title}</p>
                        <p className="text-[10px] text-slate-400">{item.subtitle}</p>
                      </div>
                      <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-gray-300">
                        {item.type.replace("_", " ")}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Key Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((item) =>
          fetchError ? (
            <div
              key={item.title}
              className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-5 rounded-2xl border border-rose-200/80 dark:border-rose-500/20 shadow-sm flex flex-col justify-between"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">{item.title}</span>
                <AlertCircle className="w-4 h-4 text-rose-500" />
              </div>
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 mt-2">Sync failed</p>
              <button
                type="button"
                onClick={handleManualRefresh}
                className="mt-2 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline self-start"
              >
                Retry
              </button>
            </div>
          ) : (
            <Link key={item.title} href={item.href} className="group">
              <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-5 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] shadow-sm hover:shadow-md transition-all hover:-translate-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-slate-400 dark:text-gray-500 uppercase tracking-wider">{item.title}</span>
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${item.color} group-hover:scale-110 transition-transform`}>
                    <item.icon className="w-5 h-5" />
                  </div>
                </div>
                <h3 className="text-3xl font-black text-slate-900 dark:text-white mt-2">
                  {isLoading ? "..." : item.value}
                </h3>
                <p className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1">{item.change}</p>
              </div>
            </Link>
          )
        )}
      </div>

      {/* Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Sermons Card */}
        <div className="lg:col-span-2 bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-6 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/[0.04] pb-3">
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">{t.navSermons}</h3>
              <p className="text-[10px] text-slate-400 dark:text-gray-500 font-bold uppercase tracking-wider">{t.recentActivity}</p>
            </div>
            <Link href="/pastor/main/sermons" className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline">{t.viewAll}</Link>
          </div>
          <div className="space-y-3">
            {isLoading ? (
              <div className="p-4 text-center text-xs font-bold text-slate-400">Loading sermons...</div>
            ) : filteredRecentSermons.length === 0 ? (
              <div className="p-4 text-center text-xs font-bold text-slate-400 space-y-2">
                <p>{t.noSermonsFound || "No sermons found"}</p>
                {debouncedQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Clear search
                  </button>
                )}
              </div>
            ) : (
              filteredRecentSermons.map((s, idx) => (
                <div key={s.id || idx} className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200/60 dark:border-white/5 flex items-center justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">{s.title}</h4>
                    <p className="text-[10px] text-slate-500 dark:text-gray-400">{s.scripture || t.scriptureRef} • {s.category || t.sundayWorship} • {s.duration || "40:00"}</p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20">{s.status || t.published}</span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Quick Pastoral Tools Card */}
        <div className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-6 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] shadow-sm space-y-4">
          <div className="border-b border-slate-100 dark:border-white/[0.04] pb-3">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">{t.quickActionsTitle}</h3>
            <p className="text-[10px] text-slate-400 dark:text-gray-500 font-bold uppercase tracking-wider">{t.dashboardSubtitle}</p>
          </div>
          <div className="space-y-2">
            <Link href="/pastor/main/member-requests" className="w-full p-3 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-500/10 text-indigo-600 dark:text-indigo-400 text-xs font-bold flex items-center justify-between hover:bg-indigo-100/50 transition-colors">
              <span>{t.navMemberRequests}</span>
              <Users className="w-4 h-4" />
            </Link>
            <Link href="/pastor/main/prayer-requests" className="w-full p-3 rounded-xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-between hover:bg-rose-100/50 transition-colors">
              <span>{t.viewPrayers}</span>
              <Heart className="w-4 h-4" />
            </Link>
            <Link href="/pastor/reports/attendance" className="w-full p-3 rounded-xl bg-purple-50/50 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-500/10 text-purple-600 dark:text-purple-400 text-xs font-bold flex items-center justify-between hover:bg-purple-100/50 transition-colors">
              <span>{t.navAttendanceReports}</span>
              <TrendingUp className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>

      <PublishSermonModal
        isOpen={isPublishModalOpen}
        onClose={() => setIsPublishModalOpen(false)}
        onCreated={handleSermonCreated}
      />
    </div>
  );
}
