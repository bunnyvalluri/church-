"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CheckCircle2, Info, AlertTriangle, AlertCircle, X } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";

// ─── Shared Domain Types ──────────────────────────────────────────────────────

export type PrayerStatus = "PENDING" | "PRAYING" | "ANSWERED";
export type PrayerCategory =
  | "HEALTH"
  | "FAMILY"
  | "FINANCIAL"
  | "SPIRITUAL"
  | "GUIDANCE"
  | "THANKSGIVING"
  | "OTHER";

export interface MemberProfileData {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  branch: string;
  image: string;
  role: string;
  updatedAt?: string;
}

export interface MemberPrayerItem {
  id: string;
  userId: string;
  title: string;
  description: string;
  category: PrayerCategory | string;
  branch?: string | null;
  pastoralNote?: string | null;
  isAnonymous: boolean;
  status: PrayerStatus | string;
  createdAt: string;
  updatedAt: string;
  optimistic?: boolean;
}

export interface MemberAnnouncementItem {
  id: string;
  title: string;
  content: string;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT" | string;
  branch: string;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemberEventItem {
  id: string;
  title: string;
  slug?: string;
  description: string;
  date: string;
  endDate?: string | null;
  time: string;
  endTime?: string | null;
  location: string;
  category: string;
  speaker?: string | null;
  pastor?: string | null;
  registrationRequired?: boolean;
  registrationLimit?: number | null;
  remainingSeats?: number | null;
  image?: string | null;
  branchId?: string | null;
  branch?: { id: string; name: string } | null;
  updatedAt?: string;
}

export interface MemberEventRegistrationItem {
  id: string;
  eventId: string;
  status: string;
  qrCode?: string | null;
  branch?: string | null;
  createdAt: string;
}

export interface MemberVolunteerItem {
  id: string;
  type: "MINISTRY" | "NGO";
  memberId?: string | null;
  name: string;
  email: string;
  phone: string;
  ministry: string;
  branch: string;
  availability: string[];
  skills: string;
  experience: string;
  contactMethod: "WhatsApp" | "Call" | "Email";
  reviewNotes?: string | null;
  status: "PENDING" | "APPROVED" | "ACTIVE" | "REJECTED";
  rawStatus?: string;
  appliedAt: string;
  createdAt: string;
  updatedAt: string;
  optimistic?: boolean;
}

export interface MemberDonationReceiptInfo {
  id: string;
  receiptNumber: string;
  verificationCode: string;
  issuedAt: string;
  htmlUrl: string;
  downloadUrl: string;
  pdfUrl: string;
}

export interface MemberDonationItem {
  id: string;
  amount: number;
  currency: string;
  purpose: string;
  purposeId?: string | null;
  branch: string;
  paymentMethod: string;
  upiApp?: string | null;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED" | "EXPIRED" | "REFUNDED" | string;
  donorName?: string | null;
  donorEmail?: string | null;
  isAnonymous: boolean;
  createdAt: string;
  updatedAt: string;
  receipt?: MemberDonationReceiptInfo | null;
}

export type ToastType = "success" | "info" | "warning" | "error";

export interface PortalToast {
  id: string;
  message: string;
  type: ToastType;
}

export interface PrayerCreateInput {
  title: string;
  description: string;
  category: PrayerCategory;
  branch?: string | null;
  isAnonymous?: boolean;
}

export interface VolunteerCreateInput {
  type: "MINISTRY" | "NGO";
  ministry: string;
  branch: string;
  phone: string;
  availability: string[];
  skills?: string;
  experience?: string;
  contactMethod: "WhatsApp" | "Call" | "Email";
}

export interface ProfileUpdateInput {
  name?: string;
  phone?: string | null;
  address?: string | null;
  branch?: string | null;
  image?: string | null;
}

export interface MemberRealtimeContextValue {
  profile: MemberProfileData | null;
  prayers: MemberPrayerItem[];
  announcements: MemberAnnouncementItem[];
  events: MemberEventItem[];
  registeredEventIds: string[];
  registrations: MemberEventRegistrationItem[];
  volunteers: MemberVolunteerItem[];
  donations: MemberDonationItem[];
  activeBranch: string;
  setActiveBranch: (branch: string) => void;
  loading: boolean;
  syncing: boolean;
  connected: boolean;
  lastSyncedAt: Date | null;
  inFlightKeys: Set<string>;
  isActionPending: (key: string) => boolean;
  showToast: (message: string, type?: ToastType) => void;
  refreshNow: (silent?: boolean) => Promise<void>;
  submitPrayer: (input: PrayerCreateInput) => Promise<boolean>;
  updatePrayer: (id: string, data: Partial<PrayerCreateInput>) => Promise<boolean>;
  deletePrayer: (id: string) => Promise<boolean>;
  toggleEventRsvp: (eventId: string) => Promise<boolean>;
  submitVolunteer: (input: VolunteerCreateInput) => Promise<boolean>;
  withdrawVolunteer: (id: string, type?: "MINISTRY" | "NGO") => Promise<boolean>;
  updateProfile: (input: ProfileUpdateInput) => Promise<boolean>;
}

const MemberPortalContext = createContext<MemberRealtimeContextValue | null>(null);

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function parseApiJson<T>(res: Response): Promise<{ ok: boolean; data?: T; error?: string }> {
  try {
    const json = await res.json();
    if (!res.ok || json.success === false) {
      return { ok: false, error: json.error || `Request failed (${res.status})` };
    }
    return { ok: true, data: (json.data ?? json) as T };
  } catch {
    return { ok: false, error: `Invalid server response (${res.status})` };
  }
}

export function MemberPortalProvider({ children }: { children: React.ReactNode }) {
  const { user, mounted, updateUser } = useAuth();

  const [profile, setProfile] = useState<MemberProfileData | null>(null);
  const [prayers, setPrayers] = useState<MemberPrayerItem[]>([]);
  const [announcements, setAnnouncements] = useState<MemberAnnouncementItem[]>([]);
  const [events, setEvents] = useState<MemberEventItem[]>([]);
  const [registeredEventIds, setRegisteredEventIds] = useState<string[]>([]);
  const [registrations, setRegistrations] = useState<MemberEventRegistrationItem[]>([]);
  const [volunteers, setVolunteers] = useState<MemberVolunteerItem[]>([]);
  const [donations, setDonations] = useState<MemberDonationItem[]>([]);
  const [activeBranch, setActiveBranchState] = useState<string>("ALL");

  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [connected, setConnected] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [toasts, setToasts] = useState<PortalToast[]>([]);
  const [inFlightKeys, setInFlightKeys] = useState<Set<string>>(new Set());

  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const inFlightRef = useRef<Set<string>>(new Set());
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptRef = useRef<number>(0);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const isUnmountedRef = useRef<boolean>(false);

  const dismissToast = useCallback((id: string) => {
    const existing = toastTimersRef.current.get(id);
    if (existing) {
      clearTimeout(existing);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = "info") => {
      if (!message) return;
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
      const timer = setTimeout(() => {
        dismissToast(id);
      }, 4200);
      toastTimersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    isUnmountedRef.current = false;
    const timersMap = toastTimersRef.current;
    return () => {
      isUnmountedRef.current = true;
      timersMap.forEach((timer) => clearTimeout(timer));
      timersMap.clear();
    };
  }, []);

  const acquireLock = useCallback((key: string): boolean => {
    if (inFlightRef.current.has(key)) return false;
    inFlightRef.current.add(key);
    setInFlightKeys(new Set(inFlightRef.current));
    return true;
  }, []);

  const releaseLock = useCallback((key: string) => {
    if (inFlightRef.current.delete(key)) {
      setInFlightKeys(new Set(inFlightRef.current));
    }
  }, []);

  const isActionPending = useCallback(
    (key: string) => inFlightKeys.has(key),
    [inFlightKeys]
  );

  const broadcastSync = useCallback((domain: string) => {
    try {
      channelRef.current?.postMessage({ domain, ts: Date.now() });
    } catch {
      // BroadcastChannel optional
    }
  }, []);

  const refreshNow = useCallback(
    async (silent = true) => {
      if (!user?.uid) return;
      if (!silent) setSyncing(true);

      try {
        const branchQuery = encodeURIComponent(activeBranch || "ALL");
        const cacheBust = `t=${Date.now()}`;

        const results = await Promise.allSettled([
          fetch(`/api/member/profile?${cacheBust}`, { cache: "no-store" }),
          fetch(`/api/member/prayers?${cacheBust}`, { cache: "no-store" }),
          fetch(`/api/member/announcements?branch=${branchQuery}&${cacheBust}`, {
            cache: "no-store",
          }),
          fetch(`/api/member/events?${cacheBust}`, { cache: "no-store" }),
          fetch(`/api/member/volunteer?${cacheBust}`, { cache: "no-store" }),
          fetch(`/api/member/donations?${cacheBust}`, { cache: "no-store" }),
        ]);

        if (isUnmountedRef.current) return;

        const [profRes, prayRes, ancRes, evtRes, volRes, donRes] = results;

        if (profRes.status === "fulfilled" && profRes.value.ok) {
          const parsed = await parseApiJson<{ user: MemberProfileData }>(profRes.value);
          if (parsed.ok && parsed.data?.user) {
            setProfile(parsed.data.user);
          }
        }
        if (prayRes.status === "fulfilled" && prayRes.value.ok) {
          const parsed = await parseApiJson<{ prayers: MemberPrayerItem[] }>(prayRes.value);
          if (parsed.ok && Array.isArray(parsed.data?.prayers)) {
            setPrayers(parsed.data.prayers);
          }
        }
        if (ancRes.status === "fulfilled" && ancRes.value.ok) {
          const parsed = await parseApiJson<{ announcements: MemberAnnouncementItem[] }>(
            ancRes.value
          );
          if (parsed.ok && Array.isArray(parsed.data?.announcements)) {
            setAnnouncements(parsed.data.announcements);
          }
        }
        if (evtRes.status === "fulfilled" && evtRes.value.ok) {
          const parsed = await parseApiJson<{
            events: MemberEventItem[];
            registeredEventIds: string[];
            registrations: MemberEventRegistrationItem[];
          }>(evtRes.value);
          if (parsed.ok && parsed.data) {
            setEvents(parsed.data.events || []);
            setRegisteredEventIds(parsed.data.registeredEventIds || []);
            setRegistrations(parsed.data.registrations || []);
          }
        }
        if (volRes.status === "fulfilled" && volRes.value.ok) {
          const parsed = await parseApiJson<{ applications: MemberVolunteerItem[] }>(
            volRes.value
          );
          if (parsed.ok && Array.isArray(parsed.data?.applications)) {
            setVolunteers(parsed.data.applications);
          }
        }
        if (donRes.status === "fulfilled" && donRes.value.ok) {
          const parsed = await parseApiJson<{ donations: MemberDonationItem[] }>(donRes.value);
          if (parsed.ok && Array.isArray(parsed.data?.donations)) {
            setDonations(parsed.data.donations);
          }
        }

        setLastSyncedAt(new Date());
      } catch (err) {
        console.warn("[MemberPortal] Silent refresh warning:", err);
      } finally {
        if (!isUnmountedRef.current) {
          setLoading(false);
          setSyncing(false);
        }
      }
    },
    [user?.uid, activeBranch]
  );

  // Restore saved branch preference once mounted
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem("kcm_member_branch_filter");
      if (saved) setActiveBranchState(saved);
    } catch {
      // Ignore storage access failures
    }
  }, []);

  const setActiveBranch = useCallback((branch: string) => {
    const next = branch || "ALL";
    setActiveBranchState(next);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("kcm_member_branch_filter", next);
      } catch {
        // Ignore storage failures
      }
    }
  }, []);

  // Cross-tab BroadcastChannel listener
  useEffect(() => {
    if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
    const bc = new BroadcastChannel("kcm_member_portal_sync");
    channelRef.current = bc;
    bc.onmessage = () => {
      refreshNow(true);
    };
    return () => {
      bc.close();
      channelRef.current = null;
    };
  }, [refreshNow]);

  // Unified Vercel-safe SSE stream with exponential backoff + visibility/online resync
  useEffect(() => {
    if (!mounted || !user?.uid) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    const cleanupStream = () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };

    const connectSse = () => {
      if (cancelled || typeof EventSource === "undefined") return;
      cleanupStream();

      const streamUrl = `/api/member/stream?branch=${encodeURIComponent(activeBranch || "ALL")}`;
      const es = new EventSource(streamUrl);
      eventSourceRef.current = es;

      es.onopen = () => {
        if (cancelled) return;
        retryAttemptRef.current = 0;
        setConnected(true);
      };

      es.addEventListener("snapshot", (ev: MessageEvent) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(ev.data);
          if (payload.profile) setProfile(payload.profile);
          if (Array.isArray(payload.prayers)) setPrayers(payload.prayers);
          if (Array.isArray(payload.announcements)) setAnnouncements(payload.announcements);
          if (Array.isArray(payload.events)) setEvents(payload.events);
          if (Array.isArray(payload.registeredEventIds)) {
            setRegisteredEventIds(payload.registeredEventIds);
          }
          if (Array.isArray(payload.registrations)) {
            setRegistrations(payload.registrations);
          }
          if (Array.isArray(payload.volunteers)) setVolunteers(payload.volunteers);
          if (Array.isArray(payload.donations)) setDonations(payload.donations);
          setLastSyncedAt(new Date());
          setLoading(false);
          setConnected(true);
        } catch {
          // Ignore malformed event
        }
      });

      es.addEventListener("profile_update", (ev: MessageEvent) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(ev.data);
          if (payload.profile) {
            setProfile(payload.profile);
            updateUser?.({
              name: payload.profile.name,
              image: payload.profile.image || null,
            });
            setLastSyncedAt(new Date());
          }
        } catch {}
      });

      es.addEventListener("prayer_update", (ev: MessageEvent) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(ev.data);
          if (Array.isArray(payload.prayers)) {
            setPrayers(payload.prayers);
            setLastSyncedAt(new Date());
          }
          if (Array.isArray(payload.changedStatuses)) {
            payload.changedStatuses.forEach(
              (chg: { title: string; status: string }) => {
                const label =
                  chg.status === "ANSWERED"
                    ? "Praise God! Prayer marked Answered"
                    : chg.status === "PRAYING"
                    ? "Pastoral team is actively praying"
                    : `Prayer status updated: ${chg.status}`;
                showToast(`${label}: "${chg.title}"`, "success");
              }
            );
          }
        } catch {}
      });

      es.addEventListener("announcement_update", (ev: MessageEvent) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(ev.data);
          if (Array.isArray(payload.announcements)) {
            setAnnouncements((prev) => {
              if (payload.announcements.length > prev.length && prev.length > 0) {
                showToast("New church announcement posted!", "info");
              }
              return payload.announcements;
            });
            setLastSyncedAt(new Date());
          }
        } catch {}
      });

      es.addEventListener("event_update", (ev: MessageEvent) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(ev.data);
          if (Array.isArray(payload.events)) setEvents(payload.events);
          if (Array.isArray(payload.registeredEventIds)) {
            setRegisteredEventIds(payload.registeredEventIds);
          }
          if (Array.isArray(payload.registrations)) {
            setRegistrations(payload.registrations);
          }
          setLastSyncedAt(new Date());
        } catch {}
      });

      es.addEventListener("volunteer_update", (ev: MessageEvent) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(ev.data);
          if (Array.isArray(payload.volunteers)) {
            setVolunteers(payload.volunteers);
            setLastSyncedAt(new Date());
          }
          if (Array.isArray(payload.changedStatuses)) {
            payload.changedStatuses.forEach(
              (chg: { ministry: string; status: string }) => {
                showToast(
                  `Volunteer update (${chg.ministry}): ${chg.status}`,
                  chg.status === "REJECTED" ? "warning" : "success"
                );
              }
            );
          }
        } catch {}
      });

      es.addEventListener("donation_update", (ev: MessageEvent) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(ev.data);
          if (Array.isArray(payload.donations)) {
            setDonations(payload.donations);
            setLastSyncedAt(new Date());
          }
          if (Array.isArray(payload.newlyCompleted)) {
            payload.newlyCompleted.forEach(
              (d: { amount: number; receiptNumber?: string | null }) => {
                showToast(
                  `Donation of ₹${Number(d.amount).toLocaleString("en-IN")} confirmed!${
                    d.receiptNumber ? ` Receipt ${d.receiptNumber} ready.` : " Receipt ready."
                  }`,
                  "success"
                );
              }
            );
          }
        } catch {}
      });

      es.addEventListener("reconnect", () => {
        if (cancelled) return;
        cleanupStream();
        reconnectTimerRef.current = setTimeout(connectSse, 300);
      });

      es.onerror = () => {
        if (cancelled) return;
        setConnected(false);
        cleanupStream();
        const attempt = retryAttemptRef.current;
        retryAttemptRef.current = Math.min(attempt + 1, 5);
        const backoff = Math.min(1500 * Math.pow(2, attempt), 20_000);
        reconnectTimerRef.current = setTimeout(() => {
          refreshNow(true);
          connectSse();
        }, backoff);
      };
    };

    refreshNow(true);
    connectSse();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshNow(true);
        if (!eventSourceRef.current || eventSourceRef.current.readyState === EventSource.CLOSED) {
          retryAttemptRef.current = 0;
          connectSse();
        }
      }
    };

    const handleOnline = () => {
      refreshNow(true);
      retryAttemptRef.current = 0;
      connectSse();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("online", handleOnline);

    return () => {
      cancelled = true;
      cleanupStream();
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("online", handleOnline);
    };
  }, [mounted, user?.uid, activeBranch, refreshNow, showToast, updateUser]);

  // ─── Optimistic Mutations with Automatic Rollback ───────────────────────────

  const submitPrayer = useCallback(
    async (input: PrayerCreateInput): Promise<boolean> => {
      if (!user?.uid) return false;
      const lockKey = "prayer:create";
      if (!acquireLock(lockKey)) return false;

      const tempId = `opt_prayer_${Date.now()}`;
      const prevSnapshot = prayers;
      const optimisticItem: MemberPrayerItem = {
        id: tempId,
        userId: user.uid,
        title: input.title.trim(),
        description: input.description.trim(),
        category: input.category,
        branch: input.branch || profile?.branch || null,
        isAnonymous: Boolean(input.isAnonymous),
        status: "PENDING",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        optimistic: true,
      };

      setPrayers((prev) => [optimisticItem, ...prev]);

      try {
        const res = await fetch("/api/member/prayers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...input,
            idempotencyKey: makeIdempotencyKey("prayer"),
          }),
        });
        const parsed = await parseApiJson<{ prayer: MemberPrayerItem }>(res);
        if (!parsed.ok || !parsed.data?.prayer) {
          throw new Error(parsed.error || "Failed to submit prayer request");
        }
        const saved = parsed.data.prayer;
        setPrayers((prev) => [
          saved,
          ...prev.filter((p) => p.id !== tempId && p.id !== saved.id),
        ]);
        broadcastSync("prayers");
        showToast("Prayer request submitted to pastoral team!", "success");
        return true;
      } catch (err) {
        setPrayers(prevSnapshot);
        showToast((err as Error).message || "Failed to submit prayer request", "error");
        return false;
      } finally {
        releaseLock(lockKey);
      }
    },
    [user?.uid, prayers, profile?.branch, acquireLock, releaseLock, broadcastSync, showToast]
  );

  const updatePrayer = useCallback(
    async (id: string, data: Partial<PrayerCreateInput>): Promise<boolean> => {
      const lockKey = `prayer:update:${id}`;
      if (!acquireLock(lockKey)) return false;

      const prevSnapshot = prayers;
      setPrayers((prev) =>
        prev.map((p) => (p.id === id ? { ...p, ...data, optimistic: true } : p))
      );

      try {
        const res = await fetch("/api/member/prayers", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, ...data }),
        });
        const parsed = await parseApiJson<{ prayer: MemberPrayerItem }>(res);
        if (!parsed.ok || !parsed.data?.prayer) {
          throw new Error(parsed.error || "Failed to update prayer request");
        }
        setPrayers((prev) =>
          prev.map((p) => (p.id === id ? parsed.data!.prayer : p))
        );
        broadcastSync("prayers");
        showToast("Prayer request updated!", "success");
        return true;
      } catch (err) {
        setPrayers(prevSnapshot);
        showToast((err as Error).message || "Failed to update prayer request", "error");
        return false;
      } finally {
        releaseLock(lockKey);
      }
    },
    [prayers, acquireLock, releaseLock, broadcastSync, showToast]
  );

  const deletePrayer = useCallback(
    async (id: string): Promise<boolean> => {
      const lockKey = `prayer:delete:${id}`;
      if (!acquireLock(lockKey)) return false;

      const prevSnapshot = prayers;
      setPrayers((prev) => prev.filter((p) => p.id !== id));

      try {
        const res = await fetch(`/api/member/prayers?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const parsed = await parseApiJson<{ id: string }>(res);
        if (!parsed.ok) {
          throw new Error(parsed.error || "Failed to delete prayer request");
        }
        broadcastSync("prayers");
        showToast("Prayer request removed.", "info");
        return true;
      } catch (err) {
        setPrayers(prevSnapshot);
        showToast((err as Error).message || "Failed to delete prayer request", "error");
        return false;
      } finally {
        releaseLock(lockKey);
      }
    },
    [prayers, acquireLock, releaseLock, broadcastSync, showToast]
  );

  const toggleEventRsvp = useCallback(
    async (eventId: string): Promise<boolean> => {
      if (!user?.uid) return false;
      const lockKey = `event:rsvp:${eventId}`;
      if (!acquireLock(lockKey)) return false;

      const isCurrentlyRegistered = registeredEventIds.includes(eventId);
      const prevIds = registeredEventIds;
      const prevRegs = registrations;
      const prevEvents = events;

      if (isCurrentlyRegistered) {
        setRegisteredEventIds((prev) => prev.filter((id) => id !== eventId));
        setRegistrations((prev) => prev.filter((r) => r.eventId !== eventId));
        setEvents((prev) =>
          prev.map((e) =>
            e.id === eventId && typeof e.remainingSeats === "number"
              ? { ...e, remainingSeats: e.remainingSeats + 1 }
              : e
          )
        );
      } else {
        setRegisteredEventIds((prev) => [...prev, eventId]);
        setEvents((prev) =>
          prev.map((e) =>
            e.id === eventId && typeof e.remainingSeats === "number" && e.remainingSeats > 0
              ? { ...e, remainingSeats: e.remainingSeats - 1 }
              : e
          )
        );
      }

      try {
        if (isCurrentlyRegistered) {
          const res = await fetch(
            `/api/member/events?eventId=${encodeURIComponent(eventId)}`,
            { method: "DELETE" }
          );
          const parsed = await parseApiJson<{ status: string }>(res);
          if (!parsed.ok) {
            throw new Error(parsed.error || "Could not cancel RSVP");
          }
          broadcastSync("events");
          showToast("Event RSVP cancelled.", "info");
        } else {
          const res = await fetch("/api/member/events", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              eventId,
              branch: activeBranch !== "ALL" ? activeBranch : profile?.branch || undefined,
              idempotencyKey: makeIdempotencyKey(`rsvp_${eventId}`),
            }),
          });
          const parsed = await parseApiJson<{
            registration: MemberEventRegistrationItem;
            waitlisted?: boolean;
          }>(res);
          if (!parsed.ok || !parsed.data?.registration) {
            throw new Error(parsed.error || "Could not complete RSVP");
          }
          const reg = parsed.data.registration;
          setRegistrations((prev) => [
            ...prev.filter((r) => r.eventId !== eventId),
            reg,
          ]);
          broadcastSync("events");
          showToast(
            parsed.data.waitlisted
              ? "Added to event waitlist! We'll notify you if a spot opens."
              : "Seat reserved! Your QR pass is ready.",
            "success"
          );
        }
        refreshNow(true);
        return true;
      } catch (err) {
        setRegisteredEventIds(prevIds);
        setRegistrations(prevRegs);
        setEvents(prevEvents);
        showToast((err as Error).message || "RSVP update failed", "error");
        return false;
      } finally {
        releaseLock(lockKey);
      }
    },
    [
      user?.uid,
      registeredEventIds,
      registrations,
      events,
      activeBranch,
      profile?.branch,
      acquireLock,
      releaseLock,
      broadcastSync,
      showToast,
      refreshNow,
    ]
  );

  const submitVolunteer = useCallback(
    async (input: VolunteerCreateInput): Promise<boolean> => {
      if (!user?.uid) return false;
      const lockKey = "volunteer:create";
      if (!acquireLock(lockKey)) return false;

      const tempId = `opt_vol_${Date.now()}`;
      const prevSnapshot = volunteers;
      const optimisticItem: MemberVolunteerItem = {
        id: tempId,
        type: input.type,
        memberId: user.uid,
        name: profile?.name || user.name || "Member",
        email: profile?.email || user.email || "",
        phone: input.phone,
        ministry: input.ministry,
        branch: input.branch,
        availability: input.availability,
        skills: input.skills || "",
        experience: input.experience || "",
        contactMethod: input.contactMethod,
        status: "PENDING",
        appliedAt: new Date().toISOString().slice(0, 10),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        optimistic: true,
      };

      setVolunteers((prev) => [optimisticItem, ...prev]);

      try {
        const res = await fetch("/api/member/volunteer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...input,
            idempotencyKey: makeIdempotencyKey("vol"),
          }),
        });
        const parsed = await parseApiJson<{ application: MemberVolunteerItem }>(res);
        if (!parsed.ok || !parsed.data?.application) {
          throw new Error(parsed.error || "Failed to submit volunteer application");
        }
        const saved = parsed.data.application;
        setVolunteers((prev) => [
          saved,
          ...prev.filter((v) => v.id !== tempId && v.id !== saved.id),
        ]);
        broadcastSync("volunteers");
        showToast("Volunteer application submitted to ministry coordinators!", "success");
        return true;
      } catch (err) {
        setVolunteers(prevSnapshot);
        showToast((err as Error).message || "Submission failed", "error");
        return false;
      } finally {
        releaseLock(lockKey);
      }
    },
    [user, volunteers, profile, acquireLock, releaseLock, broadcastSync, showToast]
  );

  const withdrawVolunteer = useCallback(
    async (id: string, type?: "MINISTRY" | "NGO"): Promise<boolean> => {
      const lockKey = `volunteer:delete:${id}`;
      if (!acquireLock(lockKey)) return false;

      const prevSnapshot = volunteers;
      setVolunteers((prev) => prev.filter((v) => v.id !== id));

      try {
        const query = `id=${encodeURIComponent(id)}${type ? `&type=${encodeURIComponent(type)}` : ""}`;
        const res = await fetch(`/api/member/volunteer?${query}`, { method: "DELETE" });
        const parsed = await parseApiJson<{ id: string }>(res);
        if (!parsed.ok) {
          throw new Error(parsed.error || "Failed to withdraw volunteer application");
        }
        broadcastSync("volunteers");
        showToast("Volunteer application withdrawn.", "info");
        return true;
      } catch (err) {
        setVolunteers(prevSnapshot);
        showToast((err as Error).message || "Failed to withdraw application", "error");
        return false;
      } finally {
        releaseLock(lockKey);
      }
    },
    [volunteers, acquireLock, releaseLock, broadcastSync, showToast]
  );

  const updateProfile = useCallback(
    async (input: ProfileUpdateInput): Promise<boolean> => {
      if (!user?.uid) return false;
      const lockKey = "profile:update";
      if (!acquireLock(lockKey)) return false;

      const prevProfile = profile;
      if (profile) {
        setProfile({
          ...profile,
          name: input.name ?? profile.name,
          phone: input.phone !== undefined ? input.phone || "" : profile.phone,
          address: input.address !== undefined ? input.address || "" : profile.address,
          branch: input.branch !== undefined ? input.branch || profile.branch : profile.branch,
          image: input.image !== undefined ? input.image || "" : profile.image,
        });
      }

      try {
        const res = await fetch("/api/member/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...input,
            expectedUpdatedAt: profile?.updatedAt || undefined,
          }),
        });
        const parsed = await parseApiJson<{ user: MemberProfileData }>(res);
        if (!parsed.ok || !parsed.data?.user) {
          if (res.status === 409) {
            await refreshNow(true);
          }
          throw new Error(parsed.error || "Failed to save profile");
        }
        const saved = parsed.data.user;
        setProfile(saved);
        updateUser?.({
          name: saved.name,
          image: saved.image || null,
        });
        broadcastSync("profile");
        showToast("Member profile updated and synced!", "success");
        return true;
      } catch (err) {
        setProfile(prevProfile);
        showToast((err as Error).message || "Failed to save profile", "error");
        return false;
      } finally {
        releaseLock(lockKey);
      }
    },
    [user?.uid, profile, acquireLock, releaseLock, updateUser, broadcastSync, showToast]
  );

  const value = useMemo<MemberRealtimeContextValue>(
    () => ({
      profile,
      prayers,
      announcements,
      events,
      registeredEventIds,
      registrations,
      volunteers,
      donations,
      activeBranch,
      setActiveBranch,
      loading,
      syncing,
      connected,
      lastSyncedAt,
      inFlightKeys,
      isActionPending,
      showToast,
      refreshNow,
      submitPrayer,
      updatePrayer,
      deletePrayer,
      toggleEventRsvp,
      submitVolunteer,
      withdrawVolunteer,
      updateProfile,
    }),
    [
      profile,
      prayers,
      announcements,
      events,
      registeredEventIds,
      registrations,
      volunteers,
      donations,
      activeBranch,
      setActiveBranch,
      loading,
      syncing,
      connected,
      lastSyncedAt,
      inFlightKeys,
      isActionPending,
      showToast,
      refreshNow,
      submitPrayer,
      updatePrayer,
      deletePrayer,
      toggleEventRsvp,
      submitVolunteer,
      withdrawVolunteer,
      updateProfile,
    ]
  );

  return (
    <MemberPortalContext.Provider value={value}>
      {children}

      {/* Unified Floating Toast Queue */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-[9999] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
        >
          {toasts.map((t) => {
            const styles =
              t.type === "success"
                ? "bg-emerald-600 text-white border-emerald-400/50"
                : t.type === "error"
                ? "bg-rose-600 text-white border-rose-400/50"
                : t.type === "warning"
                ? "bg-amber-600 text-white border-amber-400/50"
                : "bg-slate-900/95 dark:bg-gray-800/95 text-white border-purple-500/40";
            const Icon =
              t.type === "success"
                ? CheckCircle2
                : t.type === "error"
                ? AlertCircle
                : t.type === "warning"
                ? AlertTriangle
                : Info;

            return (
              <div
                key={t.id}
                role="status"
                className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-2xl border backdrop-blur-md text-xs sm:text-sm font-bold animate-in fade-in slide-in-from-bottom-3 duration-200 ${styles}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 leading-snug">{t.message}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Dismiss notification"
                  className="p-0.5 rounded-lg hover:bg-white/15 transition-colors shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </MemberPortalContext.Provider>
  );
}

export function useMemberPortalContext() {
  return useContext(MemberPortalContext);
}
