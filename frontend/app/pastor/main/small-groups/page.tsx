"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Home,
  MapPin,
  Plus,
  Search,
  Loader2,
  AlertCircle,
  Pencil,
  Trash2,
  Users,
  CalendarCheck,
  X,
  UserPlus,
} from "lucide-react";

interface CellGroupMember {
  id: string;
  fullName: string;
  phone?: string | null;
  joinedAt: string;
}

interface CellAttendanceLog {
  id: string;
  attendanceDate: string;
  believersCount: number;
  notes?: string | null;
  recordedBy: string;
}

interface CellGroup {
  id: string;
  name: string;
  leaderName: string;
  locationAddress: string;
  branchId: string;
  meetingDay: string;
  meetingTime: string;
  avgAttendance: number;
  updatedAt: string;
  members?: CellGroupMember[];
  attendanceLogs?: CellAttendanceLog[];
  optimistic?: boolean;
}

export default function PastorSmallGroupsPage() {
  const [groups, setGroups] = useState<CellGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Create form state
  const [name, setName] = useState("");
  const [leaderName, setLeaderName] = useState("");
  const [locationAddress, setLocationAddress] = useState("");
  const [meetingTime, setMeetingTime] = useState("");
  const [avgAttendance, setAvgAttendance] = useState<number>(10);

  // Active drawer / modals
  const [selectedGroup, setSelectedGroup] = useState<CellGroup | null>(null);
  const [editingGroup, setEditingGroup] = useState<CellGroup | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CellGroup | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Drawer sub-forms
  const [attendanceCount, setAttendanceCount] = useState<string>("");
  const [attendanceNotes, setAttendanceNotes] = useState("");
  const [loggingAttendance, setLoggingAttendance] = useState(false);
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberPhone, setNewMemberPhone] = useState("");
  const [addingMember, setAddingMember] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const fetchGroups = useCallback(async () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/small-groups", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.groups)) {
        setGroups(data.groups);
        setSelectedGroup((prev) =>
          prev ? data.groups.find((g: CellGroup) => g.id === prev.id) || null : null
        );
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        // Silent background polling failure
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchGroups();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchGroups();
      }
    }, 10_000);

    const handleFocus = () => fetchGroups();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchGroups();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchGroups]);

  // Fast <16ms client-side filtering across group names, Hyderabad localities, and leaders
  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.leaderName.toLowerCase().includes(q) ||
        g.locationAddress.toLowerCase().includes(q) ||
        g.meetingTime.toLowerCase().includes(q)
    );
  }, [groups, searchQuery]);

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedLeader = leaderName.trim();
    const trimmedLocation = locationAddress.trim();
    const trimmedTime = meetingTime.trim();

    if (!trimmedName || !trimmedLeader || !trimmedLocation || !trimmedTime) {
      setError("Please complete all required fields.");
      return;
    }

    const tempId = `optimistic-${Date.now()}`;
    const optimisticGroup: CellGroup = {
      id: tempId,
      name: trimmedName,
      leaderName: trimmedLeader,
      locationAddress: trimmedLocation,
      branchId: "MAIN",
      meetingDay: "Friday",
      meetingTime: trimmedTime,
      avgAttendance: Number.isFinite(avgAttendance) ? avgAttendance : 10,
      updatedAt: new Date().toISOString(),
      members: [],
      attendanceLogs: [],
      optimistic: true,
    };

    setGroups((prev) => [optimisticGroup, ...prev]);
    setSubmitting(true);

    try {
      const res = await fetch("/api/pastor/small-groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          leaderName: trimmedLeader,
          locationAddress: trimmedLocation,
          meetingTime: trimmedTime,
          avgAttendance: Number(avgAttendance) || 10,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.success) {
        setGroups((prev) => prev.filter((g) => g.id !== tempId));
        setError(data?.error || "Failed to create cell group.");
        return;
      }

      setName("");
      setLeaderName("");
      setLocationAddress("");
      setMeetingTime("");
      setAvgAttendance(10);
      await fetchGroups();
    } catch {
      setGroups((prev) => prev.filter((g) => g.id !== tempId));
      setError("Network error while creating cell group.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGroup) return;

    try {
      const res = await fetch(`/api/pastor/small-groups/${editingGroup.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editingGroup.name,
          leaderName: editingGroup.leaderName,
          locationAddress: editingGroup.locationAddress,
          meetingTime: editingGroup.meetingTime,
          updatedAt: editingGroup.updatedAt,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setError(data?.error || "Failed to update cell group.");
        return;
      }
      setEditingGroup(null);
      await fetchGroups();
    } catch {
      setError("Network error while updating cell group.");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/pastor/small-groups/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: deleteTarget.updatedAt }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setError(data?.error || "Failed to delete cell group.");
      } else {
        setGroups((prev) => prev.filter((g) => g.id !== deleteTarget.id));
        if (selectedGroup?.id === deleteTarget.id) setSelectedGroup(null);
      }
    } catch {
      setError("Network error while deleting cell group.");
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handleLogAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    const count = parseInt(attendanceCount, 10);
    if (Number.isNaN(count) || count < 0) return;

    setLoggingAttendance(true);
    try {
      const res = await fetch(`/api/pastor/small-groups/${selectedGroup.id}/attendance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ believersCount: count, notes: attendanceNotes }),
      });
      if (res.ok) {
        setAttendanceCount("");
        setAttendanceNotes("");
        await fetchGroups();
      }
    } finally {
      setLoggingAttendance(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup || !newMemberName.trim()) return;
    setAddingMember(true);
    try {
      const res = await fetch(`/api/pastor/small-groups/${selectedGroup.id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: newMemberName.trim(), phone: newMemberPhone.trim() }),
      });
      if (res.ok) {
        setNewMemberName("");
        setNewMemberPhone("");
        await fetchGroups();
      }
    } finally {
      setAddingMember(false);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!selectedGroup) return;
    const res = await fetch(`/api/pastor/small-groups/${selectedGroup.id}/members`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId }),
    });
    if (res.ok) {
      await fetchGroups();
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-4 md:p-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Panel: CREATE CELL GROUP Form */}
        <div className="lg:col-span-4 bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm p-6">
          <div className="flex items-center gap-2.5 mb-5">
            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/30 flex items-center justify-center text-amber-600 dark:text-amber-400">
              <Home className="w-4 h-4" />
            </div>
            <h2 className="text-sm font-bold tracking-wider uppercase text-slate-800 dark:text-white">
              Create Cell Group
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
                Group Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Miyapur Home Cell"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                Leader Name
              </label>
              <input
                type="text"
                value={leaderName}
                onChange={(e) => setLeaderName(e.target.value)}
                placeholder="Deacon or Brother name..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                Location Address
              </label>
              <input
                type="text"
                value={locationAddress}
                onChange={(e) => setLocationAddress(e.target.value)}
                placeholder="e.g. Miyapur Sector 3"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                required
              />
            </div>

            {/* Stack cleanly on 375px mobile so placeholders never truncate */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                  Meeting Time
                </label>
                <input
                  type="text"
                  value={meetingTime}
                  onChange={(e) => setMeetingTime(e.target.value)}
                  placeholder="e.g. Friday 7:00 PM"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                  Avg Attendance
                </label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={avgAttendance}
                  onChange={(e) => setAvgAttendance(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-2 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold tracking-wider uppercase flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Create Cell Group</span>
            </button>
          </form>
        </div>

        {/* Right Panel: Home Cell & Small Groups Directory */}
        <div className="lg:col-span-8 bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                Home Cell &amp; Small Groups
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Directory of community cell groups meeting across various locations for prayer and support
              </p>
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search locality, leader..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-44 rounded-2xl bg-slate-100 dark:bg-white/[0.04] animate-pulse" />
              ))}
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No cell groups found.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredGroups.map((group) => (
                <div
                  key={group.id}
                  onClick={() => setSelectedGroup(group)}
                  className={`group cursor-pointer p-5 rounded-2xl border border-slate-200/70 dark:border-white/[0.06] bg-white dark:bg-white/[0.02] hover:border-indigo-300 dark:hover:border-indigo-500/40 shadow-sm transition-all flex flex-col justify-between ${
                    group.optimistic ? "opacity-70" : "opacity-100"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                        <Home className="w-4 h-4" />
                      </div>
                      <div
                        className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => setEditingGroup(group)}
                          title="Edit group"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(group)}
                          title="Archive group"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2 leading-snug break-words">
                      {group.name}
                    </h3>

                    <div className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400 leading-snug">
                      <p className="flex items-center gap-1.5 min-w-0">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                        <span className="truncate">{group.locationAddress}</span>
                      </p>
                      <p className="truncate">
                        Leader:{" "}
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {group.leaderName}
                        </span>
                      </p>
                      <p className="truncate">
                        Meets:{" "}
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {group.meetingTime}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 mt-4 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between text-xs">
                    <span className="text-slate-400">Avg Attendance</span>
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      {group.avgAttendance} Believers
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Glassmorphic Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Archive Cell Group?
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
              Are you sure you want to archive{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {deleteTarget.name}
              </span>
              ? This action is logged to the immutable audit trail.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white flex items-center gap-1.5"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Archive Group</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Edit Cell Group
              </h3>
              <button type="button" onClick={() => setEditingGroup(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={editingGroup.name}
              onChange={(e) => setEditingGroup({ ...editingGroup, name: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm"
              required
            />
            <input
              type="text"
              value={editingGroup.leaderName}
              onChange={(e) => setEditingGroup({ ...editingGroup, leaderName: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm"
              required
            />
            <input
              type="text"
              value={editingGroup.locationAddress}
              onChange={(e) => setEditingGroup({ ...editingGroup, locationAddress: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm"
              required
            />
            <input
              type="text"
              value={editingGroup.meetingTime}
              onChange={(e) => setEditingGroup({ ...editingGroup, meetingTime: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm"
              required
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingGroup(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Slide-over Cell Roster & Attendance Drawer */}
      {selectedGroup && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-[#0E0F24] h-full shadow-2xl border-l border-slate-200 dark:border-white/[0.08] p-6 overflow-y-auto space-y-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {selectedGroup.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {selectedGroup.locationAddress} • {selectedGroup.meetingTime}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedGroup(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Log Weekly Attendance */}
            <form
              onSubmit={handleLogAttendance}
              className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                <CalendarCheck className="w-4 h-4" />
                <span>Log Weekly Attendance</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  value={attendanceCount}
                  onChange={(e) => setAttendanceCount(e.target.value)}
                  placeholder="Believers count"
                  className="px-3 py-2 rounded-lg bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                  required
                />
                <input
                  type="text"
                  value={attendanceNotes}
                  onChange={(e) => setAttendanceNotes(e.target.value)}
                  placeholder="Optional notes..."
                  className="px-3 py-2 rounded-lg bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={loggingAttendance}
                className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
              >
                {loggingAttendance ? "Logging..." : "Record Attendance"}
              </button>
            </form>

            {/* Member Roster */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                <Users className="w-4 h-4" />
                <span>Cell Roster ({selectedGroup.members?.length || 0})</span>
              </div>

              <form onSubmit={handleAddMember} className="flex gap-2">
                <input
                  type="text"
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  placeholder="Believer full name"
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                  required
                />
                <button
                  type="submit"
                  disabled={addingMember}
                  className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </form>

              <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {(selectedGroup.members || []).map((m) => (
                  <div key={m.id} className="py-2 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {m.fullName}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveMember(m.id)}
                      className="text-red-500 hover:text-red-700 text-[11px]"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
