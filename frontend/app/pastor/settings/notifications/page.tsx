"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  Heart,
  IndianRupee,
  Calendar,
  Save,
  Send,
  CheckCheck,
  Loader2,
  AlertCircle,
} from "lucide-react";

interface NotificationPreference {
  id: string;
  urgentPrayerAlertsEnabled: boolean;
  donationTitheAlertsEnabled: boolean;
  eventServiceRemindersEnabled: boolean;
  highValueDonationThresholdInr: number;
  reminderLeadHours: number;
  whatsappEnabled: boolean;
  smsEnabled: boolean;
  emailEnabled: boolean;
  inAppBellEnabled: boolean;
  targetPhone: string;
  targetEmail: string;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
  urgentBypassQuietHours: boolean;
  updatedAt: string;
}

interface PastoralAlertLog {
  id: string;
  alertType: string;
  channel: "WHATSAPP" | "SMS" | "EMAIL" | "IN_APP";
  title: string;
  message: string;
  deliveryStatus: "DELIVERED" | "QUEUED" | "FAILED";
  isRead: boolean;
  createdAt: string;
}

export default function PastorNotificationSettingsPage() {
  const [preference, setPreference] = useState<NotificationPreference | null>(null);
  const [logs, setLogs] = useState<PastoralAlertLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Form state
  const [urgentPrayerAlertsEnabled, setUrgentPrayerAlertsEnabled] = useState(true);
  const [donationTitheAlertsEnabled, setDonationTitheAlertsEnabled] = useState(true);
  const [eventServiceRemindersEnabled, setEventServiceRemindersEnabled] = useState(true);
  const [highValueDonationThresholdInr, setHighValueDonationThresholdInr] = useState(5000);
  const [reminderLeadHours, setReminderLeadHours] = useState(24);
  const [whatsappEnabled, setWhatsappEnabled] = useState(true);
  const [smsEnabled, setSmsEnabled] = useState(true);
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [inAppBellEnabled, setInAppBellEnabled] = useState(true);
  const [targetPhone, setTargetPhone] = useState("+91 97040 90069");
  const [targetEmail, setTargetEmail] = useState("kingofchristministries23@gmail.com");
  const [quietHoursStart, setQuietHoursStart] = useState("22:30");
  const [quietHoursEnd, setQuietHoursEnd] = useState("06:00");
  const [urgentBypassQuietHours, setUrgentBypassQuietHours] = useState(true);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchNotifications = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/settings/notifications", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        if (data.preference) {
          const p: NotificationPreference = data.preference;
          setPreference(p);
          setUrgentPrayerAlertsEnabled(p.urgentPrayerAlertsEnabled);
          setDonationTitheAlertsEnabled(p.donationTitheAlertsEnabled);
          setEventServiceRemindersEnabled(p.eventServiceRemindersEnabled);
          setHighValueDonationThresholdInr(p.highValueDonationThresholdInr);
          setReminderLeadHours(p.reminderLeadHours);
          setWhatsappEnabled(p.whatsappEnabled);
          setSmsEnabled(p.smsEnabled);
          setEmailEnabled(p.emailEnabled);
          setInAppBellEnabled(p.inAppBellEnabled);
          setTargetPhone(p.targetPhone);
          setTargetEmail(p.targetEmail);
          setQuietHoursStart(p.quietHoursStart || "22:30");
          setQuietHoursEnd(p.quietHoursEnd || "06:00");
          setUrgentBypassQuietHours(p.urgentBypassQuietHours);
        }
        setLogs(data.logs || []);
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
    fetchNotifications();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchNotifications();
    }, 10_000);

    const handleFocus = () => fetchNotifications();
    window.addEventListener("focus", handleFocus);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchNotifications]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!preference) return;
    setSaving(true);
    setError(null);

    try {
      const res = await fetch("/api/pastor/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          urgentPrayerAlertsEnabled,
          donationTitheAlertsEnabled,
          eventServiceRemindersEnabled,
          highValueDonationThresholdInr: Number(highValueDonationThresholdInr) || 5000,
          reminderLeadHours: Number(reminderLeadHours) || 24,
          whatsappEnabled,
          smsEnabled,
          emailEnabled,
          inAppBellEnabled,
          targetPhone,
          targetEmail,
          quietHoursStart,
          quietHoursEnd,
          urgentBypassQuietHours,
          updatedAt: preference.updatedAt,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setError(data?.error || "Failed to save notification preferences.");
        return;
      }
      setPreference(data.preference);
      showToast("Notification & alert preferences saved.");
    } catch {
      setError("Network error while saving preferences.");
    } finally {
      setSaving(false);
    }
  };

  const handleSendTestAlert = async () => {
    setTesting(true);
    try {
      const res = await fetch("/api/pastor/settings/notifications/test", {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok && data?.success) {
        showToast(`Dispatched test alert across ${data.dispatchedCount} channel(s).`);
        await fetchNotifications();
      }
    } finally {
      setTesting(false);
    }
  };

  const handleMarkAllRead = async () => {
    const res = await fetch("/api/pastor/settings/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAllRead: true }),
    });
    if (res.ok) {
      showToast("All alerts marked as read.");
      await fetchNotifications();
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto p-4 md:p-6 pb-24 md:pb-10 space-y-5">
      {toast && (
        <div className="fixed bottom-20 md:bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold shadow-lg">
          {toast}
        </div>
      )}

      {/* Header Card */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 md:p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-lg md:text-xl font-bold text-slate-900 dark:text-white">
            Pastoral Notification &amp; Alert Preferences
          </h1>
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
            ALERTS CONFIG
          </span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Configure instant SMS, WhatsApp alerts, and email notifications for urgent prayer requests &amp; offerings
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSaveSettings} className="space-y-5">
        {/* Card 1: Pastoral Notification & Alert Preferences */}
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Bell className="w-4 h-4 text-indigo-600" />
            <span>Pastoral Notification &amp; Alert Preferences</span>
          </div>

          <label className="flex items-center justify-between p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/[0.06] cursor-pointer">
            <div className="flex items-start gap-3">
              <Heart className="w-4 h-4 text-rose-500 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Urgent Prayer Notifications
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Receive immediate SMS/push alert for urgent prayer requests
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={urgentPrayerAlertsEnabled}
              onChange={(e) => setUrgentPrayerAlertsEnabled(e.target.checked)}
              className="w-4 h-4 accent-indigo-600"
            />
          </label>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/[0.06] space-y-3">
            <label className="flex items-center justify-between cursor-pointer">
              <div className="flex items-start gap-3">
                <IndianRupee className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Donation &amp; Tithe Alerts
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Notify pastor on high-value donations &amp; UPI verifications
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={donationTitheAlertsEnabled}
                onChange={(e) => setDonationTitheAlertsEnabled(e.target.checked)}
                className="w-4 h-4 accent-indigo-600"
              />
            </label>
            <div className="pl-7 flex items-center gap-2 text-xs">
              <span className="text-slate-500">Threshold (₹ INR):</span>
              <input
                type="number"
                min={100}
                value={highValueDonationThresholdInr}
                onChange={(e) =>
                  setHighValueDonationThresholdInr(parseInt(e.target.value, 10) || 5000)
                }
                className="w-28 px-2.5 py-1 rounded-lg bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] font-bold"
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/[0.06] space-y-3">
            <label className="flex items-center justify-between cursor-pointer">
              <div className="flex items-start gap-3">
                <Calendar className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Event &amp; Service Reminders
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Send upcoming service notifications to ministry leaders
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={eventServiceRemindersEnabled}
                onChange={(e) => setEventServiceRemindersEnabled(e.target.checked)}
                className="w-4 h-4 accent-indigo-600"
              />
            </label>
            <div className="pl-7 flex items-center gap-2 text-xs">
              <span className="text-slate-500">Lead Time:</span>
              <select
                value={reminderLeadHours}
                onChange={(e) => setReminderLeadHours(parseInt(e.target.value, 10))}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08]"
              >
                <option value={2}>2 hours before</option>
                <option value={12}>12 hours before</option>
                <option value={24}>24 hours before</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving || loading}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>Save Settings</span>
          </button>
        </div>

        {/* Card 2: Delivery Channels & Recipient Routing */}
        <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Delivery Channels &amp; Recipient Routing
          </h2>

          <div className="flex flex-wrap gap-2">
            {[
              { label: "WhatsApp Business", val: whatsappEnabled, set: setWhatsappEnabled },
              { label: "SMS Gateway", val: smsEnabled, set: setSmsEnabled },
              { label: "Email Digest", val: emailEnabled, set: setEmailEnabled },
              { label: "In-App Bell", val: inAppBellEnabled, set: setInAppBellEnabled },
            ].map((ch) => (
              <button
                key={ch.label}
                type="button"
                onClick={() => ch.set(!ch.val)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                  ch.val
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 dark:bg-white/[0.04] text-slate-500"
                }`}
              >
                {ch.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="tel"
              value={targetPhone}
              onChange={(e) => setTargetPhone(e.target.value)}
              placeholder="Recipient Phone"
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            />
            <input
              type="email"
              value={targetEmail}
              onChange={(e) => setTargetEmail(e.target.value)}
              placeholder="Recipient Email"
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500">Quiet Hours:</span>
              <input
                type="time"
                value={quietHoursStart}
                onChange={(e) => setQuietHoursStart(e.target.value)}
                className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08]"
              />
              <span>to</span>
              <input
                type="time"
                value={quietHoursEnd}
                onChange={(e) => setQuietHoursEnd(e.target.value)}
                className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08]"
              />
            </div>

            <label className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={urgentBypassQuietHours}
                onChange={(e) => setUrgentBypassQuietHours(e.target.checked)}
              />
              <span>Allow Critical Prayer Alerts During Quiet Hours</span>
            </label>
          </div>
        </div>
      </form>

      {/* Card 3: Test Dispatch & Recent Alert History */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Test Dispatch &amp; Recent Alert History
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] text-xs font-semibold inline-flex items-center gap-1"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark All Read</span>
            </button>
            <button
              type="button"
              disabled={testing}
              onClick={handleSendTestAlert}
              className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Send Test Alert</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
          {logs.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No recent alerts dispatched.</p>
          ) : (
            logs.map((log) => (
              <div key={log.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-600 text-[10px] font-bold">
                      {log.channel}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">{log.title}</span>
                  </div>
                  <p className="text-slate-500 mt-0.5 truncate">{log.message}</p>
                </div>
                <div className="text-right shrink-0">
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                    {log.deliveryStatus}
                  </span>
                  <p className="text-[10px] text-slate-400 mt-1">
                    {new Date(log.createdAt).toLocaleTimeString()}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
