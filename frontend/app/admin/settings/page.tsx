"use client";

import React, { useState, useCallback } from "react";
import AdminPageTemplate from "@/components/admin/layout/AdminPageTemplate";
import SettingsManagement from "@/components/admin/SettingsManagement";
import { Settings } from "lucide-react";

export default function SettingsOverviewPage() {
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
      title="Platform Settings & Configuration"
      description="System preferences, Church organization parameters, authentication policies, and security."
      icon={Settings}
      onRefresh={handleRefresh}
      isLoading={loading}
      lastSyncedAt={lastSyncedAt}
    >
      <SettingsManagement
        key={refreshKey}
        onSaveConfig={async () => {}}
        activeSubTab="settings"
      />
    </AdminPageTemplate>
  );
}
