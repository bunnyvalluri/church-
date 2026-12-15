"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import AdminPageTemplate from "@/components/admin/layout/AdminPageTemplate";
import FamilyManagement from "@/components/admin/FamilyManagement";
import { FolderKanban } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";

const CACHE_USERS_KEY = "kcm_family_users_cache";
const CACHE_TTL_MS = 60_000;

export default function FamilyManagementPage() {
  const { getIdToken } = useAuth();
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [users, setUsers] = useState<any[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = localStorage.getItem(CACHE_USERS_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && Array.isArray(parsed.users) && Date.now() - (parsed.ts || 0) < CACHE_TTL_MS) {
            return parsed.users;
          }
        }
      } catch (e) {}
    }
    return [];
  });
  const [loading, setLoading] = useState(() => users.length === 0);
  const usersRef = useRef(users);
  usersRef.current = users;

  const loadData = useCallback(async (isUserInitiated = false) => {
    if (isUserInitiated || usersRef.current.length === 0) {
      setLoading(true);
    }
    try {
      let headers: HeadersInit = {};
      try {
        const token = await Promise.race([
          getIdToken(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 100))
        ]);
        if (token) headers = { Authorization: `Bearer ${token}` };
      } catch (e) {}
      
      const res = await fetch("/api/admin/users", { headers });
      if (res.ok) {
        const result = await res.json();
        if (result.success && Array.isArray(result.users)) {
          setUsers(result.users);
          setLastSyncedAt(
            new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
              hour12: false,
            })
          );
          try {
            localStorage.setItem(CACHE_USERS_KEY, JSON.stringify({ users: result.users, ts: Date.now() }));
          } catch (e) {}
          return;
        }
      }

      // Fallback
      const fallbackRes = await fetch("/api/admin/dashboard-data", { headers });
      const fallbackResult = await fallbackRes.json();
      if (fallbackRes.ok && fallbackResult.success && Array.isArray(fallbackResult.users)) {
        setUsers(fallbackResult.users);
        try {
          localStorage.setItem(CACHE_USERS_KEY, JSON.stringify(fallbackResult.users));
        } catch (e) {}
      }
    } catch (err) {
      console.error("Error loading family management users:", err);
    } finally {
      setLoading(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    loadData(false);
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        loadData(false);
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [loadData]);

  return (
    <AdminPageTemplate
      title="Family & Household Management"
      description="Map family trees, household heads, dependents, and anniversary tracking."
      icon={FolderKanban}
      onRefresh={() => loadData(true)}
      isLoading={loading && users.length === 0}
      lastSyncedAt={lastSyncedAt}
    >
      <FamilyManagement users={users} />
    </AdminPageTemplate>
  );
}
