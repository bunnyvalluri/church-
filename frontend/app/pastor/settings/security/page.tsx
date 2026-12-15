"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Shield,
  Lock,
  Clock,
  FileText,
  Save,
  KeyRound,
  Monitor,
  LogOut,
  Activity,
  Loader2,
  AlertTriangle,
  AlertCircle,
} from "lucide-react";

interface SecurityPolicy {
  id: string;
  twoFactorEnabled: boolean;
  twoFactorChannel: "EMAIL_OTP" | "AUTHENTICATOR_TOTP";
  autoSessionTimeoutEnabled: boolean;
  timeoutMinutes: number;
  auditLoggingEnabled: boolean;
  passwordUpdatedAt: string;
  updatedAt: string;
}

interface ActiveSession {
  id: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
  expiresAt: string;
}

interface SecurityEventItem {
  id: string;
  eventType: string;
  ipAddress?: string | null;
  metadata?: string | null;
  createdAt: string;
}

export default function PastorSecuritySettingsPage() {
  const [policy, setPolicy] = useState<SecurityPolicy | null>(null);
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string>("");
  const [auditEvents, setAuditEvents] = useState<SecurityEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Policy toggles
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(true);
  const [twoFactorChannel, setTwoFactorChannel] = useState<"EMAIL_OTP" | "AUTHENTICATOR_TOTP">("EMAIL_OTP");
  const [autoSessionTimeoutEnabled, setAutoSessionTimeoutEnabled] = useState(true);
  const [auditLoggingEnabled, setAuditLoggingEnabled] = useState(true);

  // Password rotation
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rotatingPwd, setRotatingPwd] = useState(false);

  // Audit filter
  const [auditFilter, setAuditFilter] = useState<"ALL" | "SECURITY" | "FINANCE" | "MEMBER">("ALL");

  // Confirmation modal
  const [confirmDisable, setConfirmDisable] = useState<"2FA" | "AUDIT" | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchSecurityData = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pastor/settings/security", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        if (data.policy) {
          setPolicy(data.policy);
          setTwoFactorEnabled(data.policy.twoFactorEnabled);
          setTwoFactorChannel(data.policy.twoFactorChannel || "EMAIL_OTP");
          setAutoSessionTimeoutEnabled(data.policy.autoSessionTimeoutEnabled);
          setAuditLoggingEnabled(data.policy.auditLoggingEnabled);
        }
        setCurrentSessionId(data.currentSessionId || "");
        setSessions(data.sessions || []);
        setAuditEvents(data.auditEvents || []);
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
    fetchSecurityData();

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchSecurityData();
    }, 10_000);

    const handleFocus = () => fetchSecurityData();
    window.addEventListener("focus", handleFocus);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchSecurityData]);

  const handleSavePolicy = async () => {
    if (!policy) return;
    setSaving(true);
    setError(null);

    try {
      const res = await fetch("/api/pastor/settings/security", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          twoFactorEnabled,
          twoFactorChannel,
          autoSessionTimeoutEnabled,
          auditLoggingEnabled,
          updatedAt: policy.updatedAt,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setError(data?.error || "Failed to save security policy.");
        return;
      }
      setPolicy(data.policy);
      showToast("Security & access control settings saved.");
      await fetchSecurityData();
    } catch {
      setError("Network error while saving security settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleRotatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    setRotatingPwd(true);
    try {
      const res = await fetch("/api/pastor/settings/security/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setError(data?.error || "Failed to update password.");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showToast("Password updated and other sessions revoked.");
      await fetchSecurityData();
    } finally {
      setRotatingPwd(false);
    }
  };

  const handleRevokeSession = async (id: string) => {
    const res = await fetch(`/api/pastor/settings/security/sessions/${id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      showToast("Session revoked.");
      await fetchSecurityData();
    }
  };

  const handleRevokeOthers = async () => {
    const res = await fetch("/api/pastor/settings/security/sessions/revoke-others", {
      method: "POST",
    });
    if (res.ok) {
      showToast("All other devices signed out.");
      await fetchSecurityData();
    }
  };

  const filteredAuditEvents = useMemo(() => {
    return auditEvents.filter((ev) => {
      if (auditFilter === "ALL") return true;
      const meta = (ev.metadata || "").toUpperCase();
      if (auditFilter === "FINANCE") return meta.includes("FINANCIAL");
      if (auditFilter === "MEMBER") return meta.includes("MEMBER");
      return ev.eventType.includes("LOGIN") || meta.includes("SECURITY") || meta.includes("PASSWORD");
    });
  }, [auditEvents, auditFilter]);

  const pwdStrength = useMemo(() => {
    if (!newPassword) return 0;
    let score = 0;
    if (newPassword.length >= 8) score += 25;
    if (/[A-Z]/.test(newPassword)) score += 25;
    if (/[0-9]/.test(newPassword)) score += 25;
    if (/[^A-Za-z0-9]/.test(newPassword)) score += 25;
    return score;
  }, [newPassword]);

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
            Security &amp; Access Control Settings
          </h1>
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
            ACCESS CONTROL
          </span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Manage password credentials, two-factor authentication (2FA), session tokens, and pastoral audit logs
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Card 1: Security & Access Control Settings */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Shield className="w-4 h-4 text-indigo-600" />
          <span>Security &amp; Access Control Settings</span>
        </div>

        <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/[0.06] space-y-3">
          <label className="flex items-center justify-between cursor-pointer">
            <div className="flex items-start gap-3">
              <Lock className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Two-Factor Authentication (2FA)
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Require SMS or authenticator code for login
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={twoFactorEnabled}
              onChange={(e) => {
                if (!e.target.checked) setConfirmDisable("2FA");
                else setTwoFactorEnabled(true);
              }}
              className="w-4 h-4 accent-indigo-600"
            />
          </label>
          {twoFactorEnabled && (
            <div className="flex gap-2 pl-7">
              {(["EMAIL_OTP", "AUTHENTICATOR_TOTP"] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setTwoFactorChannel(ch)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold ${
                    twoFactorChannel === ch
                      ? "bg-indigo-600 text-white"
                      : "bg-white dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/[0.08]"
                  }`}
                >
                  {ch === "EMAIL_OTP" ? "Email OTP" : "Authenticator App"}
                </button>
              ))}
            </div>
          )}
        </div>

        <label className="flex items-center justify-between p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/[0.06] cursor-pointer">
          <div className="flex items-start gap-3">
            <Clock className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Automatic Session Timeout
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Automatically sign out inactive pastoral accounts after 30 minutes
              </p>
            </div>
          </div>
          <input
            type="checkbox"
            checked={autoSessionTimeoutEnabled}
            onChange={(e) => setAutoSessionTimeoutEnabled(e.target.checked)}
            className="w-4 h-4 accent-indigo-600"
          />
        </label>

        <label className="flex items-center justify-between p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/[0.06] cursor-pointer">
          <div className="flex items-start gap-3">
            <FileText className="w-4 h-4 text-indigo-500 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Pastoral Audit Logging
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Record member request approvals and financial ledger changes for security
              </p>
            </div>
          </div>
          <input
            type="checkbox"
            checked={auditLoggingEnabled}
            onChange={(e) => {
              if (!e.target.checked) setConfirmDisable("AUDIT");
              else setAuditLoggingEnabled(true);
            }}
            className="w-4 h-4 accent-indigo-600"
          />
        </label>

        <button
          type="button"
          disabled={saving || loading}
          onClick={handleSavePolicy}
          className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>Save Settings</span>
        </button>
      </div>

      {/* Card 2: Password Credentials */}
      <form
        onSubmit={handleRotatePassword}
        className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <KeyRound className="w-4 h-4 text-indigo-600" />
            <span>Password Credentials</span>
          </div>
          {policy?.passwordUpdatedAt && (
            <span className="text-[11px] text-slate-400">
              Last updated: {new Date(policy.passwordUpdatedAt).toLocaleDateString()}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current Password"
            className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            required
          />
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New Password"
            className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            required
          />
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm New Password"
            className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            required
          />
        </div>

        {newPassword && (
          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
            <div
              className={`h-full transition-all ${
                pwdStrength >= 75 ? "bg-emerald-500" : pwdStrength >= 50 ? "bg-amber-500" : "bg-rose-500"
              }`}
              style={{ width: `${pwdStrength}%` }}
            />
          </div>
        )}

        <button
          type="submit"
          disabled={rotatingPwd}
          className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
        >
          {rotatingPwd && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>Rotate Password</span>
        </button>
      </form>

      {/* Card 3: Active Session Tokens */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Monitor className="w-4 h-4 text-emerald-600" />
            <span>Active Session Tokens ({sessions.length})</span>
          </div>
          {sessions.length > 1 && (
            <button
              type="button"
              onClick={handleRevokeOthers}
              className="text-xs font-bold text-rose-600 hover:underline inline-flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out All Other Devices</span>
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
          {sessions.map((s) => {
            const isCurrent = s.id === currentSessionId;
            return (
              <div key={s.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-white truncate">
                      {s.ipAddress || "Unknown IP"}
                    </span>
                    {isCurrent && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                        Current Session
                      </span>
                    )}
                  </div>
                  <p className="text-slate-400 truncate mt-0.5">{s.userAgent || "Browser Session"}</p>
                </div>
                {!isCurrent && (
                  <button
                    type="button"
                    onClick={() => handleRevokeSession(s.id)}
                    className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-600 font-bold shrink-0"
                  >
                    Revoke
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Card 4: Live Pastoral Audit Trail */}
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Activity className="w-4 h-4 text-indigo-600" />
            <span>Live Pastoral Audit Trail</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(["ALL", "SECURITY", "FINANCE", "MEMBER"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setAuditFilter(f)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  auditFilter === f
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300"
                }`}
              >
                {f === "ALL" ? "All Events" : f === "SECURITY" ? "Security" : f === "FINANCE" ? "Financial" : "Members"}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-white/[0.06] max-h-80 overflow-y-auto">
          {filteredAuditEvents.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No audit events recorded.</p>
          ) : (
            filteredAuditEvents.map((ev) => (
              <div key={ev.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <span className="font-bold text-indigo-600">{ev.eventType}</span>
                  <p className="text-slate-500 truncate">{ev.metadata || "Security event logged"}</p>
                </div>
                <div className="text-right text-[11px] text-slate-400 shrink-0">
                  <p>{ev.ipAddress || "—"}</p>
                  <p>{new Date(ev.createdAt).toLocaleTimeString()}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Security Warning Modal */}
      {confirmDisable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl">
            <div className="flex items-center gap-2 text-amber-600 font-bold text-sm">
              <AlertTriangle className="w-5 h-5" />
              <span>
                {confirmDisable === "2FA"
                  ? "Disable Two-Factor Authentication?"
                  : "Disable Pastoral Audit Logging?"}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-2">
              {confirmDisable === "2FA"
                ? "Disabling 2FA weakens protection for your Senior Pastor account."
                : "Disabling audit logging stops recording sensitive pastoral actions."}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDisable(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmDisable === "2FA") setTwoFactorEnabled(false);
                  if (confirmDisable === "AUDIT") setAuditLoggingEnabled(false);
                  setConfirmDisable(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-600 text-white"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
