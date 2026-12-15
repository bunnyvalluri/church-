"use client";

import React, { useState, useEffect, useCallback } from "react";
import AdminPageTemplate from "@/components/admin/layout/AdminPageTemplate";
import MemberManagement from "@/components/admin/MemberManagement";
import { Users } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";

export default function MembersOverviewPage() {
  const { getIdToken, user: currentUser } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [autoOpenAdd, setAutoOpenAdd] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("action") === "add" || params.get("add") === "true") {
        setAutoOpenAdd(true);
      }
    }
  }, []);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const token = await Promise.race([
        getIdToken(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 50))
      ]);
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch("/api/admin/users", { headers });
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
    } catch (err) {
      console.error("Failed to load members:", err);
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
    return () => clearInterval(interval);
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
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers,
        body: JSON.stringify({ userId, newRole }),
      });
      if (res.ok) {
        setUsers((prev) =>
          prev.map((u) => (u.id === userId || u.uid === userId ? { ...u, role: newRole } : u))
        );
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteMember = async (id: string | number) => {
    if (currentUser?.uid && String(id) === String(currentUser.uid)) {
      window.alert("You cannot delete your own active admin account.");
      return;
    }
    if (!window.confirm("Are you sure you want to permanently delete this user? This will remove all user records permanently in real-time.")) {
      return;
    }

    // Optimistically remove user from state for instant real-time UI response
    const previousUsers = [...users];
    setUsers((prev) => prev.filter((u) => u.id !== id && u.uid !== id));

    try {
      const token = await getIdToken();
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`/api/admin/users?id=${id}`, { method: "DELETE", headers });
      const result = await res.json().catch(() => ({}));

      if (!res.ok) {
        // Revert UI if server returns an error
        setUsers(previousUsers);
        alert(result.error || "Failed to delete user from database.");
      }
    } catch (e: any) {
      console.error("Error deleting user:", e);
      setUsers(previousUsers);
      alert(e?.message || "An unexpected error occurred while deleting user.");
    }
  };

  // Filter users by search term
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
      title="Members Directory"
      description="Manage believer records, roles, contact information, and membership statuses."
      icon={Users}
      onRefresh={() => loadData(false)}
      isLoading={loading}
      lastSyncedAt={lastSyncedAt}
    >
      <MemberManagement
        users={users}
        onRoleChange={handleRoleChange}
        onDeleteMember={handleDeleteMember}
        onAddMember={(newMember) => {
          setUsers((prev) => [newMember, ...prev]);
        }}
        initialAddModalOpen={autoOpenAdd}
      />
    </AdminPageTemplate>
  );
}
