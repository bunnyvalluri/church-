"use client";

import React, { useState, useCallback } from "react";
import AdminPageTemplate from "@/components/admin/layout/AdminPageTemplate";
import PrayerRequests from "@/components/admin/PrayerRequests";
import { Heart } from "lucide-react";

export default function PrayerRequestsPage() {
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() =>
    new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
  );

  const handleRefresh = useCallback(() => {
    setLoading(true);
    setRefreshKey((k) => k + 1);
    setLastSyncedAt(
      new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
    );
    setTimeout(() => setLoading(false), 400);
  }, []);

  return (
    <AdminPageTemplate
      title="Prayer Requests Desk"
      description="Review, assign, pray for, and track testimonies submitted by believers."
      icon={Heart}
      onRefresh={handleRefresh}
      isLoading={loading}
      lastSyncedAt={lastSyncedAt}
    >
      <PrayerRequests key={refreshKey} />
    </AdminPageTemplate>
  );
}
