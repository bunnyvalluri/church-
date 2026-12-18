"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import AdminPageTemplate from "@/components/admin/layout/AdminPageTemplate";
import MemberManagement from "@/components/admin/MemberManagement";
import { Users } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";

export default function UserAccountsSettingsPage() {
  const { getIdToken, user: currentUser } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [search, setSearch] = useState("");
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
      const res = await fetch("/api/admin/users", { headers, signal: controller.signal });
      const result = await res.json();
      if (res.ok && result.success) {
        setUsers(result.users || []);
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
    }, 20000);
    return () => {
      clearInterval(interval);
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [loadData]);

  const handleRoleChange = async (userId: string, newRole: string) => {
    const target = users.find((u) => u.id === userId || u.uid === userId);
    const oldRole = target?.role || "MEMBER";
    if (oldRole === newRole) return;
    if (!window.confirm(`Change role for ${target?.name || target?.email || "this user"} from ${oldRole} → ${newRole}?`)) {
      return;
    }
    try {
      const token = await getIdToken();
      const headers: HeadersInit = token
        ? { "Content-Type": "application/json", Authorization: `Bearer ${token}` }
        : { "Content-Type": "application/json" };
      await fetch("/api/admin/users", {
        method: "POST",
        headers,
        body: JSON.stringify({ userId, newRole }),
      });
      setUsers((prev) =>
        prev.map((u) => (u.id === userId || u.uid === userId ? { ...u, role: newRole } : u))
      );
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteMember = async (id: string | number) => {
    if (currentUser?.uid && String(id) === String(currentUser.uid)) {
      window.alert("You cannot delete your own active admin account.");
      return;
    }
    if (!window.confirm("Are you sure you want to permanently delete this user?")) {
      return;
    }
    try {
      const token = await getIdToken();
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
      await fetch(`/api/admin/users?id=${id}`, { method: "DELETE", headers });
      setUsers((prev) => prev.filter((u) => u.id !== id));
    } catch (e) {
      console.error(e);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return (
      (u.name && u.name.toLowerCase().includes(s)) ||
      (u.email && u.email.toLowerCase().includes(s)) ||
      (u.role && u.role.toLowerCase().includes(s)) ||
      (u.phone && u.phone.includes(s))
    );
  });

  return (
    <AdminPageTemplate
      title="User Accounts Directory"
      description="Manage registered administrator, pastor, event manager, volunteer, and member accounts."
      icon={Users}
      onRefresh={loadData}
      isLoading={loading}
    >
      <MemberManagement
        users={users}
        onRoleChange={handleRoleChange}
        onDeleteMember={handleDeleteMember}
        onAddMember={(newMember) => {
          setUsers((prev) => [newMember, ...prev]);
        }}
      />
    </AdminPageTemplate>
  );
}
