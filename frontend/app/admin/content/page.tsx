"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import AdminPageTemplate from "@/components/admin/layout/AdminPageTemplate";
import ContentManagement from "@/components/admin/ContentManagement";
import { Globe } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";

export default function ContentOverviewPage() {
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
      const token = await Promise.race([
        getIdToken(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 50))
      ]);
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch("/api/admin/content/data", { headers, signal: controller.signal });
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
    }, 15000);
    return () => {
      clearInterval(interval);
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [loadData]);

  return (
    <AdminPageTemplate
      title="Content & CMS Hub"
      description="Manage public website content, sermons, event calendar, announcements, and media assets."
      icon={Globe}
      onRefresh={() => loadData(false)}
      isLoading={loading}
      lastSyncedAt={lastSyncedAt}
    >
      <ContentManagement
        sermons={data?.sermons || []}
        events={data?.events || []}
        announcements={data?.announcements || []}
        onAddSermon={() => {}}
        onDeleteSermon={() => {}}
        onAddEvent={() => {}}
        onDeleteEvent={() => {}}
        onAddAnnouncement={() => {}}
        onDeleteAnnouncement={() => {}}
        isLoading={loading}
      />
    </AdminPageTemplate>
  );
}
