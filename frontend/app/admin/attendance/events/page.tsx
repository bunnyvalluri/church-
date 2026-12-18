"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import AdminPageTemplate from "@/components/admin/layout/AdminPageTemplate";
import AttendanceManagement from "@/components/admin/AttendanceManagement";
import { CalendarDays } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";

export default function EventAttendancePage() {
  const { getIdToken } = useAuth();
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
      const token = await getIdToken();
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch("/api/admin/attendance/data", { headers, signal: controller.signal });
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
        console.error(err);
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
    }, 10000);
    return () => {
      clearInterval(interval);
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [loadData]);

  return (
    <AdminPageTemplate
      title="Event & Special Service Attendance"
      description="Special conference attendances, baptism ceremonies, retreats, and crusade check-ins."
      icon={CalendarDays}
      onRefresh={() => loadData(false)}
      isLoading={loading}
      lastSyncedAt={lastSyncedAt}
    >
      <AttendanceManagement
        events={data?.events || []}
        users={data?.users || []}
        records={data?.records || []}
        initialCheckins={data?.checkins}
        onRefresh={loadData}
        activeSubTab="event-attendance"
        isLoading={loading}
      />
    </AdminPageTemplate>
  );
}

