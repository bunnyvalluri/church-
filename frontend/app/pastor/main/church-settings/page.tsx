"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Shield,
  Building2,
  IndianRupee,
  AlertTriangle,
  Save,
  Loader2,
  AlertCircle,
} from "lucide-react";

export default function PastorChurchSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string>(new Date().toISOString());

  // Card 1: General Settings
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(true);
  const [emailDigestEnabled, setEmailDigestEnabled] = useState(true);
  const [defaultLanguage, setDefaultLanguage] = useState<"EN" | "TE" | "HI">("EN");

  // Card 2: Sanctuary & Service Schedule
  const [churchName, setChurchName] = useState("Kingdom of Christ Ministries");
  const [whatsappHelpline, setWhatsappHelpline] = useState("+91 97040 90069");
  const [mainSanctuaryAddress, setMainSanctuaryAddress] = useState(
    "Jeedimetla Sanctuary, Hyderabad, Telangana"
  );
  const [branchCampusesJson, setBranchCampusesJson] = useState(
    "Main Branch (Jeedimetla): Sun 9:00 AM | Subhash Nagar: Sun 10:30 AM | Medchal: Sun 11:00 AM"
  );

  // Card 3: Online Giving, UPI & 80G
  const [upiMerchantId, setUpiMerchantId] = useState("");
  const [razorpayEnabled, setRazorpayEnabled] = useState(true);
  const [section80GRegNumber, setSection80GRegNumber] = useState("");
  const [receiptPrefix, setReceiptPrefix] = useState("KCM-80G");

  // Card 4: Moderation & Safety
  const [autoApprovePrayers, setAutoApprovePrayers] = useState(false);
  const [maintenanceMode, setMaintenanceMode] = useState(false);

  // Security Confirmation Modal
  const [confirmModal, setConfirmModal] = useState<"DISABLE_2FA" | "MAINTENANCE" | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetch("/api/pastor/settings", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        if (data.preference) {
          setTwoFactorEnabled(data.preference.twoFactorEnabled);
          setEmailDigestEnabled(data.preference.emailDigestEnabled);
          setDefaultLanguage(data.preference.defaultLanguage || "EN");
        }
        if (data.churchSettings) {
          const cs = data.churchSettings;
          setChurchName(cs.churchName);
          setWhatsappHelpline(cs.whatsappHelpline);
          setMainSanctuaryAddress(cs.mainSanctuaryAddress);
          setBranchCampusesJson(cs.branchCampusesJson);
          setUpiMerchantId(cs.upiMerchantId || "");
          setRazorpayEnabled(cs.razorpayEnabled);
          setSection80GRegNumber(cs.section80GRegNumber || "");
          setReceiptPrefix(cs.receiptPrefix);
          setAutoApprovePrayers(cs.autoApprovePrayers);
          setMaintenanceMode(cs.maintenanceMode);
          setUpdatedAt(cs.updatedAt);
        }
      }
    } finally {
      setLoading(false);
      setDirty(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    try {
      const res = await fetch("/api/pastor/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          twoFactorEnabled,
          emailDigestEnabled,
          defaultLanguage,
          churchName,
          mainSanctuaryAddress,
          branchCampusesJson,
          whatsappHelpline,
          upiMerchantId,
          razorpayEnabled,
          section80GRegNumber,
          receiptPrefix,
          autoApprovePrayers,
          maintenanceMode,
          updatedAt,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setError(data?.error || "Failed to save settings.");
        return;
      }

      if (data.churchSettings?.updatedAt) {
        setUpdatedAt(data.churchSettings.updatedAt);
      }
      setDirty(false);
      showToast("All church & portal settings saved.");
    } catch {
      setError("Network error while saving settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto p-4 md:p-6 pb-24 md:pb-10 space-y-5">
      {toast && (
        <div className="fixed bottom-20 md:bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold shadow-lg">
          {toast}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="h-64 rounded-2xl bg-slate-100 dark:bg-white/[0.04] animate-pulse" />
      ) : (
        <form onSubmit={handleSave} className="space-y-5">
          {/* Card 1: General Settings */}
          <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm space-y-4">
            <div className="border-b border-slate-100 dark:border-white/[0.06] pb-3">
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                General Settings
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Configure your personal and security preferences
              </p>
            </div>

            <label className="flex items-center justify-between p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/[0.06] cursor-pointer">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Two-Factor Authentication
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Secure your pastor account credentials
                </p>
              </div>
              <input
                type="checkbox"
                checked={twoFactorEnabled}
                onChange={(e) => {
                  if (!e.target.checked) {
                    setConfirmModal("DISABLE_2FA");
                  } else {
                    setTwoFactorEnabled(true);
                    setDirty(true);
                  }
                }}
                className="w-4 h-4 accent-indigo-600"
              />
            </label>

            <label className="flex items-center justify-between p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/[0.06] cursor-pointer">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Email Notification Digest
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Receive daily summaries of member requests
                </p>
              </div>
              <input
                type="checkbox"
                checked={emailDigestEnabled}
                onChange={(e) => {
                  setEmailDigestEnabled(e.target.checked);
                  setDirty(true);
                }}
                className="w-4 h-4 accent-indigo-600"
              />
            </label>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Default Portal Language
              </label>
              <select
                value={defaultLanguage}
                onChange={(e) => {
                  setDefaultLanguage(e.target.value as "EN" | "TE" | "HI");
                  setDirty(true);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              >
                <option value="EN">English (EN)</option>
                <option value="TE">తెలుగు (TE)</option>
                <option value="HI">हिन्दी (HI)</option>
              </select>
            </div>
          </div>

          {/* Card 2: Sanctuary & Service Schedule */}
          <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Building2 className="w-4 h-4 text-indigo-600" />
              <span>Sanctuary &amp; Service Schedule</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={churchName}
                onChange={(e) => {
                  setChurchName(e.target.value);
                  setDirty(true);
                }}
                placeholder="Church Name"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
              <input
                type="tel"
                value={whatsappHelpline}
                onChange={(e) => {
                  setWhatsappHelpline(e.target.value);
                  setDirty(true);
                }}
                placeholder="Official Helpline / WhatsApp"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
            </div>

            <input
              type="text"
              value={mainSanctuaryAddress}
              onChange={(e) => {
                setMainSanctuaryAddress(e.target.value);
                setDirty(true);
              }}
              placeholder="Main Sanctuary Address"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            />

            <textarea
              value={branchCampusesJson}
              onChange={(e) => {
                setBranchCampusesJson(e.target.value);
                setDirty(true);
              }}
              rows={2}
              placeholder="Branch Service Timings"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
            />
          </div>

          {/* Card 3: Online Giving, UPI & 80G */}
          <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <IndianRupee className="w-4 h-4 text-emerald-600" />
              <span>Online Giving, UPI &amp; 80G Tax Compliance</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={upiMerchantId}
                onChange={(e) => {
                  setUpiMerchantId(e.target.value);
                  setDirty(true);
                }}
                placeholder="Official Church UPI ID"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
              <input
                type="text"
                value={section80GRegNumber}
                onChange={(e) => {
                  setSection80GRegNumber(e.target.value);
                  setDirty(true);
                }}
                placeholder="Section 80G Registration No."
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
            </div>

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={razorpayEnabled}
                  onChange={(e) => {
                    setRazorpayEnabled(e.target.checked);
                    setDirty(true);
                  }}
                />
                <span>Razorpay Online Giving Enabled</span>
              </label>
              <input
                type="text"
                value={receiptPrefix}
                onChange={(e) => {
                  setReceiptPrefix(e.target.value);
                  setDirty(true);
                }}
                placeholder="Receipt Prefix"
                className="w-32 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-xs"
              />
            </div>
          </div>

          {/* Card 4: Moderation & Safety */}
          <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Shield className="w-4 h-4 text-amber-600" />
              <span>Moderation &amp; Portal Safety Controls</span>
            </div>

            <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200">
              <span>Auto-approve Public Prayer Wall submissions</span>
              <input
                type="checkbox"
                checked={autoApprovePrayers}
                onChange={(e) => {
                  setAutoApprovePrayers(e.target.checked);
                  setDirty(true);
                }}
              />
            </label>

            <label className="flex items-center justify-between text-xs text-rose-600 font-semibold">
              <span>Public Website Maintenance Mode</span>
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => {
                  if (e.target.checked) {
                    setConfirmModal("MAINTENANCE");
                  } else {
                    setMaintenanceMode(false);
                    setDirty(true);
                  }
                }}
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{dirty ? "Save Changes *" : "Save Changes"}</span>
          </button>
        </form>
      )}

      {/* Security Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl">
            <div className="flex items-center gap-2 text-amber-600 font-bold text-sm">
              <AlertTriangle className="w-5 h-5" />
              <span>
                {confirmModal === "DISABLE_2FA"
                  ? "Disable Two-Factor Authentication?"
                  : "Enable Maintenance Mode?"}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-2">
              {confirmModal === "DISABLE_2FA"
                ? "Disabling 2FA reduces account security for your Senior Pastor credentials."
                : "Enabling Maintenance Mode will temporarily hide the public church website from visitors."}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmModal === "DISABLE_2FA") setTwoFactorEnabled(false);
                  if (confirmModal === "MAINTENANCE") setMaintenanceMode(true);
                  setDirty(true);
                  setConfirmModal(null);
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
