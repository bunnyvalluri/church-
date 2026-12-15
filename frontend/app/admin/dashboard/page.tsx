"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import AdminPageTemplate from "@/components/admin/layout/AdminPageTemplate";
import DashboardOverview from "@/components/admin/DashboardOverview";
import { LayoutDashboard } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";

export default function ExecutiveDashboardPage() {
  const router = useRouter();
  const { getIdToken, user: currentUser } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadData = useCallback(async (silent = false) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (!silent) setLoading(true);
    try {
      const token = await Promise.race([
        getIdToken(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 50))
      ]);
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch("/api/admin/dashboard-data", {
        headers,
        signal: controller.signal,
      });
      const result = await res.json();
      if (res.ok && result.success) {
        setData(result);
        setLastSyncedAt(
          new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false,
          })
        );
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        console.error("Failed to load dashboard metrics:", err);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    loadData(false);

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        loadData(true);
      }
    }, 15000);

    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        loadData(true);
      }
    };

    window.addEventListener("focus", handleFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [loadData]);

  const handleNavigate = (view: string) => {
    switch (view) {
      case "members":
        router.push("/admin/members");
        break;
      case "donations":
        router.push("/admin/donations");
        break;
      case "reports":
        router.push("/admin/attendance/reports");
        break;
      case "attendance":
        router.push("/admin/attendance");
        break;
      case "events":
        router.push("/admin/content/events");
        break;
      case "announcements":
        router.push("/admin/content/announcements");
        break;
      case "sermons":
        router.push("/admin/content/sermons");
        break;
      case "content":
        router.push("/admin/content");
        break;
      case "finance":
        router.push("/admin/finance");
        break;
      case "settings":
        router.push("/admin/settings");
        break;
      case "ngo":
        router.push("/admin/ngo");
        break;
      case "support":
        router.push("/admin/support/reports");
        break;
      default:
        router.push(`/admin/${view}`);
    }
  };

  const handleDeleteMember = async (id: string | number) => {
    if (currentUser?.uid && String(id) === String(currentUser.uid)) {
      window.alert("You cannot delete your own active admin account.");
      return;
    }
    if (!window.confirm("Are you sure you want to remove this member?")) return;
    try {
      const token = await getIdToken();
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`/api/admin/users?id=${id}`, { method: "DELETE", headers });
      if (res.ok) {
        setData((prev: any) =>
          prev
            ? {
                ...prev,
                users: (prev.users || []).filter((u: any) => u.id !== id),
              }
            : prev
        );
      }
    } catch (e) {
      console.error("Failed to delete member:", e);
    }
  };

  const handleDeleteSermon = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this sermon?")) return;
    try {
      const token = await getIdToken();
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`/api/pastor/sermons?id=${id}`, { method: "DELETE", headers });
      if (res.ok) {
        setData((prev: any) =>
          prev
            ? {
                ...prev,
                sermons: (prev.sermons || []).filter((s: any) => s.id !== id),
              }
            : prev
        );
      }
    } catch (e) {
      console.error("Failed to delete sermon:", e);
    }
  };

  const [searchTerm, setSearchTerm] = useState("");

  return (
    <AdminPageTemplate
      title="Executive Analytics Dashboard"
      description="Real-time operational summary across congregation, financial ledgers, and ministry activities."
      icon={LayoutDashboard}
      onRefresh={() => loadData(false)}
      isLoading={loading}
      lastSyncedAt={lastSyncedAt}
      searchPlaceholder="Filter dashboard members, sermons, events..."
      searchPlaceholderMobile="Filter members, sermons..."
      searchValue={searchTerm}
      onSearchChange={setSearchTerm}
    >
      <DashboardOverview
        users={data?.users || []}
        donations={data?.donations || []}
        sermons={data?.sermons || []}
        events={data?.events || []}
        announcements={data?.announcements || []}
        attendanceRecords={data?.records || []}
        metrics={data?.metrics}
        searchTerm={searchTerm}
        onNavigate={handleNavigate}
        onAddMember={() => router.push("/admin/members?action=add")}
        onDeleteMember={handleDeleteMember}
        onAddSermon={() => router.push("/admin/content/sermons?action=add")}
        onDeleteSermon={handleDeleteSermon}
        onOpenAddMember={() => router.push("/admin/members?action=add")}
        onOpenAddDonation={() => router.push("/admin/donations")}
        onOpenAddAttendance={() => router.push("/admin/attendance")}
        onOpenAddEvent={() => router.push("/admin/content/events")}
        onOpenAddAnnouncement={() => router.push("/admin/content/announcements")}
        onOpenAddSermon={() => router.push("/admin/content/sermons?action=add")}
      />
    </AdminPageTemplate>
  );
}
