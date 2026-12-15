"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, Plus, Search, Loader2, AlertCircle } from "lucide-react";

interface BibleStudyGroup {
  id: string;
  name: string;
  leader: string;
  meetingDay: string;
  meetingTime: string;
  location: string;
  branch: string;
  membersCount: number;
  updatedAt: string;
  optimistic?: boolean;
}

const DAYS_OF_WEEK = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function formatDayBadge(day: string): string {
  const clean = day.trim().toUpperCase();
  return clean.endsWith("S") ? clean : `${clean}S`;
}

export default function PastorBibleStudyGroupsPage() {
  const [groups, setGroups] = useState<BibleStudyGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Form state
  const [name, setName] = useState("");
  const [leader, setLeader] = useState("");
  const [meetingDay, setMeetingDay] = useState("Wednesday");
  const [meetingTime, setMeetingTime] = useState("07:30 PM");

  const fetchGroups = useCallback(async () => {
    try {
      const res = await fetch("/api/pastor/bible-study-groups", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.groups)) {
        setGroups(data.groups);
      }
    } catch {
      // Silent background polling failure; keep current state
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load + 10s visibility-aware polling + focus revalidation
  useEffect(() => {
    fetchGroups();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchGroups();
      }
    }, 10_000);

    const handleFocus = () => {
      fetchGroups();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        fetchGroups();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [fetchGroups]);

  // Client-side search filtering across titles and leaders
  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.leader.toLowerCase().includes(q) ||
        g.meetingDay.toLowerCase().includes(q)
    );
  }, [groups, searchQuery]);

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedLeader = leader.trim();
    const trimmedTime = meetingTime.trim();

    if (!trimmedName || !trimmedLeader || !trimmedTime) {
      setError("Please fill in Study Group Name, Group Leader, and Meeting Time.");
      return;
    }

    const tempId = `optimistic-${Date.now()}`;
    const optimisticGroup: BibleStudyGroup = {
      id: tempId,
      name: trimmedName,
      leader: trimmedLeader,
      meetingDay,
      meetingTime: trimmedTime,
      location: "Main Sanctuary",
      branch: "MAIN",
      membersCount: 0,
      updatedAt: new Date().toISOString(),
      optimistic: true,
    };

    // Optimistically update directory list without layout thrashing
    setGroups((prev) => [optimisticGroup, ...prev]);
    setSubmitting(true);

    try {
      const res = await fetch("/api/pastor/bible-study-groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          leader: trimmedLeader,
          meetingDay,
          meetingTime: trimmedTime,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.success) {
        // Rollback optimistic item
        setGroups((prev) => prev.filter((g) => g.id !== tempId));
        setError(data?.error || "Failed to create study group.");
        return;
      }

      // Reset form and revalidate in background
      setName("");
      setLeader("");
      setMeetingDay("Wednesday");
      setMeetingTime("07:30 PM");
      await fetchGroups();
    } catch {
      setGroups((prev) => prev.filter((g) => g.id !== tempId));
      setError("Network error while creating study group.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-4 md:p-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Panel: REGISTER GROUP Form */}
        <div className="lg:col-span-4 bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm p-6">
          <div className="flex items-center gap-2.5 mb-5">
            <BookOpen className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm font-bold tracking-wider uppercase text-slate-800 dark:text-white">
              Register Group
            </h2>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleCreateGroup} className="space-y-4">
            <div>
              <label className="block text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                Study Group Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Wednesday Theology Circle"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                Group Leader
              </label>
              <input
                type="text"
                value={leader}
                onChange={(e) => setLeader(e.target.value)}
                placeholder="Preacher or Elder name..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                  Meeting Day
                </label>
                <select
                  value={meetingDay}
                  onChange={(e) => setMeetingDay(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                >
                  {DAYS_OF_WEEK.map((day) => (
                    <option key={day} value={day}>
                      {day}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                  Meeting Time
                </label>
                <input
                  type="text"
                  value={meetingTime}
                  onChange={(e) => setMeetingTime(e.target.value)}
                  placeholder="07:30 PM"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-2 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold tracking-wider uppercase flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>Create Study Group</span>
            </button>
          </form>
        </div>

        {/* Right Panel: Bible Study Groups Directory */}
        <div className="lg:col-span-8 bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                Bible Study Groups
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Directory of regular theological and discipleship classes scheduled weekly
              </p>
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title or leader..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-36 rounded-2xl bg-slate-100 dark:bg-white/[0.04] animate-pulse"
                />
              ))}
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No Bible study groups found.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredGroups.map((group) => (
                <div
                  key={group.id}
                  className={`p-5 rounded-2xl border border-slate-200/70 dark:border-white/[0.06] bg-white dark:bg-white/[0.02] shadow-sm transition-opacity ${
                    group.optimistic ? "opacity-70" : "opacity-100"
                  }`}
                >
                  <span className="inline-block px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold tracking-wider uppercase mb-3">
                    {formatDayBadge(group.meetingDay)}
                  </span>

                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2">
                    {group.name}
                  </h3>

                  <div className="space-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <p>
                      Leader:{" "}
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {group.leader}
                      </span>
                    </p>
                    <p>
                      Meeting Time:{" "}
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {group.meetingTime}
                      </span>
                    </p>
                    <p>
                      Members:{" "}
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {group.membersCount} Registered
                      </span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
