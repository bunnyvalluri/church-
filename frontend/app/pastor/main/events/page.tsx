"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import PastorPageHeader from "@/components/pastor/layout/PastorPageHeader";
import {
  Calendar,
  MapPin,
  Clock,
  Users,
  Trash2,
  X,
  Loader2,
  Edit3,
  AlertCircle,
  Upload,
} from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getPastorTranslation } from "@/lib/pastorTranslations";

interface EventItem {
  id: string;
  title: string;
  date: string;
  time: string;
  location: string;
  attending: number;
  category: string;
  description?: string;
  image?: string | null;
}

interface AttendeeItem {
  id: string;
  name: string;
  email: string;
  status: string;
  registeredAt: string;
}

class EventsErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Unexpected error in Events Calendar" };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 space-y-3">
          <h3 className="text-sm font-black">Events Calendar Recovered from Error</h3>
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

function PastorEventsContent() {
  const { language } = useLanguage();
  const t = getPastorTranslation(language);

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [timeFilter, setTimeFilter] = useState<"UPCOMING" | "PAST" | "ALL">("UPCOMING");

  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("SPECIAL_SERVICE");
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("10:00 AM");
  const [newLocation, setNewLocation] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [posterFile, setPosterFile] = useState<File | null>(null);

  const [attendeeDrawerEvent, setAttendeeDrawerEvent] = useState<EventItem | null>(null);
  const [attendees, setAttendees] = useState<AttendeeItem[]>([]);
  const [loadingAttendees, setLoadingAttendees] = useState(false);

  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (isModalOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") setIsModalOpen(false);
      };
      window.addEventListener("keydown", handleKeyDown);
      return () => {
        document.body.style.overflow = originalOverflow;
        window.removeEventListener("keydown", handleKeyDown);
      };
    }
  }, [isModalOpen]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchEvents = useCallback(
    async (isBackground = false) => {
      if (!isBackground) setLoading(true);
      try {
        const params = new URLSearchParams();
        params.set("filter", timeFilter);
        if (debouncedQuery) params.set("q", debouncedQuery);

        const res = await fetch(`/api/pastor/events?${params.toString()}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to load events");
        }
        setEvents(Array.isArray(data.events) ? data.events : []);
        setFetchError(null);
      } catch (err: any) {
        setFetchError(err?.message || "Unable to load events");
      } finally {
        setLoading(false);
      }
    },
    [timeFilter, debouncedQuery]
  );

  useEffect(() => {
    fetchEvents(false);
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchEvents(true);
    }, 10_000);

    const handleFocus = () => {
      if (document.visibilityState === "visible") fetchEvents(true);
    };
    window.addEventListener("focus", handleFocus);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchEvents]);

  const handleManualRefresh = () => {
    if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
    setLoading(true);
    refreshDebounceRef.current = setTimeout(() => fetchEvents(false), 500);
  };

  const openCreateModal = () => {
    setEditingId(null);
    setNewTitle("");
    setNewCategory("SPECIAL_SERVICE");
    setNewDate("");
    setNewTime("10:00 AM");
    setNewLocation("");
    setNewDescription("");
    setPosterFile(null);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (ev: EventItem) => {
    setEditingId(ev.id);
    setNewTitle(ev.title);
    setNewCategory(ev.category);
    setNewDate(ev.date.slice(0, 10));
    setNewTime(ev.time);
    setNewLocation(ev.location);
    setNewDescription(ev.description || "");
    setPosterFile(null);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent, confirmConflict = false) => {
    e.preventDefault();
    setIsSubmitting(true);
    setFormError(null);

    try {
      let image: string | null = null;
      let coverImagePublicId: string | null = null;

      if (posterFile && !editingId) {
        const presignRes = await fetch("/api/pastor/events/presign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: posterFile.name,
            contentType: posterFile.type,
            fileSize: posterFile.size,
          }),
        });
        const presignData = await presignRes.json();
        if (!presignRes.ok || !presignData.success) {
          throw new Error(presignData.error || "Failed to prepare poster upload");
        }
        const putRes = await fetch(presignData.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": posterFile.type },
          body: posterFile,
        });
        if (!putRes.ok) throw new Error("Failed to upload poster to Cloudflare R2");
        image = presignData.publicUrl;
        coverImagePublicId = presignData.objectKey;
      }

      const url = editingId ? `/api/pastor/events/${editingId}` : "/api/pastor/events";
      const method = editingId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle,
          category: newCategory,
          date: newDate,
          time: newTime,
          location: newLocation,
          description: newDescription,
          ...(image ? { image, coverImagePublicId } : {}),
          confirmConflict,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save event");
      }

      setIsModalOpen(false);
      fetchEvents(false);
    } catch (err: any) {
      setFormError(err?.message || "Failed to save event");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    const previous = events;
    setEvents((prev) => prev.filter((e) => e.id !== id));
    try {
      const res = await fetch(`/api/pastor/events/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete event");
    } catch {
      setEvents(previous);
    }
  };

  const openAttendeesDrawer = async (ev: EventItem) => {
    setAttendeeDrawerEvent(ev);
    setLoadingAttendees(true);
    try {
      const res = await fetch(`/api/pastor/events/${ev.id}/attendees`);
      const data = await res.json();
      setAttendees(data.success && Array.isArray(data.attendees) ? data.attendees : []);
    } catch {
      setAttendees([]);
    } finally {
      setLoadingAttendees(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <PastorPageHeader
        title={t.eventsTitle || "Church Event Calendar & Scheduling"}
        subtitle={t.eventsSubtitle || "Manage upcoming worship services, prayer conventions, youth retreats, and ministry gatherings"}
        badge={`${events.length} ${t.upcomingEventsBadge || "UPCOMING EVENTS"}`}
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search events by title, location or category..."
        primaryActionLabel={t.scheduleEventBtn || "Schedule Event"}
        onPrimaryAction={openCreateModal}
        onRefresh={handleManualRefresh}
      />

      {/* Time Window Filter Tabs */}
      <div className="flex items-center gap-2">
        {(["UPCOMING", "PAST", "ALL"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setTimeFilter(tab)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
              timeFilter === tab
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-white/70 dark:bg-[#0E0F24]/70 text-slate-600 dark:text-gray-300 border border-slate-200/60 dark:border-white/10"
            }`}
          >
            {tab === "UPCOMING" ? "Upcoming" : tab === "PAST" ? "Past" : "All"}
          </button>
        ))}
      </div>

      {fetchError ? (
        <div className="p-8 rounded-2xl bg-white/70 dark:bg-[#0E0F24]/70 border border-rose-200 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
          <p className="text-sm font-bold text-rose-600">{fetchError}</p>
          <button
            type="button"
            onClick={() => fetchEvents(false)}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="p-12 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
          <p className="text-xs font-bold text-slate-400">Loading events...</p>
        </div>
      ) : events.length === 0 ? (
        <div className="p-12 rounded-2xl bg-white/70 dark:bg-[#0E0F24]/70 border border-slate-200/60 dark:border-white/[0.06] text-center text-xs font-bold text-slate-400">
          No events found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {events.map((ev) => (
            <div
              key={ev.id}
              className="bg-white/70 dark:bg-[#0E0F24]/70 backdrop-blur-xl p-5 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] shadow-sm flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-50 text-purple-600 dark:bg-purple-950/30 dark:text-purple-400 border border-purple-200 dark:border-purple-500/20">
                    {ev.category.replace("_", " ")}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(ev)}
                      aria-label={`Edit ${ev.title}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEvent(ev.id)}
                      aria-label={`Delete ${ev.title}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <h3 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                  {ev.title}
                </h3>

                <div className="space-y-1.5 text-xs text-slate-500 dark:text-gray-400">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span>
                      {new Date(ev.date).toLocaleDateString(undefined, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      })}{" "}
                      at {ev.time}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span className="truncate">{ev.location}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => openAttendeesDrawer(ev)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline self-start pt-2 border-t border-slate-100 dark:border-white/5 w-full"
              >
                <Users className="w-3.5 h-3.5" />
                <span>{ev.attending} Attending</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Schedule / Edit Event Portal Modal */}
      {mounted &&
        isModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
            <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/10 shadow-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-black text-slate-900 dark:text-white">
                  {editingId ? "Edit Event" : "Schedule Event"}
                </h2>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 text-rose-600 text-xs font-semibold">
                  {formError}
                </div>
              )}

              <form onSubmit={(e) => handleSaveEvent(e, false)} className="space-y-3">
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Event Title *"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="date"
                    required
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm"
                  />
                  <input
                    type="text"
                    required
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    placeholder="10:00 AM"
                    className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm"
                  />
                </div>
                <input
                  type="text"
                  required
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  placeholder="Branch / Venue Location *"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm"
                />
                {!editingId && (
                  <label className="flex items-center gap-2 p-3 rounded-xl border border-dashed border-slate-300 dark:border-white/15 cursor-pointer text-xs text-slate-600 dark:text-gray-300">
                    <Upload className="w-4 h-4 text-indigo-500" />
                    <span className="truncate">{posterFile ? posterFile.name : "Optional Event Poster (R2)"}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => setPosterFile(e.target.files?.[0] || null)}
                    />
                  </label>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {isSubmitting ? "Saving..." : editingId ? "Save Changes" : "Schedule Event"}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Attendees Slide-Over Drawer */}
      {attendeeDrawerEvent && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-[#0E0F24] h-full p-6 shadow-2xl overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  {attendeeDrawerEvent.title}
                </h3>
                <p className="text-xs text-slate-400">
                  {attendeeDrawerEvent.attending} Registered Attendees
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAttendeeDrawerEvent(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {loadingAttendees ? (
              <div className="p-8 text-center text-xs text-slate-400">Loading attendees...</div>
            ) : attendees.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">No registrations yet.</div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-white/5">
                {attendees.map((a) => (
                  <li key={a.id} className="py-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{a.name}</p>
                      <p className="text-[10px] text-slate-400">{a.email}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-600">
                      {a.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function PastorEventsPage() {
  return (
    <EventsErrorBoundary>
      <PastorEventsContent />
    </EventsErrorBoundary>
  );
}
