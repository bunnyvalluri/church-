"use client";

import React, { useState, useCallback } from "react";
import AdminPageTemplate from "@/components/admin/layout/AdminPageTemplate";
import NgoManagement from "@/components/admin/NgoManagement";
import { UserCog } from "lucide-react";

export default function NgoVolunteersPage() {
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
      title="NGO Volunteers Roster"
      description="Field volunteer assignments, emergency contact information, and service hours tracking."
      icon={UserCog}
      onRefresh={handleRefresh}
      isLoading={loading}
      lastSyncedAt={lastSyncedAt}
    >
      <NgoManagement key={refreshKey} activeSubView="volunteers" />
    </AdminPageTemplate>
  );
}
