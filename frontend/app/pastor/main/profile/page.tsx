"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Mail,
  Phone,
  MapPin,
  Award,
  Save,
  User,
  Shield,
  FileText,
  Sparkles,
  Loader2,
  AlertCircle,
} from "lucide-react";

interface PastorProfileData {
  id: string;
  userId: string;
  fullName: string;
  designation: string;
  roleBadge: string;
  email: string;
  phone: string;
  sanctuaryLocation: string;
  biography: string;
  avatarR2Url?: string | null;
  leadershipSummary: string;
  updatedAt: string;
}

async function cropAvatar512WebP(file: File): Promise<Blob> {
  return new Promise((resolve) => {
    const img = new window.Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const size = Math.min(img.width, img.height);
      const sx = (img.width - size) / 2;
      const sy = (img.height - size) / 2;
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext("2d");
      ctx?.drawImage(img, sx, sy, size, size, 0, 0, 512, 512);
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          resolve(blob || file);
        },
        "image/webp",
        0.88
      );
    };
    img.src = url;
  });
}

export default function PastorProfilePage() {
  const [profile, setProfile] = useState<PastorProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Form state
  const [fullName, setFullName] = useState("Kurra Kristhu Raju");
  const [designation, setDesignation] = useState("Bishop");
  const [email, setEmail] = useState("kingofchristministries23@gmail.com");
  const [phone, setPhone] = useState("+91 97040 90069");
  const [biography, setBiography] = useState("");
  const [showEmailConfirm, setShowEmailConfirm] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchProfile = useCallback(async () => {
    try {
      const res = await fetch("/api/pastor/profile", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && data.profile) {
        const p: PastorProfileData = data.profile;
        setProfile(p);
        setFullName(p.fullName);
        setDesignation(p.designation);
        setEmail(p.email);
        setPhone(p.phone);
        setBiography(p.biography);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  const executeSaveProfile = async () => {
    if (!profile) return;
    setError(null);
    setSaving(true);

    try {
      const res = await fetch("/api/pastor/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          designation,
          email,
          phone,
          biography,
          updatedAt: profile.updatedAt,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setError(data?.error || "Failed to save profile.");
        return;
      }

      setProfile(data.profile);
      showToast("Profile updated and synchronized across portal.");
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
      setShowEmailConfirm(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (profile && email.trim().toLowerCase() !== profile.email.toLowerCase()) {
      setShowEmailConfirm(true);
      return;
    }
    executeSaveProfile();
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    setError(null);

    try {
      const croppedBlob = await cropAvatar512WebP(file);
      const presignRes = await fetch("/api/pastor/profile/avatar/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          contentType: "image/webp",
          fileSize: croppedBlob.size,
        }),
      });
      const presignData = await presignRes.json();
      if (!presignRes.ok || !presignData?.success) {
        setError(presignData?.error || "Failed to presign avatar upload.");
        return;
      }

      const saveRes = await fetch("/api/pastor/profile/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          avatarR2Key: presignData.r2Key,
          avatarR2Url: presignData.publicUrl,
        }),
      });
      const saveData = await saveRes.json();
      if (saveRes.ok && saveData?.success) {
        setProfile(saveData.profile);
        showToast("Profile photo updated.");
      }
    } catch {
      setError("Failed to upload avatar.");
    } finally {
      setUploadingAvatar(false);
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
      <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-5 md:p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-lg md:text-xl font-bold text-slate-900 dark:text-white">
            Senior Pastor Profile &amp; Ministry Credentials
          </h1>
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
            PASTORAL CREDENTIALS
          </span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Personal bio, ordination details, contact info, pastoral role permissions, and ministry biography
        </p>
      </div>

      {/* 2-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column */}
        <div className="lg:col-span-4 space-y-5">
          <div className="bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm text-center">
            <div className="relative w-24 h-24 mx-auto mb-4">
              <div className="w-24 h-24 rounded-2xl overflow-hidden border-2 border-indigo-200 dark:border-indigo-500/30 bg-slate-100 dark:bg-white/[0.04] flex items-center justify-center">
                {profile?.avatarR2Url ? (
                  <img
                    src={profile.avatarR2Url}
                    alt={fullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User className="w-10 h-10 text-slate-400" />
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => fileInputRef.current?.click()}
                className="absolute -bottom-2 -right-2 w-8 h-8 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shadow-md"
                title="Upload Avatar"
              >
                {uploadingAvatar ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
              </button>
            </div>

            <h2 className="text-base font-bold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <span>{fullName}</span>
              <Sparkles className="w-4 h-4 text-amber-500" />
            </h2>
            <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
              {designation}
            </p>
            <span className="inline-block mt-2 px-3 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
              {profile?.roleBadge || "Verified Senior Minister"}
            </span>

            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-white/[0.06] space-y-2.5 text-left text-xs text-slate-600 dark:text-slate-300">
              <p className="flex items-center gap-2 truncate">
                <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="truncate">{email}</span>
              </p>
              <p className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                <span>{phone}</span>
              </p>
              <p className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                <span>{profile?.sanctuaryLocation || "Jeedimetla Sanctuary, Hyderabad"}</span>
              </p>
            </div>
          </div>

          <div className="bg-indigo-50/60 dark:bg-indigo-950/20 rounded-2xl border border-indigo-200/60 dark:border-indigo-500/20 p-5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-indigo-700 dark:text-indigo-300">
              <Award className="w-4 h-4" />
              <span>Ministry Leadership</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {profile?.leadershipSummary ||
                "Authorized for sacerdotal duties, marriages, baptisms, church management, financial approvals, and pastoral council leadership."}
            </p>
          </div>
        </div>

        {/* Right Column: Edit Profile Form */}
        <div className="lg:col-span-8 bg-white dark:bg-[#0E0F24] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] p-6 shadow-sm">
          <div className="mb-5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Edit Profile Information
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Update your contact phone, displayed designation, bio, and account credentials
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="h-64 rounded-xl bg-slate-100 dark:bg-white/[0.04] animate-pulse" />
          ) : (
            <form onSubmit={handleFormSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    <span>Pastor Name *</span>
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm"
                    required
                  />
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    <Shield className="w-3.5 h-3.5 text-slate-400" />
                    <span>Title / Designation *</span>
                  </label>
                  <input
                    type="text"
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>Email Address *</span>
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm"
                    required
                  />
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>Contact Phone *</span>
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm"
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <FileText className="w-3.5 h-3.5 text-slate-400" />
                    <span>Biography</span>
                  </label>
                  <span className="text-[11px] text-slate-400">
                    {biography.length} / 1000 characters
                  </span>
                </div>
                <textarea
                  value={biography}
                  onChange={(e) => setBiography(e.target.value.slice(0, 1000))}
                  rows={5}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-sm"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Save Profile</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Email Change Verification Modal */}
      {showEmailConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E0F24] border border-slate-200 dark:border-white/[0.1] p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Confirm Login Email Change?
            </h3>
            <p className="text-xs text-slate-500 mt-2">
              Changing your email to <span className="font-semibold">{email}</span> will also update your Pastor Portal login credential.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEmailConfirm(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeSaveProfile}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white"
              >
                Confirm &amp; Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
