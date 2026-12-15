"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar as CalendarIcon,
  Plus,
  Search,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Phone,
  CheckCircle2,
  XCircle,
  X,
  Loader2,
  AlertCircle,
} from "lucide-react";

type EventCategory =
  | "SUNDAY_SERVICE"
  | "MIDWEEK_MEETING"
  | "PASTORAL_COUNSELING"
  | "CHURCH_EVENT"
  | "CELL_VISITATION";

type EventLocation =
  | "MAIN_BRANCH"
  | "SUBHASH_NAGAR"
  | "MEDCHAL"
  | "PASTOR_OFFICE"
  | "ONLINE_CALL"
  | "HOME_VISIT";

type EventStatus = "CONFIRMED" | "PENDING" | "COMPLETED" | "CANCELLED";

interface PastoralScheduleEvent {
  id: string;
  title: string;
  category: EventCategory;
  branchOrLocation: EventLocation;
  startAt: string;
  endAt: string;
  isRecurringWeekly: boolean;
  attendeeName?: string | null;
  attendeePhone?: string | null;
  pastorNotes?: string | null;
  status: EventStatus;
  updatedAt: string;
}

const CATEGORY_META: Record<
  EventCategory,
  { label: string; pill: string; dot: string }
> = {
  SUNDAY_SERVICE: {
    label: "Sunday Services",
    pill: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300",
    dot: "bg-indigo-600",
  },
  MIDWEEK_MEETING: {
    label: "Midweek Meetings",
    pill: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
    dot: "bg-emerald-600",
  },
  PASTORAL_COUNSELING: {
    label: "Pastoral Counseling",
    pill: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  CHURCH_EVENT: {
    label: "Church Events",
    pill: "bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300",
    dot: "bg-purple-600",
  },
  CELL_VISITATION: {
    label: "Cell Visitation",
    pill: "bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300",
    dot: "bg-sky-500",
  },
};

const LOCATION_LABELS: Record<EventLocation, string> = {
  MAIN_BRANCH: "Main Branch",
  SUBHASH_NAGAR: "Subhash Nagar",
  MEDCHAL: "Medchal",
  PASTOR_OFFICE: "Pastor Office",
  ONLINE_CALL: "Online Call",
  HOME_VISIT: "Home Visit",
};

export default function PastorMasterCalendarPage() {
  const [events, setEvents] = useState<PastoralScheduleEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<"MONTH" | "WEEK" | "AGENDA">("MONTH");
  const [currentMonth, setCurrentMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDateKey, setSelectedDateKey] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [toast, setToast] = useState<string | null>(null);

  // Modal
  const [showModal, setShowModal] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<EventCategory>("PASTORAL_COUNSELING");
  const [branchOrLocation, setBranchOrLocation] = useState<EventLocation>("PASTOR_OFFICE");
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("11:00");
  const [isRecurringWeekly, setIsRecurringWeekly] = useState(false);
  const [attendeeName, setAttendeeName] = useState("");
  const [attendeePhone, setAttendeePhone] = useState("");
  const [pastorNotes, setPastorNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchEvents = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/calendar", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.events)) {
        setEvents(data.events);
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
    fetchEvents();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchEvents();
    }, 10_000);

    const handleFocus = () => fetchEvents();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchEvents();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchEvents]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (categoryFilter !== "ALL" && ev.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        ev.title.toLowerCase().includes(q) ||
        (ev.attendeeName || "").toLowerCase().includes(q) ||
        LOCATION_LABELS[ev.branchOrLocation].toLowerCase().includes(q) ||
        (ev.pastorNotes || "").toLowerCase().includes(q)
      );
    });
  }, [events, categoryFilter, searchQuery]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, PastoralScheduleEvent[]>();
    filteredEvents.forEach((ev) => {
      const key = new Date(ev.startAt).toISOString().slice(0, 10);
      const list = map.get(key) || [];
      list.push(ev);
      map.set(key, list);
    });
    return map;
  }, [filteredEvents]);

  const selectedDayEvents = useMemo(
    () => eventsByDate.get(selectedDateKey) || [],
    [eventsByDate, selectedDateKey]
  );

  const monthDays = useMemo(() => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();
    const firstDayOfWeek = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateKey: string | null; dayNum: number | null }> = [];

    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push({ dateKey: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ dateKey, dayNum: d });
    }
    return cells;
  }, [currentMonth]);

  const openNewAppointment = (preselectedDate?: string) => {
    setDateStr(preselectedDate || selectedDateKey);
    setTitle("");
    setAttendeeName("");
    setAttendeePhone("");
    setPastorNotes("");
    setFormError(null);
    setShowModal(true);
  };

  const handleCreateAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const startAt = new Date(`${dateStr}T${startTime}:00`).toISOString();
      const endAt = new Date(`${dateStr}T${endTime}:00`).toISOString();

      const res = await fetch("/api/pastor/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          category,
          branchOrLocation,
          startAt,
          endAt,
          isRecurringWeekly,
          attendeeName,
          attendeePhone,
          pastorNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Failed to schedule appointment.");
        return;
      }

      setShowModal(false);
      setSelectedDateKey(dateStr);
      showToast("Appointment scheduled.");
      await fetchEvents();
    } catch {
      setFormError("Network error while scheduling appointment.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusUpdate = async (ev: PastoralScheduleEvent, status: EventStatus) => {
    const res = await fetch(`/api/pastor/calendar/${ev.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, updatedAt: ev.updatedAt }),
    });
    if (res.ok) {
      showToast(`Appointment marked ${status.toLowerCase()}.`);
      await fetchEvents();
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
                Master Pastoral Calendar
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
                PASTORAL SCHEDULE
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Comprehensive view of Sunday services, midweek meetings, pastoral counseling appointments, and events
            </p>
          </div>

          <button
            type="button"
            onClick={() => openNewAppointment()}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>New Appointment</span>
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

          <div className="flex flex-wrap items-center gap-1.5">
            {(["MONTH", "WEEK", "AGENDA"] as const).map((vm) => (
              <button
                key={vm}
                type="button"
                onClick={() => setViewMode(vm)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                  viewMode === vm
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300"
                }`}
              >
                {vm === "MONTH" ? "Month Grid" : vm === "WEEK" ? "Week Timeline" : "Upcoming Agenda"}
              </button>
            ))}
          </div>
        </div>

        {/* Category Filter Pills */}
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
            All
          </button>
          {(Object.keys(CATEGORY_META) as EventCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat === categoryFilter ? "ALL" : cat)}
              className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                categoryFilter === cat
                  ? "ring-2 ring-indigo-500 " + CATEGORY_META[cat].pill
                  : CATEGORY_META[cat].pill
              }`}
            >
              {CATEGORY_META[cat].label}
            </button>
          ))}
        </div>
      </div>

      {/* 2-Column Split: Calendar Grid + Selected Day Agenda */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-indigo-600" />
              <span>
                {currentMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
              </span>
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setCurrentMonth(
                    new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1)
                  )
                }
                className="p-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-slate-500"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setCurrentMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                  setSelectedDateKey(now.toISOString().slice(0, 10));
                }}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/[0.08] text-xs font-semibold"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() =>
                  setCurrentMonth(
                    new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1)
                  )
                }
                className="p-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-slate-500"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {viewMode === "AGENDA" ? (
            <div className="space-y-2.5">
              {filteredEvents.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">No upcoming events.</p>
              ) : (
                filteredEvents.map((ev) => (
                  <div
                    key={ev.id}
                    onClick={() => setSelectedDateKey(new Date(ev.startAt).toISOString().slice(0, 10))}
                    className="cursor-pointer p-3.5 rounded-xl border border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{ev.title}</p>
                      <p className="text-slate-500 mt-0.5">
                        {new Date(ev.startAt).toLocaleString()} • {LOCATION_LABELS[ev.branchOrLocation]}
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${CATEGORY_META[ev.category].pill}`}>
                      {CATEGORY_META[ev.category].label}
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-slate-400 mb-2">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {monthDays.map((cell, idx) => {
                  if (!cell.dateKey) {
                    return <div key={`empty-${idx}`} className="h-14 sm:h-20 rounded-xl bg-slate-50/40 dark:bg-white/[0.01]" />;
                  }
                  const dayEvents = eventsByDate.get(cell.dateKey) || [];
                  const isSelected = cell.dateKey === selectedDateKey;
                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      onClick={() => setSelectedDateKey(cell.dateKey!)}
                      className={`h-14 sm:h-20 p-1.5 rounded-xl border text-left flex flex-col justify-between transition-colors ${
                        isSelected
                          ? "border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30"
                          : "border-slate-100 dark:border-white/[0.05] hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                      }`}
                    >
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        {cell.dayNum}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {dayEvents.slice(0, 3).map((ev) => (
                          <span
                            key={ev.id}
                            className={`w-2 h-2 rounded-full ${CATEGORY_META[ev.category].dot}`}
                            title={ev.title}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Right: Selected Day Agenda */}
        <div className="lg:col-span-4 bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Selected Day Agenda
              </h3>
              <p className="text-xs text-slate-400">
                {new Date(selectedDateKey).toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "short",
                  day: "numeric",
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => openNewAppointment(selectedDateKey)}
              className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300"
              title="Schedule on this day"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {loading ? (
            <p className="text-xs text-slate-400 py-6 text-center">Loading schedule...</p>
          ) : selectedDayEvents.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <p className="text-xs text-slate-400">No appointments scheduled for this day.</p>
              <button
                type="button"
                onClick={() => openNewAppointment(selectedDateKey)}
                className="text-xs font-bold text-indigo-600 hover:underline"
              >
                + Schedule Appointment
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {selectedDayEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3.5 rounded-xl border border-slate-200/70 dark:border-white/[0.06] space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${CATEGORY_META[ev.category].pill}`}>
                      {CATEGORY_META[ev.category].label}
                    </span>
                    <span className="text-[10px] font-bold text-slate-400">{ev.status}</span>
                  </div>
                  <p className="font-bold text-slate-900 dark:text-white">{ev.title}</p>
                  <p className="text-slate-500 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    <span>
                      {new Date(ev.startAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                      {new Date(ev.endAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </p>
                  <p className="text-slate-500 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{LOCATION_LABELS[ev.branchOrLocation]}</span>
                  </p>
                  {ev.attendeeName && (
                    <p className="text-slate-500 flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5" />
                      <span>
                        {ev.attendeeName} {ev.attendeePhone ? `(${ev.attendeePhone})` : ""}
                      </span>
                    </p>
                  )}
                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                    {ev.status !== "COMPLETED" && (
                      <button
                        type="button"
                        onClick={() => handleStatusUpdate(ev, "COMPLETED")}
                        className="text-emerald-600 font-bold flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Complete</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStatusUpdate(ev, "CANCELLED")}
                      className="text-rose-500 font-semibold flex items-center gap-1"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* New Appointment Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreateAppointment}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Schedule Appointment / Service
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Appointment or Service Title"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {(Object.keys(CATEGORY_META) as EventCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_META[cat].label}
                  </option>
                ))}
              </select>

              <select
                value={branchOrLocation}
                onChange={(e) => setBranchOrLocation(e.target.value as EventLocation)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                {(Object.keys(LOCATION_LABELS) as EventLocation[]).map((loc) => (
                  <option key={loc} value={loc}>
                    {LOCATION_LABELS[loc]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                required
              />
            </div>

            {(category === "PASTORAL_COUNSELING" || category === "CELL_VISITATION") && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={attendeeName}
                  onChange={(e) => setAttendeeName(e.target.value)}
                  placeholder="Attendee Name"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                />
                <input
                  type="tel"
                  value={attendeePhone}
                  onChange={(e) => setAttendeePhone(e.target.value)}
                  placeholder="Attendee Phone"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
                />
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={isRecurringWeekly}
                onChange={(e) => setIsRecurringWeekly(e.target.checked)}
                className="rounded"
              />
              <span>Recurring Weekly</span>
            </label>

            <textarea
              value={pastorNotes}
              onChange={(e) => setPastorNotes(e.target.value)}
              placeholder="Confidential pastoral notes..."
              rows={2}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            />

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
                <span>Schedule</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
