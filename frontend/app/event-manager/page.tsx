"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import LanguageToggle from "@/components/LanguageToggle";
import { getQueuedReports, syncOfflineReports, registerAutoSync, OfflineReport } from "@/lib/offlineSync";
import type { Socket } from "socket.io-client";
import { getSharedSocket } from "@/lib/socketClient";
import { 
  Camera, 
  PlusCircle, 
  Wifi, 
  WifiOff, 
  RefreshCw, 
  CheckCircle, 
  MapPin, 
  Users, 
  AlertCircle,
  FileText,
  Building2,
  Clock,
  Check,
  X,
  Activity,
  LogOut,
  Calendar,
  Maximize2,
  Download,
  Sparkles,
  ChevronRight,
  SlidersHorizontal,
  Loader2,
  ChevronDown,
  User,
  Pencil,
  Trash2,
  UploadCloud,
  Paperclip,
  Compass,
  Play,
  Home,
  Settings,
  ClipboardList,
  BookOpen,
  Radio,
  BarChart3,
  Layers,
  Zap,
  HeartHandshake,
  ScrollText,
  Mic2,
  ListChecks,
  LayoutDashboard,
  Shield,
  Eye,
  CloudUpload,
  BadgeCheck,
  TrendingUp,
  WalletCards,
  Video,
  Star,
  Search
} from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import CameraCapture from "@/components/CameraCapture";
import EventForm from "@/components/EventForm";
import SermonInlineForm from "@/components/SermonInlineForm";
import ChurchServiceManager from "@/components/ChurchServiceManager";

interface MediaItem {
  id: string;
  url: string;
}

interface DBReport {
  id: string;
  branchId: string;
  branch: { name: string };
  title: string;
  description: string;
  attendanceCount: number;
  offeringAmount: number;
  reportDate: string;
  gpsLocation: string | null;
  volunteerNames: string[];
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdById: string;
  createdBy: { name: string; email: string };
  createdAt: string;
  media: MediaItem[];
}

interface FeedActivity {
  id: string;
  text: string;
  time: string;
  type: "upload" | "status" | "sys";
}

interface AttachedMedia {
  id: string;
  type: "IMAGE" | "VIDEO";
  base64: string;
  name: string;
  size: number;
  progress: number;
  isUploading: boolean;
}

export default function UnifiedEventManagementPortal() {
  const router = useRouter();
  const { user, getIdToken, logout } = useAuth();
  const { t } = useLanguage();
  const socketRef = useRef<Socket | null>(null);

  const handleLogout = async () => {
    try {
      await logout();
    } catch (e: any) {
      if (e.message !== "CANCELLED_BY_USER") {
        console.error("[AUTH] Logout error:", e);
        router.push("/");
      }
    }
  };

  // Parse greeting name professionally
  const getGreetingName = (fullName?: string | null) => {
    if (!fullName) return "Event Manager";
    const cleaned = fullName.trim();
    if (!cleaned) return "Event Manager";
    const parts = cleaned.split(" ");
    if (cleaned.toLowerCase().startsWith("event manager") && parts.length > 2) {
      return parts.slice(2).join(" ");
    }
    if (cleaned.toLowerCase().startsWith("pastor") && parts.length > 1) {
      return parts.slice(1).join(" ");
    }
    return parts[0];
  };

  // Export Reports to CSV File
  const exportToCSV = () => {
    if (reports.length === 0) return;
    const headers = [
      "Report ID", "Branch", "Title", "Description", "Attendance",
      "Offering (INR)", "Report Date", "GPS Location", "Volunteers", "Status", "Created By"
    ];
    const rows = reports.map(r => [
      r.id, r.branch.name,
      `"${r.title.replace(/"/g, '""')}"`,
      `"${r.description.replace(/"/g, '""')}"`,
      r.attendanceCount, r.offeringAmount, r.reportDate,
      r.gpsLocation || "N/A",
      `"${r.volunteerNames.join(", ")}"`,
      r.status,
      `"${r.createdBy.name} (${r.createdBy.email})"`
    ]);
    const csvContent = [headers.join(","), ...rows.map(row => row.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `KCM_Field_Reports_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };
  
  // Offline outbox states
  const [isOnline, setIsOnline] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const [queuedReports, setQueuedReports] = useState<OfflineReport[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  // Database reports states
  const [reports, setReports] = useState<DBReport[]>([]);
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [feed, setFeed] = useState<FeedActivity[]>([
    { id: "1", text: "Portal system initialized.", time: "Just now", type: "sys" }
  ]);

  // Filters
  const [branchFilter, setBranchFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  // UI state
  const [isLoadingReports, setIsLoadingReports] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [expandedImage, setExpandedImage] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<{ title: string; desc: string } | null>(null);
  const [expandedReports, setExpandedReports] = useState<Record<string, boolean>>({});

  // Edit and Delete states
  const [editingReport, setEditingReport] = useState<DBReport | null>(null);
  const [deletingReport, setDeletingReport] = useState<DBReport | null>(null);

  // Edit Modal Form States
  const [editBranchId, setEditBranchId] = useState("");
  const [editCustomBranchName, setEditCustomBranchName] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editReportDate, setEditReportDate] = useState("");
  const [editAttendanceCount, setEditAttendanceCount] = useState<number>(0);
  const [editOfferingAmount, setEditOfferingAmount] = useState<number>(0);
  const [editVolunteerNames, setEditVolunteerNames] = useState("");
  const [existingMedia, setExistingMedia] = useState<MediaItem[]>([]);
  const [removedMediaIds, setRemovedMediaIds] = useState<string[]>([]);
  const [newAttachedMedia, setNewAttachedMedia] = useState<AttachedMedia[]>([]);
  const [showEditCamera, setShowEditCamera] = useState(false);
  const [isEditDragging, setIsEditDragging] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showCreateService, setShowCreateService] = useState(false);
  const [showCreateSermon, setShowCreateSermon] = useState(false);
  const [showManageSermons, setShowManageSermons] = useState(false);
  const [showManageServices, setShowManageServices] = useState(false);
  const [showManageEvents, setShowManageEvents] = useState(false);
  const [successEvent, setSuccessEvent] = useState<{ title: string; category: string; date: string; time: string; location: string } | null>(null);
  const [editingService, setEditingService] = useState<any | null>(null);
  const [showEditService, setShowEditService] = useState(false);

  // Sermon Edit and Delete states
  const [editingSermon, setEditingSermon] = useState<any | null>(null);
  const [showEditSermon, setShowEditSermon] = useState(false);
  const [deletingSermon, setDeletingSermon] = useState<any | null>(null);
  const [showClearSermonsConfirm, setShowClearSermonsConfirm] = useState(false);

  // Service Delete states
  const [deletingService, setDeletingService] = useState<any | null>(null);
  const [showClearServicesConfirm, setShowClearServicesConfirm] = useState(false);

  // Manage Sermons list states and handlers
  const [sermonsList, setSermonsList] = useState<any[]>([]);
  const [loadingSermons, setLoadingSermons] = useState(false);
  const [deletingSermonId, setDeletingSermonId] = useState<string | null>(null);
  const [clearingSeeded, setClearingSeeded] = useState(false);
  const [clearingSeededServices, setClearingSeededServices] = useState(false);

  // Manage Services list states and handlers
  const [servicesList, setServicesList] = useState<any[]>([]);
  const [loadingServices, setLoadingServices] = useState(false);
  const [deletingServiceId, setDeletingServiceId] = useState<string | null>(null);

  // Manage Events list states and handlers
  const [eventsReportList, setEventsReportList] = useState<any[]>([]);
  const [loadingEventsReport, setLoadingEventsReport] = useState(false);
  const [deletingEventsReportId, setDeletingEventsReportId] = useState<string | null>(null);
  const [viewingReport, setViewingReport] = useState<any | null>(null);
  const [viewingSermon, setViewingSermon] = useState<any | null>(null);
  const [viewingService, setViewingService] = useState<any | null>(null);

  // Search & Filter state for modals
  const [reportSearchQuery, setReportSearchQuery] = useState("");
  const [reportStatusFilter, setReportStatusFilter] = useState<"ALL" | "APPROVED" | "PENDING" | "REJECTED">("ALL");
  const [serviceSearchQuery, setServiceSearchQuery] = useState("");
  const [serviceStatusFilter, setServiceStatusFilter] = useState<"ALL" | "PUBLISHED" | "DRAFT">("ALL");
  const [sermonSearchQuery, setSermonSearchQuery] = useState("");
  const [sermonStatusFilter, setSermonStatusFilter] = useState<"ALL" | "PUBLISHED" | "DRAFT">("ALL");
  const [confirmDeleteServiceId, setConfirmDeleteServiceId] = useState<string | null>(null);
  const [confirmDeleteReportId, setConfirmDeleteReportId] = useState<string | null>(null);
  const [confirmDeleteSermonId, setConfirmDeleteSermonId] = useState<string | null>(null);

  const fetchAllSermons = async () => {
    setLoadingSermons(true);
    try {
      const res = await fetch(`/api/pastor/sermons?t=${Date.now()}`);
      const data = await res.json();
      if (res.ok && data.success) setSermonsList(data.sermons || []);
    } catch (err) {
      console.error("Failed to fetch sermons list:", err);
    } finally {
      setLoadingSermons(false);
    }
  };

  useEffect(() => {
    if (showManageSermons) fetchAllSermons();
  }, [showManageSermons]);

  const handleDeleteSermon = async (id: string) => {
    setDeletingSermonId(id);
    try {
      const token = await getIdToken();
      const res = await fetch(`/api/pastor/sermons?id=${id}`, {
        method: "DELETE",
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast("✅ Sermon Deleted", "Successfully deleted sermon from database.");
        fetchAllSermons();
        setDeletingSermon(null);
      } else {
        throw new Error(data.error || "Failed to delete sermon");
      }
    } catch (err: any) {
      alert(err.message || "Failed to delete sermon");
    } finally {
      setDeletingSermonId(null);
    }
  };

  const clearSeededSermons = async () => {
    setClearingSeeded(true);
    try {
      const token = await getIdToken();
      const res = await fetch("/api/pastor/clear-seeded-sermons", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast("🗑️ Seeded Sermons Cleared", `Removed ${data.deletedCount} static sermons. The landing page is now fully dynamic!`);
        fetchAllSermons();
        setShowClearSermonsConfirm(false);
      } else {
        throw new Error(data.error || "Failed to clear seeded sermons");
      }
    } catch (err: any) {
      alert(err.message || "Failed to clear seeded sermons");
    } finally {
      setClearingSeeded(false);
    }
  };

  const fetchAllServices = async () => {
    setLoadingServices(true);
    try {
      const res = await fetch("/api/events?status=ALL&limit=100");
      const data = await res.json();
      if (res.ok && data.success) setServicesList(data.events || []);
    } catch (err) {
      console.error("Failed to fetch services list:", err);
    } finally {
      setLoadingServices(false);
    }
  };

  useEffect(() => {
    if (showManageServices) fetchAllServices();
  }, [showManageServices]);

  const handleDeleteService = async (id: string) => {
    setDeletingServiceId(id);
    try {
      let token = null;
      try {
        token = await getIdToken();
      } catch (e) {
        console.warn("[EVENT MANAGER] getIdToken fallback:", e);
      }

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }

      const res = await fetch(`/api/events/${id}`, {
        method: "DELETE",
        headers,
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setServicesList((prev) => prev.filter((s) => s.id !== id));
        showToast("✅ Event Deleted", "Successfully deleted service/event from database.");
        fetchAllServices();
      } else {
        throw new Error(data.error || "Failed to delete service");
      }
    } catch (err: any) {
      console.error("[DELETE EVENT ERROR]:", err);
      alert(err.message || "Failed to delete service");
    } finally {
      setDeletingServiceId(null);
    }
  };

  const clearSeededServices = async () => {
    setClearingSeededServices(true);
    try {
      let token = null;
      try {
        token = await getIdToken();
      } catch (e) {
        console.warn("[EVENT MANAGER] getIdToken fallback:", e);
      }

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }

      const res = await fetch("/api/events/clear-seeded", {
        method: "POST",
        headers,
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setServicesList([]);
        showToast("🗑️ Sample Events Cleared", `Removed ${data.deletedCount || 0} sample events.`);
        fetchAllServices();
        setShowClearServicesConfirm(false);
      } else {
        throw new Error(data.error || "Failed to clear sample events");
      }
    } catch (err: any) {
      console.error("[CLEAR SAMPLE EVENTS ERROR]:", err);
      alert(err.message || "Failed to clear sample events");
    } finally {
      setClearingSeededServices(false);
    }
  };

  const fetchAllEventsReports = async () => {
    setLoadingEventsReport(true);
    try {
      const token = await getIdToken();
      const res = await fetch("/api/event-manager/reports?branchId=all&status=all", {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      const data = await res.json();
      if (res.ok && data.success) setEventsReportList(data.reports || []);
    } catch (err) {
      console.error("Failed to fetch reports list:", err);
    } finally {
      setLoadingEventsReport(false);
    }
  };

  useEffect(() => {
    if (showManageEvents) fetchAllEventsReports();
  }, [showManageEvents]);

  const handleDeleteReportFromModal = async (id: string) => {
    if (!confirm("Are you sure you want to delete this event report? This action cannot be undone.")) return;
    setDeletingEventsReportId(id);
    try {
      const token = await getIdToken();
      const response = await fetch(`/api/event-manager/reports/${id}`, {
        method: "DELETE",
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      const result = await response.json();
      if (response.ok && result.success) {
        showToast("🗑️ Report Deleted", "The field report has been successfully deleted.");
        fetchAllEventsReports();
        setReports(prev => prev.filter(r => r.id !== id));
      } else {
        alert(result.error || "Failed to delete report.");
      }
    } catch (err) {
      console.error("[PORTAL] Delete report error:", err);
      alert("A network error occurred while deleting the report.");
    } finally {
      setDeletingEventsReportId(null);
    }
  };

  const openEditModal = (report: DBReport) => {
    setEditingReport(report);
    setEditBranchId(report.branchId);
    setEditCustomBranchName("");
    setEditTitle(report.title);
    setEditDescription(report.description);
    setEditReportDate(report.reportDate.split("T")[0]);
    setEditAttendanceCount(report.attendanceCount);
    setEditOfferingAmount(report.offeringAmount);
    setEditVolunteerNames(report.volunteerNames.join(", "));
    setExistingMedia(report.media);
    setRemovedMediaIds([]);
    setNewAttachedMedia([]);
    setSaveError(null);
  };

  const handleUpdateReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReport || isSaving) return;
    if (editBranchId === "other" && !editCustomBranchName.trim()) {
      setSaveError("Please specify the new branch location / address.");
      return;
    }

    setIsSaving(true);
    setSaveError(null);

    let finalBranchId = editBranchId;
    if (editBranchId === "other") {
      try {
        const createRes = await fetch("/api/branches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: editCustomBranchName.trim() }),
        });
        const createData = await createRes.json();
        if (createRes.ok && createData.success && createData.branch) {
          finalBranchId = createData.branch.id;
          loadBranches();
        } else {
          throw new Error(createData.error || "Failed to register new branch");
        }
      } catch (err: any) {
        setSaveError(err.message || "Failed to create new branch location.");
        setIsSaving(false);
        return;
      }
    }

    const volunteersList = editVolunteerNames.split(",").map(n => n.trim()).filter(n => n.length > 0);
    const newImages = newAttachedMedia.filter(i => i.type === "IMAGE" && !i.isUploading).map(i => i.base64);
    const newVideos = newAttachedMedia.filter(i => i.type === "VIDEO" && !i.isUploading).map(i => i.base64);

    const updatePayload = {
      branchId: finalBranchId, title: editTitle, description: editDescription,
      attendanceCount: editAttendanceCount, offeringAmount: editOfferingAmount,
      reportDate: new Date(editReportDate).toISOString(),
      volunteerNames: volunteersList, removedMediaIds, newImages, newVideos,
    };

    try {
      const token = await getIdToken();
      const response = await fetch(`/api/event-manager/reports/${editingReport.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(updatePayload),
      });
      const result = await response.json();
      if (response.ok && result.success) {
        setReports(prev => prev.map(r => r.id === editingReport.id ? result.report : r));
        setEditingReport(null);
        showToast("✅ Report Updated", `Successfully updated report "${editTitle}".`);
      } else {
        setSaveError(result.error || "Failed to save updates.");
      }
    } catch (err: any) {
      console.error("[PORTAL] Update report error:", err);
      setSaveError("A network error occurred. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteReport = async (reportId: string) => {
    if (actionLoadingId === reportId) return;
    setActionLoadingId(reportId);
    try {
      const token = await getIdToken();
      const response = await fetch(`/api/event-manager/reports/${reportId}`, {
        method: "DELETE",
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      const result = await response.json();
      if (response.ok && result.success) {
        setReports(prev => prev.filter(r => r.id !== reportId));
        setEventsReportList(prev => prev.filter(r => r.id !== reportId));
        showToast("🗑️ Report Deleted", "The field report and landing page event have been deleted.");
      } else {
        alert(result.error || "Failed to delete report.");
      }
    } catch (err) {
      alert("A network error occurred while deleting the report.");
    } finally {
      setActionLoadingId(null);
      setDeletingReport(null);
    }
  };

  // Edit media handling helpers
  const handleEditPhotoCapture = (base64: string) => {
    const tempId = Math.random().toString(36).substring(2, 9);
    setNewAttachedMedia(prev => [...prev, {
      id: tempId, type: "IMAGE", base64,
      name: `captured-snap-${Date.now()}.jpg`,
      size: Math.round((base64.length * 3) / 4),
      progress: 100, isUploading: false
    }]);
    setShowEditCamera(false);
  };

  const processEditFile = (file: File) => {
    const isImage = file.type.startsWith("image/");
    const isVideo = file.type.startsWith("video/");
    if (!isImage && !isVideo) { alert("Unsupported file type."); return; }
    if (isImage && file.size > 10 * 1024 * 1024) { alert(`Image "${file.name}" exceeds 10MB.`); return; }
    if (isVideo && file.size > 100 * 1024 * 1024) { alert(`Video "${file.name}" exceeds 100MB.`); return; }

    const tempId = Math.random().toString(36).substring(2, 9);
    setNewAttachedMedia(prev => [...prev, {
      id: tempId, type: isImage ? "IMAGE" : "VIDEO",
      base64: "", name: file.name, size: file.size, progress: 10, isUploading: true
    }]);

    let simulatedProgress = 10;
    const progressInterval = setInterval(() => {
      simulatedProgress = Math.min(simulatedProgress + 15, 95);
      setNewAttachedMedia(prev => prev.map(item => item.id === tempId ? { ...item, progress: simulatedProgress } : item));
    }, 100);

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (isImage) {
        const img = new window.Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          const maxWidth = 1024;
          let width = img.width, height = img.height;
          if (width > maxWidth) { height = Math.floor((height * maxWidth) / width); width = maxWidth; }
          canvas.width = width; canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            const base64 = canvas.toDataURL("image/jpeg", 0.8);
            clearInterval(progressInterval);
            setNewAttachedMedia(prev => prev.map(item => item.id === tempId ? { ...item, base64, progress: 100, isUploading: false } : item));
          }
        };
        img.src = result;
      } else {
        clearInterval(progressInterval);
        setNewAttachedMedia(prev => prev.map(item => item.id === tempId ? { ...item, base64: result, progress: 100, isUploading: false } : item));
      }
    };
    reader.readAsDataURL(file);
  };

  const formatBytes = (bytes: number, decimals = 2) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024, dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  };

  const role = user?.role ?? "MEMBER";
  const isManagerOrAdmin = ["SUPER_ADMIN", "ADMIN", "EVENT_MANAGER"].includes(role);

  // Monitor network status
  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Fetch branches
  const loadBranches = useCallback(async () => {
    try {
      const response = await fetch("/api/field-volunteer/branches");
      if (response.ok) {
        const data = await response.json();
        if (data.success) setBranches(data.branches);
      }
    } catch (err) {
      console.error("[PORTAL] Error fetching branches:", err);
    }
  }, []);

  // Fetch reports list
  const loadReports = useCallback(async (bFilter: string, sFilter: string) => {
    setIsLoadingReports(true);
    try {
      const token = await getIdToken();
      const query = new URLSearchParams();
      if (bFilter !== "all") query.set("branchId", bFilter);
      if (sFilter !== "all") query.set("status", sFilter);
      const response = await fetch(`/api/event-manager/reports?${query.toString()}`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }
      });
      if (response.ok) {
        const data = await response.json();
        if (data.success) setReports(data.reports);
      }
    } catch (err) {
      console.error("[PORTAL] Error loading db reports:", err);
    } finally {
      setIsLoadingReports(false);
    }
  }, [getIdToken]);

  // Fetch offline queue size
  const loadQueue = async () => {
    try {
      const offlineQueue = await getQueuedReports();
      setQueuedReports(offlineQueue);
    } catch (err) {
      console.error("[PORTAL] Failed to load offline queue:", err);
    }
  };

  // Toast helper
  const showToast = (title: string, desc: string) => {
    setToastMessage({ title, desc });
    setTimeout(() => setToastMessage(null), 5000);
  };

  // Initial data load
  useEffect(() => {
    loadBranches();
    loadReports("all", "all");
    loadQueue();

    const unregister = registerAutoSync(getIdToken, () => {
      loadQueue();
      loadReports(branchFilter, statusFilter);
      setSyncMessage("Auto-sync completed successfully! 🎉");
      setTimeout(() => setSyncMessage(null), 5000);
    });
    return () => unregister();
  }, [loadBranches, loadReports, getIdToken]);

  // Reload reports when filters change (skip initial call)
  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return; }
    loadReports(branchFilter, statusFilter);
  }, [branchFilter, statusFilter, loadReports]);

  // Socket.io — connect ONCE, update refs for callbacks
  const branchFilterRef = useRef(branchFilter);
  const statusFilterRef = useRef(statusFilter);
  useEffect(() => { branchFilterRef.current = branchFilter; }, [branchFilter]);
  useEffect(() => { statusFilterRef.current = statusFilter; }, [statusFilter]);

  useEffect(() => {
    let active = true;

    getSharedSocket().then((socket) => {
      if (!socket || !active) return;
      socketRef.current = socket;

      socket.on("connect", () => {
        console.info("[SOCKET] Unified portal connected to realtime companion.");
      });

      socket.on("new_event_report", (payload: any) => {
        showToast("🔔 New Field Report", `Branch: ${payload.branchName} · Title: ${payload.title} (${payload.imagesCount} snaps)`);
        setFeed(prev => [{
          id: String(Date.now()),
          text: `Report "${payload.title}" submitted by ${payload.branchName} (${payload.attendanceCount} attended)`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          type: "upload"
        }, ...prev.slice(0, 19)]);
        loadReports(branchFilterRef.current, statusFilterRef.current);
      });

      socket.on("report_status_changed", (payload: any) => {
        setFeed(prev => [{
          id: String(Date.now()),
          text: `Report "${payload.title}" has been ${payload.status.toLowerCase()}`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          type: "status"
        }, ...prev.slice(0, 19)]);
        loadReports(branchFilterRef.current, statusFilterRef.current);
      });
    }).catch(() => {});

    return () => {
      active = false;
    };
  }, []); // ← intentionally empty: socket connects once

  // Handle manual sync trigger
  const triggerManualSync = async () => {
    if (queuedReports.length === 0 || isSyncing) return;
    setIsSyncing(true);
    setSyncMessage("Synchronizing files...");
    try {
      const token = await getIdToken();
      const results = await syncOfflineReports(token);
      await loadQueue();
      await loadReports(branchFilter, statusFilter);
      setSyncMessage(results.failedCount === 0
        ? `Sync complete! Successfully uploaded ${results.successCount} reports.`
        : `Sync partially complete. Success: ${results.successCount}, Failed: ${results.failedCount}.`);
    } catch (err) {
      setSyncMessage("Sync failed. Server unreachable.");
    } finally {
      setIsSyncing(false);
      setTimeout(() => setSyncMessage(null), 6000);
    }
  };

  // Handle report approvals
  const handleStatusChange = async (reportId: string, status: "APPROVED" | "REJECTED") => {
    setActionLoadingId(reportId);
    try {
      const token = await getIdToken();
      const response = await fetch("/api/event-manager/reports", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ reportId, status })
      });
      if (response.ok) {
        const data = await response.json();
        if (data.success) setReports(prev => prev.map(r => r.id === reportId ? { ...r, status } : r));
      }
    } catch (err) {
      console.error("[PORTAL] Error changing status:", err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const toggleReportExpanded = (id: string) => {
    setExpandedReports(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Summary counts (attendance & offering computed from APPROVED reports)
  const approvedReports = reports.filter(r => r.status === "APPROVED");
  const stats = {
    total: reports.length,
    pending: reports.filter(r => r.status === "PENDING").length,
    attendance: approvedReports.reduce((acc, curr) => acc + curr.attendanceCount, 0),
    offering: approvedReports.reduce((acc, curr) => acc + curr.offeringAmount, 0),
  };

  // Branch-wise Analytics Breakdown (from APPROVED reports)
  const branchStats = branches.map(branch => {
    const branchReports = approvedReports.filter(r => r.branchId === branch.id);
    return {
      name: branch.name,
      offering: branchReports.reduce((sum, r) => sum + r.offeringAmount, 0),
      attendance: branchReports.reduce((sum, r) => sum + r.attendanceCount, 0),
      count: branchReports.length
    };
  }).filter(b => b.count > 0);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070814] text-slate-900 dark:text-slate-100 transition-colors duration-300 flex flex-col pb-8 relative overflow-x-clip">
      
      {/* Dynamic Mesh Ambient Glow Background */}
      <div className="fixed inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-violet-900/25 via-slate-950 to-[#04050A] transition-colors duration-500" />
      <div className="fixed top-0 left-1/4 w-96 h-96 rounded-full bg-violet-600/10 dark:bg-violet-600/15 blur-[120px] pointer-events-none -z-10" />
      <div className="fixed bottom-10 right-10 w-96 h-96 rounded-full bg-indigo-600/10 dark:bg-indigo-600/15 blur-[140px] pointer-events-none -z-10" />

      {/* Top Header */}
      <header className="sticky top-0 z-30 shrink-0 w-full bg-white/95 dark:bg-[#0C0E22]/95 backdrop-blur-2xl border-b border-slate-200/80 dark:border-violet-500/20 px-4 sm:px-6 py-3 flex items-center justify-between shadow-md" style={{ isolation: 'isolate' }}>
        {/* Bottom Border Gradient */}
        <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-violet-500 via-indigo-500 to-purple-500" />

        <div className="flex items-center gap-2.5">
          <div className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-xl overflow-hidden border border-slate-200 dark:border-white/10 shadow-sm shrink-0">
            <Image src="/logo.png" alt="KCM Logo" fill className="object-cover" />
          </div>
          <div>
            <h1 className="text-xs sm:text-sm font-black tracking-tight text-slate-900 dark:text-white leading-none">{t.eventManager?.title || "Event Management"}</h1>
            <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mt-0.5 hidden sm:block">{t.eventManager?.subtitle || "Field Reporting & Operations"}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {/* Connection status */}
          <div className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border transition-all ${
            isOnline
              ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-300 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
              : "bg-amber-50 dark:bg-amber-500/10 border-amber-300 dark:border-amber-500/30 text-amber-700 dark:text-amber-400"
          }`}>
            <span className={`w-1.5 h-1.5 rounded-full ${isOnline ? "bg-emerald-500" : "bg-amber-500"}`} />
            <span>{isOnline ? (t.eventManager?.online || "ONLINE") : (t.eventManager?.offline || "OFFLINE MODE")}</span>
          </div>

          <div className="hidden sm:block"><LanguageToggle /></div>

          {["SUPER_ADMIN", "ADMIN"].includes(role) && (
            <button
              onClick={() => router.push("/portal-select")}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 text-xs font-bold transition-colors border border-slate-200/60 dark:border-white/10 text-slate-700 dark:text-slate-300"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span className="hidden sm:inline">{t.eventManager?.portalSelection || "Portal Selection"}</span>
            </button>
          )}

          <div className="h-5 w-px bg-slate-200 dark:bg-white/10 hidden sm:block" />

          <div className="flex items-center gap-2">
            {mounted && user && (
              <div className="hidden md:flex items-center gap-2 bg-slate-50 dark:bg-white/5 px-2.5 py-1.5 rounded-xl border border-slate-200/50 dark:border-white/5">
                <div className="w-5 h-5 rounded-lg bg-violet-100 dark:bg-violet-500/20 text-violet-600 dark:text-violet-400 flex items-center justify-center font-black text-xs uppercase shrink-0">
                  {(user.name || "EM").substring(0, 1).toUpperCase()}
                </div>
                <span className="text-[10px] font-black text-slate-700 dark:text-slate-200 max-w-[80px] truncate uppercase tracking-wide">
                  {user.name ? user.name.trim().split(" ")[0] : "Event Manager"}
                </span>
              </div>
            )}
            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-black transition-colors border border-rose-200/60 dark:border-rose-500/20 shrink-0"
              title={t.eventManager?.signOut || "Sign Out"}
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>{t.eventManager?.signOut || "Sign Out"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Floating Notification Toast */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 350, damping: 28 }}
            className="fixed bottom-6 right-4 sm:right-6 z-50 max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl p-4 shadow-2xl flex items-start gap-3"
          >
            <div className="bg-violet-100 dark:bg-violet-500/15 p-2 rounded-xl text-violet-600 dark:text-violet-400 shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h4 className="text-xs font-bold text-violet-700 dark:text-violet-300">{toastMessage.title}</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{toastMessage.desc}</p>
            </div>
            <button onClick={() => setToastMessage(null)} className="shrink-0 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 transition-colors">
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Image Lightbox */}
      <AnimatePresence>
        {expandedImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/92 flex items-center justify-center p-4"
            onClick={() => setExpandedImage(null)}
          >
            <button
              onClick={() => setExpandedImage(null)}
              className="absolute top-5 right-5 p-2 bg-white/15 hover:bg-white/25 rounded-full text-white transition-colors border border-white/15"
            >
              <X className="w-5 h-5" />
            </button>
            <motion.div
              initial={{ scale: 0.94 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.94 }}
              className="max-w-4xl max-h-[88vh] relative w-full h-full"
              onClick={e => e.stopPropagation()}
            >
              <img src={expandedImage} alt="Expanded Asset Preview" className="w-full h-full object-contain rounded-2xl" />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 mt-4 sm:mt-6 grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6 flex-1">

        {/* Left main content (3 cols) */}
        <div className="md:col-span-2 lg:col-span-3 space-y-4 sm:space-y-5">

          {/* Welcome + Outbox Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">

            {/* Welcome Banner */}
            <div className="sm:col-span-2 relative overflow-hidden rounded-2xl p-4 sm:p-5 text-white shadow-lg bg-gradient-to-br from-violet-600 via-indigo-600 to-indigo-800 border border-white/10 flex flex-col justify-between min-h-[140px] sm:min-h-[180px]">
              <div className="absolute top-0 right-0 w-40 h-40 rounded-full bg-white/5 blur-2xl pointer-events-none" />
              <div className="absolute bottom-0 left-0 w-32 h-32 rounded-full bg-cyan-400/10 blur-2xl pointer-events-none" />
              <div className="absolute -right-4 -bottom-4 opacity-[0.04] pointer-events-none">
                <Building2 className="w-32 h-32 text-white" />
              </div>
              <div className="space-y-2 relative z-10">
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/20 border border-white/20 text-[9px] font-black uppercase tracking-widest text-white/90">
                    <Sparkles className="w-3 h-3 text-yellow-300" />
                    {t.eventManager?.welcomeConsole || "Operations Console"}
                  </span>
                  <div className="sm:hidden shrink-0"><LanguageToggle /></div>
                </div>
                <h2 className="text-lg sm:text-xl md:text-2xl font-black mt-2 tracking-tight leading-tight text-white">
                  {t.eventManager?.welcomeTitle || "Welcome, Event Manager! 🙏"}
                </h2>
                <p className="text-[11px] sm:text-xs text-white/75 leading-relaxed max-w-lg font-medium">
                  {t.eventManager?.welcomeDesc || "Submit real-time reports of branch service attendance, tithes, prayers, and media captures. Offline data syncs automatically."}
                </p>
              </div>
            </div>

            {/* Offline Outbox */}
            <div className="relative overflow-hidden bg-white/90 dark:bg-[#0E1026] border border-slate-200/80 dark:border-violet-500/20 backdrop-blur-xl rounded-2xl p-3.5 sm:p-4 shadow-md flex flex-col justify-between hover:border-violet-400/50 dark:hover:border-violet-400/40 transition-colors">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-2.5 sm:pb-3 mb-2.5 sm:mb-3">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">{t.eventManager?.outboxTitle || "Offline Outbox"}</h3>
                  <p className="text-[9px] text-slate-500 dark:text-slate-300 font-bold mt-0.5">{t.eventManager?.outboxSubtitle || "Queue status"}</p>
                </div>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  queuedReports.length > 0
                    ? "bg-amber-50 border-amber-300 text-amber-700 dark:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-300"
                    : "bg-slate-50 border-slate-200 text-slate-600 dark:bg-white/10 dark:border-white/10 dark:text-slate-300"
                }`}>
                  {queuedReports.length} {t.eventManager?.pendingOpt ? t.eventManager.pendingOpt.toLowerCase() : "pending"}
                </span>
              </div>

              {queuedReports.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center py-2 sm:py-4 text-center">
                  <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-500/20 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center mb-2">
                    <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <p className="text-xs font-black text-slate-900 dark:text-white">{t.eventManager?.outboxInSync || "All data in sync"}</p>
                  <p className="text-[9px] text-slate-500 dark:text-slate-300 font-bold mt-0.5">{t.eventManager?.outboxInSyncSub || "Ready for offline usage"}</p>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-24 overflow-y-auto mb-3">
                  {queuedReports.map(report => (
                    <div key={report.id} className="bg-slate-50 dark:bg-violet-950/40 border border-slate-100 dark:border-violet-500/20 p-2 rounded-lg flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-bold text-slate-800 dark:text-slate-200 truncate flex-1">{report.title}</span>
                      <span className="text-[8px] text-amber-700 dark:text-amber-300 font-bold uppercase bg-amber-50 dark:bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-500/30">Queued</span>
                    </div>
                  ))}
                </div>
              )}

              {queuedReports.length > 0 && isOnline ? (
                <button
                  onClick={triggerManualSync}
                  disabled={isSyncing}
                  className="w-full h-9 bg-gradient-to-r from-violet-600 via-indigo-600 to-violet-600 hover:from-violet-500 hover:to-indigo-500 text-white rounded-xl text-xs font-black transition-all disabled:opacity-50 flex items-center justify-center gap-1.5 active:scale-95 shadow-md shadow-violet-500/20"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin" : ""}`} />
                  {t.eventManager?.syncNowBtn || "Sync Outbox Now"}
                </button>
              ) : (
                <div className="h-9 flex items-center justify-center text-[10px] text-slate-500 dark:text-slate-300 border border-dashed border-slate-200 dark:border-violet-500/25 rounded-xl font-bold bg-slate-50/50 dark:bg-slate-950/40">
                  {isOnline ? (t.eventManager?.outboxDone || "Outbox in sync") : (t.eventManager?.outboxNeedsConn || "Sync requires connection")}
                </div>
              )}
            </div>
          </div>

          {/* Quick Actions Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">

            {/* Action Card 1: Event Reports */}
            <div className="bg-white/90 dark:bg-[#0E1026] border border-violet-200/80 dark:border-violet-500/20 rounded-2xl p-3.5 sm:p-4 shadow-md flex flex-col sm:justify-between hover:shadow-xl hover:shadow-violet-500/10 hover:border-violet-400/60 dark:hover:border-violet-400/50 transition-all duration-200 border-l-4 sm:border-l-0 sm:border-t-2 border-l-violet-500 sm:border-t-violet-500">
              <div className="flex items-center sm:items-start sm:flex-col gap-3 sm:gap-0 sm:space-y-2.5">
                <div className="relative w-10 h-10 shrink-0">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow-md shadow-violet-500/25">
                    <ClipboardList className="w-4.5 h-4.5 text-white" />
                  </div>
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-emerald-500 rounded-full border-2 border-white dark:border-slate-900 flex items-center justify-center">
                    <Zap className="w-2 h-2 text-white" />
                  </span>
                </div>
                <div className="flex-1">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">Event Reports</h4>
                  <p className="text-[10px] text-slate-600 dark:text-slate-300 font-semibold mt-0.5 leading-normal hidden sm:block">Submit branch logs, attendance & daily tithes</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-3 sm:mt-4">
                <Link href="/event-manager/report" className="flex items-center justify-center gap-1 py-2 bg-gradient-to-r from-violet-600 via-indigo-600 to-violet-600 hover:from-violet-500 hover:to-indigo-500 text-white rounded-xl text-[10px] font-black transition-all active:scale-95 shadow-md shadow-violet-500/20 text-center">
                  <ScrollText className="w-3 h-3" /> Create
                </Link>
                <button
                  type="button"
                  onClick={() => setShowManageEvents(true)}
                  className="flex items-center justify-center gap-1 py-2 bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200/90 dark:bg-violet-950/40 dark:hover:bg-violet-900/60 dark:text-violet-200 dark:border-violet-500/30 rounded-xl text-[10px] font-black transition-all active:scale-95 shadow-xs"
                >
                  <ListChecks className="w-3.5 h-3.5 text-violet-600 dark:text-violet-300" /> Manage
                </button>
              </div>
            </div>

            {/* Action Card 2: Worship Services */}
            <div className="bg-white/90 dark:bg-[#0E1026] border border-indigo-200/80 dark:border-indigo-500/20 rounded-2xl p-3.5 sm:p-4 shadow-md flex flex-col sm:justify-between hover:shadow-xl hover:shadow-indigo-500/10 hover:border-indigo-400/60 dark:hover:border-indigo-400/50 transition-all duration-200 border-l-4 sm:border-l-0 sm:border-t-2 border-l-indigo-500 sm:border-t-indigo-500">
              <div className="flex items-center sm:items-start sm:flex-col gap-3 sm:gap-0 sm:space-y-2.5">
                <div className="relative w-10 h-10 shrink-0">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-md shadow-indigo-500/25">
                    <HeartHandshake className="w-4.5 h-4.5 text-white" />
                  </div>
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-amber-400 rounded-full border-2 border-white dark:border-slate-900 flex items-center justify-center">
                    <Star className="w-2 h-2 text-white" />
                  </span>
                </div>
                <div className="flex-1">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">Worship Services</h4>
                  <p className="text-[10px] text-slate-600 dark:text-slate-300 font-semibold mt-0.5 leading-normal hidden sm:block">Schedule new services or branch activities</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-3 sm:mt-4">
                <button onClick={() => setShowCreateService(true)} className="flex items-center justify-center gap-1 py-2 bg-gradient-to-r from-indigo-600 via-cyan-600 to-indigo-600 hover:from-indigo-500 hover:to-cyan-500 text-white rounded-xl text-[10px] font-black transition-all active:scale-95 shadow-md shadow-indigo-500/20">
                  <Radio className="w-3 h-3" /> Schedule
                </button>
                <button
                  type="button"
                  onClick={() => setShowManageServices(true)}
                  className="flex items-center justify-center gap-1 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/90 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/60 dark:text-indigo-200 dark:border-indigo-500/30 rounded-xl text-[10px] font-black transition-all active:scale-95 shadow-xs"
                >
                  <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-300" /> Manage
                </button>
              </div>
            </div>

            {/* Action Card 3: Sermon Library */}
            <div className="bg-white/90 dark:bg-[#0E1026] border border-fuchsia-200/80 dark:border-fuchsia-500/20 rounded-2xl p-3.5 sm:p-4 shadow-md flex flex-col sm:justify-between hover:shadow-xl hover:shadow-fuchsia-500/10 hover:border-fuchsia-400/60 dark:hover:border-fuchsia-400/50 transition-all duration-200 border-l-4 sm:border-l-0 sm:border-t-2 border-l-fuchsia-500 sm:border-t-fuchsia-500">
              <div className="flex items-center sm:items-start sm:flex-col gap-3 sm:gap-0 sm:space-y-2.5">
                <div className="relative w-10 h-10 shrink-0">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-fuchsia-500 to-purple-600 flex items-center justify-center shadow-md shadow-fuchsia-500/25">
                    <Mic2 className="w-4.5 h-4.5 text-white" />
                  </div>
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-rose-500 rounded-full border-2 border-white dark:border-slate-900 flex items-center justify-center">
                    <Video className="w-2 h-2 text-white" />
                  </span>
                </div>
                <div className="flex-1">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">Sermon Library</h4>
                  <p className="text-[10px] text-slate-600 dark:text-slate-300 font-semibold mt-0.5 leading-normal hidden sm:block">Upload messages or record new sermons</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-3 sm:mt-4">
                <button type="button" onClick={() => setShowCreateSermon(true)} className="flex items-center justify-center gap-1 py-2 bg-gradient-to-r from-fuchsia-600 via-purple-600 to-fuchsia-600 hover:from-fuchsia-500 hover:to-purple-500 text-white rounded-xl text-[10px] font-black transition-all active:scale-95 shadow-md shadow-fuchsia-500/20">
                  <CloudUpload className="w-3 h-3" /> Upload
                </button>
                <button
                  type="button"
                  onClick={() => setShowManageSermons(true)}
                  className="flex items-center justify-center gap-1 py-2 bg-fuchsia-50 hover:bg-fuchsia-100 text-fuchsia-700 border border-fuchsia-200/90 dark:bg-fuchsia-950/40 dark:hover:bg-fuchsia-900/60 dark:text-fuchsia-200 dark:border-fuchsia-500/30 rounded-xl text-[10px] font-black transition-all active:scale-95 shadow-xs"
                >
                  <BookOpen className="w-3.5 h-3.5 text-fuchsia-600 dark:text-fuchsia-300" /> Manage
                </button>
              </div>
            </div>
          </div>

          {/* Sync notification banner */}
          <AnimatePresence>
            {syncMessage && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-500/30 p-3.5 rounded-xl flex items-start gap-2.5 text-indigo-700 dark:text-indigo-200 shadow-sm"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <p className="text-xs font-semibold leading-relaxed">{syncMessage}</p>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Stats counters (managers/admins only) */}
          {!mounted ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
              {[1, 2, 3].map(i => (
                <div key={i} className={`h-24 bg-slate-100 dark:bg-[#0E1026] border border-slate-200/60 dark:border-violet-500/15 rounded-2xl animate-pulse ${i === 3 ? 'col-span-2 sm:col-span-1' : ''}`} />
              ))}
            </div>
          ) : (
            isManagerOrAdmin && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                {/* Total Reports */}
                <div className="col-span-1 relative overflow-hidden bg-gradient-to-br from-violet-50 to-indigo-50/50 dark:from-violet-950/40 dark:to-indigo-900/30 border border-violet-200 dark:border-violet-500/30 rounded-2xl p-3 sm:p-4 shadow-md flex justify-between items-center border-l-4 border-l-violet-500">
                  <div className="space-y-0.5">
                    <span className="text-[10px] font-black text-violet-800 dark:text-violet-200 uppercase tracking-widest block truncate">Total Reports</span>
                    <div className="flex items-baseline gap-1">
                      <p className="text-xl sm:text-2xl font-black text-violet-950 dark:text-white tracking-tight">{stats.total}</p>
                      <span className="text-[10px] font-extrabold text-violet-700 dark:text-violet-300 hidden sm:inline">{t.eventManager?.logsUnit || "logs"}</span>
                    </div>
                  </div>
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow-md shadow-violet-500/25 shrink-0">
                    <BarChart3 className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-white" />
                  </div>
                </div>

                {/* Pending Review */}
                <div className="col-span-1 relative overflow-hidden bg-gradient-to-br from-amber-50 to-orange-50/50 dark:from-amber-950/40 dark:to-orange-900/30 border border-amber-200 dark:border-amber-500/30 rounded-2xl p-3 sm:p-4 shadow-md flex justify-between items-center border-l-4 border-l-amber-500">
                  <div className="space-y-0.5">
                    <span className="text-[10px] font-black text-amber-800 dark:text-amber-200 uppercase tracking-widest block truncate">Pending Review</span>
                    <div className="flex items-baseline gap-1">
                      <p className="text-xl sm:text-2xl font-black text-amber-950 dark:text-white tracking-tight">{stats.pending}</p>
                      <span className="text-[10px] font-extrabold text-amber-700 dark:text-amber-300 hidden sm:inline">{t.eventManager?.needsActionUnit || "needs action"}</span>
                    </div>
                  </div>
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center shadow-md shadow-amber-500/25 shrink-0">
                    <WalletCards className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-white" />
                  </div>
                </div>

                {/* Total Attendance */}
                <div className="col-span-2 sm:col-span-1 relative overflow-hidden bg-gradient-to-br from-emerald-50 to-teal-50/50 dark:from-emerald-950/40 dark:to-teal-900/30 border border-emerald-200 dark:border-emerald-500/30 rounded-2xl p-3 sm:p-4 shadow-md flex justify-between items-center border-l-4 border-l-emerald-500">
                  <div className="space-y-0.5">
                    <span className="text-[10px] font-black text-emerald-800 dark:text-emerald-200 uppercase tracking-widest block">{t.eventManager?.totalAttendance || "Total Attendance"}</span>
                    <div className="flex items-baseline gap-1">
                      <p className="text-xl sm:text-2xl font-black text-emerald-950 dark:text-white tracking-tight">{stats.attendance}</p>
                      <span className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">{t.eventManager?.peopleUnit || "people"}</span>
                    </div>
                  </div>
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center shadow-md shadow-emerald-500/25 shrink-0">
                    <TrendingUp className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-white" />
                  </div>
                </div>
              </div>
            )
          )}

          {/* Filters and Search toolbar */}
          <div className="bg-white/90 dark:bg-[#0E1026] border border-slate-200/80 dark:border-violet-500/20 backdrop-blur-xl rounded-2xl p-3.5 sm:px-5 shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow-md shadow-violet-500/20 shrink-0">
                <LayoutDashboard className="w-4 h-4 text-white" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                  {t.eventManager?.dbTitle || "Reports Database"}
                  <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-violet-600 dark:bg-violet-600 text-white dark:text-white border border-violet-500 shadow-sm">
                    {reports.length} {reports.length === 1 ? "Report" : "Reports"}
                  </span>
                </h3>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              {reports.length > 0 && (
                <button
                  onClick={exportToCSV}
                  className="h-9 px-3.5 rounded-xl bg-slate-900 dark:bg-violet-600 hover:bg-slate-700 dark:hover:bg-violet-500 text-white text-xs font-bold transition-colors shadow-md shadow-violet-500/20 flex items-center gap-1.5 active:scale-95"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t.eventManager?.exportCsvBtn || "Export CSV"}
                </button>
              )}

              <div className="relative flex items-center flex-1 sm:flex-initial min-w-[120px]">
                <select
                  value={branchFilter}
                  onChange={e => setBranchFilter(e.target.value)}
                  className="h-9 pl-3 pr-8 rounded-xl bg-slate-50 dark:bg-[#161836] border border-slate-200 dark:border-violet-500/30 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500 w-full appearance-none transition-all cursor-pointer"
                >
                  <option value="all">{t.eventManager?.allBranchesOpt || "All Branches"}</option>
                  {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 pointer-events-none text-slate-400 dark:text-slate-300" />
              </div>

              <div className="relative flex items-center flex-1 sm:flex-initial min-w-[130px]">
                <select
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                  className="h-9 pl-3 pr-8 rounded-xl bg-slate-50 dark:bg-[#161836] border border-slate-200 dark:border-violet-500/30 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500 w-full appearance-none transition-all cursor-pointer"
                >
                  <option value="all">{t.eventManager?.allStatusesOpt || "All Statuses"}</option>
                  <option value="PENDING">{t.eventManager?.pendingOpt || "Pending Approval"}</option>
                  <option value="APPROVED">{t.eventManager?.approvedOpt || "Approved"}</option>
                  <option value="REJECTED">{t.eventManager?.rejectedOpt || "Rejected"}</option>
                </select>
                <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 pointer-events-none text-slate-400 dark:text-slate-300" />
              </div>
            </div>
          </div>

          {/* Database Reports Feed */}
          {isLoadingReports ? (
            <div className="space-y-4">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-36 bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 dark:from-violet-950/30 dark:via-[#0E1026] dark:to-violet-950/30 border border-slate-200/60 dark:border-violet-500/15 rounded-2xl animate-pulse" />
              ))}
            </div>
          ) : reports.length === 0 ? (
            <div className="py-14 px-6 text-center bg-gradient-to-br from-white via-slate-50 to-indigo-50/30 dark:from-[#0E1026] dark:via-[#0E1026] dark:to-violet-950/30 backdrop-blur-xl border border-slate-200 dark:border-violet-500/25 rounded-3xl shadow-xl space-y-5 max-w-lg mx-auto transition-all">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-600 via-violet-600 to-purple-600 text-white border border-white/20 flex items-center justify-center mx-auto shadow-lg shadow-indigo-500/25">
                <ClipboardList className="w-8 h-8 text-white" />
              </div>
              <div className="space-y-1.5 max-w-sm mx-auto">
                <h4 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">
                  {t.eventManager?.noReportsTitle || "No Reports Found"}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 font-semibold leading-relaxed">
                  {t.eventManager?.noReportsDesc || "There are no submitted logs matching your filters. Submit an events report or check another branch."}
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 flex-wrap pt-1">
                <Link
                  href="/event-manager/report"
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 via-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-xl text-xs font-black transition-all shadow-md shadow-indigo-500/25 active:scale-95"
                >
                  <PlusCircle className="w-4 h-4" /> {t.eventManager?.createFirstReportBtn || "Create Events Report"}
                </Link>
                <button
                  type="button"
                  onClick={() => setShowManageEvents(true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-100 dark:bg-violet-600/40 hover:bg-slate-200 dark:hover:bg-violet-600/70 text-slate-800 dark:text-white rounded-xl text-xs font-black transition-all border border-slate-200 dark:border-violet-400/60 active:scale-95 shadow-sm"
                >
                  <Settings className="w-4 h-4 text-slate-700 dark:text-white" /> {t.eventManager?.manageEventsBtn || "Manage Events"}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <AnimatePresence initial={false}>
                {reports.map(report => {
                  const isExpanded = expandedReports[report.id] || false;
                  const statusColor = report.status === "APPROVED" ? "border-l-emerald-500" : report.status === "REJECTED" ? "border-l-rose-500" : "border-l-amber-500";
                  return (
                    <motion.div
                      key={report.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.97 }}
                      transition={{ duration: 0.18 }}
                      className={`relative bg-white/90 dark:bg-[#0E1026] border border-slate-200/70 dark:border-violet-500/20 rounded-2xl p-5 shadow-md space-y-4 hover:shadow-xl hover:border-violet-400/50 dark:hover:border-violet-400/40 backdrop-blur-xl transition-all duration-200 border-l-4 ${statusColor}`}
                    >
                      {/* Header info */}
                      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 border-b border-slate-100 dark:border-white/10 pb-3.5">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 text-[9px] font-black uppercase tracking-wider bg-violet-600 dark:bg-violet-600 text-white dark:text-white border border-violet-500 rounded-lg shadow-sm">
                              {report.branch.name}
                            </span>
                            <span className={`px-2 py-0.5 text-[9px] font-black uppercase tracking-wider rounded-lg border flex items-center gap-1 ${
                              report.status === "APPROVED"
                                ? "bg-emerald-600 text-white border-emerald-700 shadow-sm"
                                : report.status === "REJECTED"
                                ? "bg-rose-600 text-white border-rose-700 shadow-sm"
                                : "bg-amber-500 text-white border-amber-600 shadow-sm"
                            }`}>
                              <span className="w-1.5 h-1.5 rounded-full bg-white" />
                              {report.status === "APPROVED" ? (t.eventManager?.approvedOpt || "Approved")
                                : report.status === "REJECTED" ? (t.eventManager?.rejectedOpt || "Rejected")
                                : (t.eventManager?.pendingOpt || "Pending")}
                            </span>
                          </div>
                          <h3 className="text-sm font-black text-slate-900 dark:text-white leading-tight">{report.title}</h3>
                        </div>

                        <div className="text-[10px] font-black text-slate-700 dark:text-slate-200 uppercase tracking-wider shrink-0 space-y-1">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-violet-500 dark:text-violet-400" />
                            <span>{new Date(report.reportDate).toLocaleDateString("en-IN", { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                          </div>
                          <div className="text-[9px] flex items-center gap-1">
                            <User className="w-3 h-3 text-indigo-500 dark:text-indigo-400" />
                            <span className="font-extrabold text-slate-700 dark:text-slate-200">{t.eventManager?.byLabel || "By"}: {report.createdBy.name}</span>
                          </div>
                        </div>
                      </div>

                      {/* Complete report notes */}
                      <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200 font-medium whitespace-pre-wrap bg-slate-50/80 dark:bg-[#151736] p-3 rounded-xl border border-slate-200/60 dark:border-violet-500/15">
                        {report.description || "No description provided."}
                      </p>

                      {/* GPS / Location Badge */}
                      {report.gpsLocation ? (
                        <div className="bg-slate-50/80 dark:bg-[#151736] border border-slate-100/80 dark:border-violet-500/15 p-3 rounded-xl text-xs">
                          <div className="space-y-0.5">
                            <span className="text-[9px] text-slate-500 dark:text-slate-400 font-black uppercase tracking-wider block">{t.eventManager?.gpsLabel || "GPS coordinates"}</span>
                            <span className="font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5 mt-0.5 text-xs">
                              <MapPin className="w-3 h-3 text-rose-500 shrink-0" />
                              <span className="truncate">{report.gpsLocation}</span>
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100/80 dark:bg-[#151736] border border-slate-200/70 dark:border-violet-500/20 text-[11px] font-bold text-slate-600 dark:text-slate-300 w-fit">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{t.eventManager?.inBranchManual || "In-Branch / Manual"}</span>
                        </div>
                      )}

                      {/* Actions Row */}
                      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center sm:justify-between border-t border-slate-100 dark:border-white/10 pt-3.5">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => toggleReportExpanded(report.id)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-[10px] font-extrabold text-white transition-all shadow-md shadow-violet-500/20 active:scale-95"
                          >
                            <span className="text-white font-bold">{isExpanded ? "Show Less" : "View Details"}</span>
                            <ChevronRight className={`w-3.5 h-3.5 text-white transition-transform duration-200 ${isExpanded ? "rotate-90" : ""}`} />
                          </button>

                          {(report.status !== "APPROVED" ? (isManagerOrAdmin || (report.createdById === user?.uid && report.status === "PENDING")) : ["SUPER_ADMIN", "ADMIN", "PASTOR"].includes(user?.role || "")) && (
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => openEditModal(report)}
                                className="p-1.5 bg-slate-100 hover:bg-violet-50 dark:bg-white/10 dark:hover:bg-violet-500/20 rounded-xl border border-slate-200/50 dark:border-white/10 transition-colors text-slate-600 hover:text-violet-600 dark:text-slate-300 dark:hover:text-violet-200"
                                title="Edit Report"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => setDeletingReport(report)}
                                disabled={actionLoadingId === report.id}
                                className="p-1.5 bg-slate-100 hover:bg-rose-50 dark:bg-white/10 dark:hover:bg-rose-500/20 rounded-xl border border-slate-200/50 dark:border-white/10 transition-colors text-slate-600 hover:text-rose-600 dark:text-slate-300 dark:hover:text-rose-400"
                                title="Delete Report"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Approval buttons */}
                        {isManagerOrAdmin && report.status === "PENDING" && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              onClick={() => handleStatusChange(report.id, "REJECTED")}
                              disabled={actionLoadingId === report.id}
                              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-800/40 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-black hover:bg-rose-100 transition-colors disabled:opacity-50 active:scale-95 min-w-[90px]"
                            >
                              <X className="w-3.5 h-3.5 shrink-0" />
                              {t.eventManager?.rejectBtn || "Reject"}
                            </button>
                            <button
                              onClick={() => handleStatusChange(report.id, "APPROVED")}
                              disabled={actionLoadingId === report.id}
                              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black shadow-md shadow-emerald-600/20 transition-all disabled:opacity-50 active:scale-95 min-w-[90px]"
                            >
                              {actionLoadingId === report.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5 shrink-0" />}
                              {t.eventManager?.approveBtn || "Approve"}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Expandable Content */}
                      <AnimatePresence initial={false}>
                        {isExpanded && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.2, ease: "easeInOut" }}
                            className="overflow-hidden space-y-4 border-t border-slate-100 dark:border-white/10 pt-4"
                          >
                            <div>
                              <span className="text-[9px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest block mb-1">{t.eventManager?.notesLabel || "Report Notes"}</span>
                              <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200 font-semibold">
                                {report.description || "No description provided."}
                              </p>
                            </div>

                            {report.volunteerNames.length > 0 && (
                              <div>
                                <span className="text-[9px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest block mb-1.5">{t.eventManager?.attendingLabel || "Attending Volunteers"}</span>
                                <div className="flex flex-wrap gap-1.5">
                                  {report.volunteerNames.map((name, idx) => (
                                    <span key={idx} className="bg-violet-50 dark:bg-violet-500/20 border border-violet-200 dark:border-violet-500/30 px-2.5 py-0.5 rounded-lg text-[9px] font-black text-violet-700 dark:text-violet-300">
                                      {name}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {report.media.length > 0 && (
                              <div className="border-t border-slate-100 dark:border-white/10 pt-4">
                                <span className="text-[9px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest block mb-2">{t.eventManager?.snapsLabel || "Event Snaps"} ({report.media.length})</span>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                  {report.media.map(item => (
                                    <div
                                      key={item.id}
                                      onClick={() => setExpandedImage(item.url)}
                                      className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200/50 dark:border-white/15 cursor-pointer group shadow-sm"
                                    >
                                      <img src={item.url} alt="Snap upload" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity duration-200">
                                        <Maximize2 className="w-4 h-4 text-white" />
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>

                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}

        </div>

        {/* Right Sidebar (1 col) */}
        <div className="space-y-4 sm:space-y-5">

          {/* Branch metrics breakdown */}
          {branchStats.length > 0 && (
            <div className="bg-white/90 dark:bg-[#0E1026] border border-violet-200/80 dark:border-violet-500/20 backdrop-blur-xl rounded-2xl p-4 shadow-md">
              <div className="flex items-center gap-2 border-b border-slate-100 dark:border-white/10 pb-3 mb-4">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-md shadow-emerald-500/20">
                  <TrendingUp className="w-3.5 h-3.5 text-white" />
                </div>
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">{t.eventManager?.branchShareTitle || "Branch Share"}</h3>
                  <p className="text-[9px] text-slate-500 dark:text-slate-300 font-bold">{t.eventManager?.branchShareDesc || "Offering & Log contribution"}</p>
                </div>
              </div>
              <div className="space-y-3.5">
                {branchStats.map((stat, idx) => {
                  const maxOffering = Math.max(...branchStats.map(b => b.offering), 1);
                  const percentage = (stat.offering / maxOffering) * 100;
                  const gradients = ["from-emerald-500 to-teal-500", "from-violet-500 to-pink-500", "from-amber-500 to-orange-500", "from-cyan-500 to-blue-500", "from-fuchsia-500 to-purple-500"];
                  const textColors = ["text-emerald-700 dark:text-emerald-300", "text-violet-700 dark:text-violet-300", "text-amber-700 dark:text-amber-300", "text-cyan-700 dark:text-cyan-300", "text-fuchsia-700 dark:text-fuchsia-300"];
                  return (
                    <div key={stat.name} className="space-y-1">
                      <div className="flex justify-between text-[11px] font-extrabold">
                        <span className="text-slate-800 dark:text-slate-200 truncate pr-2 max-w-[120px]">{stat.name}</span>
                        <span className={`${textColors[idx % textColors.length]} shrink-0 font-black`}>₹{stat.offering.toLocaleString("en-IN")}</span>
                      </div>
                      <div className="w-full bg-slate-100 dark:bg-white/10 h-1.5 rounded-full overflow-hidden">
                        <div className={`bg-gradient-to-r ${gradients[idx % gradients.length]} h-full rounded-full transition-all duration-500`} style={{ width: `${percentage}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Live Activity Feed */}
          <div className="bg-white/90 dark:bg-[#0E1026] border border-violet-200/80 dark:border-violet-500/20 backdrop-blur-xl rounded-2xl p-4 shadow-md">
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-white/10 pb-3 mb-4">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow-md shadow-violet-500/20">
                <Radio className="w-3.5 h-3.5 text-white" />
              </div>
              <div className="flex-1">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">{t.eventManager?.liveUpdatesTitle || "Live Updates"}</h3>
                <p className="text-[9px] text-slate-500 dark:text-slate-300 font-bold">{t.eventManager?.liveUpdatesDesc || "Real-time companion feed"}</p>
              </div>
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0 animate-pulse shadow-sm shadow-emerald-500/50" />
            </div>

            <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1 custom-scrollbar">
              {feed.map(act => {
                const colorConfig = {
                  sys: { border: "border-sky-200 dark:border-sky-500/30", bullet: "bg-sky-500", text: "text-sky-800 dark:text-sky-200", bg: "bg-sky-50/80 dark:bg-sky-500/10" },
                  upload: { border: "border-violet-200 dark:border-violet-500/30", bullet: "bg-violet-500", text: "text-violet-800 dark:text-violet-200", bg: "bg-violet-50/80 dark:bg-violet-500/10" },
                  status: { border: "border-amber-200 dark:border-amber-500/30", bullet: "bg-amber-500", text: "text-amber-800 dark:text-amber-200", bg: "bg-amber-50/80 dark:bg-amber-500/10" }
                };
                const config = colorConfig[act.type] || colorConfig.sys;
                return (
                  <div key={act.id} className={`text-xs p-2.5 rounded-xl border ${config.border} ${config.bg} space-y-1 border-l-2 pl-3`}>
                    <div className="flex items-center justify-between">
                      <span className="text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-white dark:bg-[#161836] border border-slate-200/60 dark:border-violet-500/30 text-slate-800 dark:text-slate-200">
                        {act.type}
                      </span>
                      <span className="text-[8px] text-slate-500 dark:text-slate-400 font-bold">{act.time}</span>
                    </div>
                    <p className={`font-bold ${config.text} leading-relaxed text-[11px]`}>{act.text}</p>
                  </div>
                );
              })}
            </div>
          </div>

        </div>

      </main>

      {/* Footer */}
      <footer className="mt-8 pb-6 w-full max-w-7xl mx-auto px-4 sm:px-6">
        <div className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 text-center leading-relaxed">
          <span className="block sm:inline">&copy; 2026 Kingdom of Christ Ministries. All rights reserved.</span>
          <span className="hidden sm:inline text-violet-500 mx-1.5">✦</span>
          <span className="block sm:inline mt-1 sm:mt-0">
            <span className="sm:hidden text-violet-500 mr-1.5">✦</span>
            Developed by{' '}
            <a href="https://valluri-rahul-portfolio.vercel.app/" target="_blank" rel="noopener noreferrer" className="hover:text-violet-500 transition-colors underline decoration-violet-500/30 underline-offset-2 font-bold">
              VALLURI RAHUL
            </a>.
            <span className="text-violet-500 ml-1.5">✦</span>
          </span>
        </div>
      </footer>

      {/* ═══════════════════════════════════════ MODALS ═══════════════════════════════════════ */}

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deletingReport && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4"
            onClick={() => setDeletingReport(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl p-6 shadow-2xl max-w-md w-full space-y-5"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-start gap-4">
                <div className="bg-rose-50 dark:bg-rose-500/10 p-2.5 rounded-xl text-rose-600 dark:text-rose-400 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">{t.eventManager?.deleteTitle || "Delete Field Report"}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium leading-relaxed">
                    {(t.eventManager?.deleteConfirmText || 'Are you sure you want to delete report "{title}"? This action is permanent.').replace("{title}", deletingReport.title)}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-3">
                <button onClick={() => setDeletingReport(null)} className="px-4 py-2 border border-slate-200 dark:border-white/10 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                  {t.eventManager?.cancelBtn || "Cancel"}
                </button>
                <button
                  onClick={() => handleDeleteReport(deletingReport.id)}
                  disabled={actionLoadingId === deletingReport.id}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50 active:scale-95 shadow-md shadow-rose-500/10 flex items-center gap-1.5"
                >
                  {actionLoadingId === deletingReport.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  {t.eventManager?.deleteBtn || "Delete Permanently"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Edit Report Modal */}
      <AnimatePresence>
        {editingReport && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => setEditingReport(null)}
          >
            <motion.div
              initial={{ scale: 0.98, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.98, opacity: 0, y: 10 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl p-5 sm:p-6 shadow-2xl max-w-2xl w-full mx-auto my-4 sm:my-8 relative overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-violet-500 via-indigo-500 to-purple-600" />
              <button onClick={() => setEditingReport(null)} className="absolute top-4 right-4 p-2 bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 rounded-full text-slate-500 dark:text-slate-400 transition-colors">
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3 border-b border-slate-100 dark:border-white/5 pb-4 mb-5">
                <div className="p-2 rounded-xl bg-violet-50 dark:bg-violet-500/10 text-violet-600 dark:text-violet-400">
                  <Pencil className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">{t.eventManager?.editModalTitle || "Edit Field Report"}</h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase mt-0.5 tracking-wider">{t.eventManager?.editModalSub || "Update branch logs & media reports"}</p>
                </div>
              </div>

              {saveError && (
                <div className="bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800/30 p-3 rounded-xl flex items-start gap-2 text-rose-600 dark:text-rose-400 mb-4 text-xs font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>{saveError}</div>
                </div>
              )}

              <form onSubmit={handleUpdateReport} className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Branch select */}
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="text-[10px] font-black text-slate-400 dark:text-white/40 uppercase tracking-widest block">{t.eventManager?.branchLocationLabel || "Branch Location"}</label>
                    <div className="relative">
                      <Compass className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      <select required value={editBranchId} onChange={e => setEditBranchId(e.target.value)}
                        className="w-full h-10 pl-9 pr-8 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 appearance-none">
                        {branches.map(b => <option key={b.id} value={b.id} className="bg-white dark:bg-slate-900">{b.name} Branch</option>)}
                        <option value="other" className="bg-white dark:bg-slate-900 font-bold">➕ Other / Add New Location...</option>
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400" />
                    </div>
                    {editBranchId === "other" && (
                      <div className="mt-2 p-3 bg-violet-50/50 dark:bg-violet-950/20 border border-violet-200/80 dark:border-violet-800/40 rounded-xl space-y-1.5">
                        <label className="text-[10px] font-black text-violet-600 dark:text-violet-400 uppercase tracking-widest block">Enter New Branch Location *</label>
                        <input type="text" required value={editCustomBranchName} onChange={e => setEditCustomBranchName(e.target.value)}
                          placeholder="e.g. Miyapur Branch, Hyderabad"
                          className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-violet-300 dark:border-violet-700 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-violet-500/30" />
                      </div>
                    )}
                  </div>

                  {/* Date picker */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 dark:text-white/40 uppercase tracking-widest block">{t.eventManager?.reportDateLabel || "Report Date"}</label>
                    <div className="relative">
                      <Calendar className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input type="date" required value={editReportDate} onChange={e => setEditReportDate(e.target.value)}
                        className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500" />
                    </div>
                  </div>
                </div>

                {/* Event Title */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-400 dark:text-white/40 uppercase tracking-widest block">{t.eventManager?.activityNameLabel || "Event / Activity Name"}</label>
                  <div className="relative">
                    <FileText className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input type="text" required placeholder="e.g. Sunday Service, Youth Fellowship" value={editTitle} onChange={e => setEditTitle(e.target.value)}
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500" />
                  </div>
                </div>

                {/* Description */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-400 dark:text-white/40 uppercase tracking-widest block">{t.eventManager?.notesLabel || "Daily Activity Notes & outcomes"}</label>
                  <textarea required rows={3} placeholder="Provide a report of the ministry outcome..." value={editDescription} onChange={e => setEditDescription(e.target.value)}
                    className="w-full p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 resize-none" />
                </div>

                {/* Volunteer Names */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-400 dark:text-white/40 uppercase tracking-widest block">{t.eventManager?.volunteersLabel || "Volunteers Attended (Comma-separated)"}</label>
                  <div className="relative">
                    <Users className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input type="text" placeholder="e.g. John Doe, Sarah Smith" value={editVolunteerNames} onChange={e => setEditVolunteerNames(e.target.value)}
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500" />
                  </div>
                </div>

                {/* Existing Media Section */}
                {existingMedia.length > 0 && (
                  <div className="space-y-2 border-t border-slate-100 dark:border-white/5 pt-4">
                    <label className="text-[10px] font-black text-slate-400 dark:text-white/40 uppercase tracking-widest block">{t.eventManager?.existingMediaLabel || "Existing Media Attachments"}</label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {existingMedia.map(item => {
                        const isRemoved = removedMediaIds.includes(item.id);
                        return (
                          <div key={item.id} className={`relative aspect-[16/9] rounded-xl overflow-hidden border border-slate-200 dark:border-white/10 group shadow-sm bg-slate-950 transition-opacity ${isRemoved ? "opacity-30 border-rose-500/40" : ""}`}>
                            <img src={item.url} alt="Uploaded snap" className="w-full h-full object-contain p-1" />
                            <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity gap-2">
                              {isRemoved ? (
                                <button type="button" onClick={() => setRemovedMediaIds(prev => prev.filter(id => id !== item.id))} className="px-2.5 py-1 bg-violet-600 hover:bg-violet-500 rounded-lg text-white text-[9px] font-black uppercase">Undo</button>
                              ) : (
                                <button type="button" onClick={() => setRemovedMediaIds(prev => [...prev, item.id])} className="p-1.5 bg-rose-600 hover:bg-rose-500 rounded-lg text-white transition-colors">
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            {isRemoved && <span className="absolute bottom-1.5 left-1.5 text-[8px] font-black uppercase bg-rose-600 text-white px-1.5 py-0.5 rounded">Removed</span>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Upload New Media */}
                <div className="space-y-3 border-t border-slate-100 dark:border-white/5 pt-4">
                  <label className="text-[10px] font-black text-slate-400 dark:text-white/40 uppercase tracking-widest block">{t.eventManager?.uploadMediaLabel || "Upload New Media"}</label>
                  <div
                    onDragOver={e => { e.preventDefault(); setIsEditDragging(true); }}
                    onDragLeave={e => { e.preventDefault(); setIsEditDragging(false); }}
                    onDrop={e => { e.preventDefault(); setIsEditDragging(false); Array.from(e.dataTransfer.files).forEach(processEditFile); }}
                    onClick={() => {
                      const input = document.createElement("input");
                      input.type = "file"; input.accept = "image/*,video/mp4,video/webm"; input.multiple = true;
                      input.onchange = (e: any) => Array.from(e.target.files as FileList).forEach(processEditFile);
                      input.click();
                    }}
                    className={`relative border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-all group flex flex-col items-center justify-center min-h-[100px] ${
                      isEditDragging ? "border-violet-500 bg-violet-50 dark:bg-violet-500/10" : "border-slate-200 hover:border-violet-400/60 dark:border-white/10 dark:hover:border-violet-500/30"
                    }`}
                  >
                    <div className="flex flex-col items-center gap-1.5 pointer-events-none">
                      <UploadCloud className="w-6 h-6 text-slate-400 group-hover:text-violet-500 transition-colors" />
                      <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Drop files or <span className="text-violet-600 dark:text-violet-400 group-hover:underline">browse</span>
                      </p>
                    </div>
                    <button type="button" onClick={e => { e.stopPropagation(); setShowEditCamera(true); }}
                      className="absolute bottom-2.5 right-2.5 flex items-center gap-1 px-2 py-1 bg-violet-600 hover:bg-violet-500 text-white rounded-lg text-[9px] font-bold uppercase tracking-wider transition-colors shadow-sm active:scale-95">
                      <Camera className="w-3 h-3" /> Snapshot
                    </button>
                  </div>

                  {newAttachedMedia.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {newAttachedMedia.map(item => (
                        <div key={item.id} className="relative aspect-video rounded-xl overflow-hidden border border-slate-200/60 dark:border-white/10 group shadow-sm bg-slate-900">
                          {item.isUploading ? (
                            <div className="absolute inset-0 flex flex-col items-center justify-center p-2 text-center bg-slate-900 text-white space-y-1">
                              <Loader2 className="w-4 h-4 text-violet-400 animate-spin" />
                              <p className="text-[8px] font-bold truncate w-full px-1">{item.name}</p>
                              <div className="w-full bg-white/10 h-1 rounded-full mt-1">
                                <div className="h-full bg-gradient-to-r from-violet-500 to-indigo-500 rounded-full" style={{ width: `${item.progress}%` }} />
                              </div>
                            </div>
                          ) : (
                            <>
                              {item.type === "IMAGE" ? (
                                <img src={item.base64} alt={item.name} className="w-full h-full object-cover" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center bg-slate-900">
                                  <video src={item.base64} className="w-full h-full object-cover" />
                                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                                    <div className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center border border-white/20">
                                      <Play className="w-3 h-3 text-white fill-white ml-0.5" />
                                    </div>
                                  </div>
                                </div>
                              )}
                              <div className="absolute inset-0 bg-slate-950/70 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-between p-1.5 text-white">
                                <div className="flex justify-between items-start">
                                  <span className="text-[8px] font-bold bg-white/20 px-1 py-0.5 rounded">{formatBytes(item.size)}</span>
                                  <button type="button" onClick={() => setNewAttachedMedia(prev => prev.filter(m => m.id !== item.id))} className="p-1 bg-rose-600 hover:bg-rose-500 rounded text-white transition-colors active:scale-95">
                                    <Trash2 className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Submit Actions */}
                <div className="flex items-center justify-end gap-3 border-t border-slate-100 dark:border-white/5 pt-4">
                  <button type="button" onClick={() => setEditingReport(null)} className="px-4 py-2 border border-slate-200 dark:border-white/10 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                    {t.eventManager?.cancelBtn || "Cancel"}
                  </button>
                  <button type="submit" disabled={isSaving || newAttachedMedia.some(i => i.isUploading)}
                    className="px-5 py-2 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold shadow-md transition-all disabled:opacity-50 active:scale-95 flex items-center gap-1.5">
                    {isSaving ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />{t.eventManager?.savingChangesText || "Saving..."}</> : <><CheckCircle className="w-3.5 h-3.5" />{t.eventManager?.saveChangesBtn || "Save Updates"}</>}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Create Service Modal */}
      <AnimatePresence>
        {showCreateService && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="flex flex-col max-h-[90dvh] w-full max-w-3xl overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 shadow-2xl relative"
              onClick={e => e.stopPropagation()}
            >
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-violet-500 via-indigo-500 to-purple-600 z-10" />
              <button onClick={() => setShowCreateService(false)} className="absolute top-3.5 right-4 z-10 p-2 bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 rounded-full text-slate-500 dark:text-slate-400 transition-colors">
                <X className="w-4 h-4" />
              </button>
              <div className="shrink-0 flex items-center gap-3 border-b border-slate-100 dark:border-white/5 px-4 py-3 sm:px-6 pr-12 min-w-0">
                <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 shrink-0"><Calendar className="w-5 h-5" /></div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white truncate">Create Worship Service / Event</h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase mt-0.5 tracking-wider truncate">Schedule a new branch service or ministry activity</p>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 space-y-5">
                <EventForm
                  branches={branches}
                  onSubmit={async data => {
                    try {
                      const token = await getIdToken();
                      const res = await fetch("/api/events", {
                        method: "POST",
                        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
                        body: JSON.stringify(data),
                      });
                      if (!res.ok) { const err = await res.json(); throw new Error(err.error || "Failed to create service."); }
                      setShowCreateService(false);
                      setSuccessEvent({ title: data.title, category: data.category, date: data.date, time: data.time, location: data.location });
                    } catch (err: any) { alert(err.message || "Failed to create service."); }
                  }}
                  onCancel={() => setShowCreateService(false)}
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Service Modal */}
      <AnimatePresence>
        {showEditService && editingService && (
          <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl p-6 shadow-2xl max-w-lg w-full relative space-y-4 overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-violet-500 via-indigo-500 to-purple-600" />
              <button onClick={() => { setShowEditService(false); setEditingService(null); }} className="absolute top-4 right-4 p-2 bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 rounded-full text-slate-500 dark:text-slate-400 transition-colors">
                <X className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-3 border-b border-slate-100 dark:border-white/5 pb-4 mb-4">
                <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"><Calendar className="w-5 h-5" /></div>
                <div>
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">Edit Worship Service / Event</h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase mt-0.5 tracking-wider">Update branch service or ministry activity details</p>
                </div>
              </div>
              <div className="max-h-[70vh] overflow-y-auto pr-1">
                <EventForm
                  key={editingService.id}
                  branches={branches}
                  initialData={{
                    title: editingService.title,
                    description: editingService.description,
                    date: editingService.date ? new Date(editingService.date).toISOString().split('T')[0] : '',
                    time: editingService.time || '09:00',
                    location: editingService.location,
                    category: editingService.category,
                    branchId: editingService.branchId || undefined,
                    status: editingService.status || 'PUBLISHED',
                    image: editingService.image || '',
                  }}
                  isEditMode={true}
                  onSubmit={async data => {
                    try {
                      const token = await getIdToken();
                      const res = await fetch(`/api/events/${editingService.id}`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
                        body: JSON.stringify(data),
                      });
                      if (!res.ok) { const err = await res.json(); throw new Error(err.error || "Failed to update service."); }
                      setShowEditService(false);
                      setEditingService(null);
                      fetchAllServices();
                      showToast("✅ Service Updated", "Successfully updated service/event details.");
                    } catch (err: any) { alert(err.message || "Failed to update service."); }
                  }}
                  onCancel={() => { setShowEditService(false); setEditingService(null); }}
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Camera Overlay */}
      {showEditCamera && <CameraCapture onCapture={handleEditPhotoCapture} onClose={() => setShowEditCamera(false)} />}

      {/* Create Sermon Modal */}
      <AnimatePresence>
        {showCreateSermon && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 overflow-y-auto" onClick={() => setShowCreateSermon(false)}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="flex flex-col max-h-[90dvh] w-full max-w-2xl overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 shadow-2xl relative"
              onClick={e => e.stopPropagation()}
            >
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-pink-500 via-rose-500 to-orange-500 z-10" />
              <button type="button" onClick={() => setShowCreateSermon(false)} className="absolute top-3.5 right-4 z-10 p-2 bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 rounded-full text-slate-500 dark:text-slate-400 transition-colors">
                <X className="w-4 h-4" />
              </button>
              <div className="shrink-0 flex items-center gap-3 border-b border-slate-100 dark:border-white/5 px-4 py-3 sm:px-6 pr-12 min-w-0">
                <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 shrink-0"><Play className="w-5 h-5" /></div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white truncate">Create Sermon</h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase mt-0.5 tracking-wider truncate">Upload a new sermon or message recording</p>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 space-y-4">
                <SermonInlineForm
                  onClose={() => setShowCreateSermon(false)}
                  onSuccess={(title: string) => {
                    setShowCreateSermon(false);
                    showToast("✅ Sermon Created", `Successfully created sermon "${title}".`);
                  }}
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Manage Sermons Modal */}
      <AnimatePresence>
        {showManageSermons && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 overflow-y-auto" onClick={() => { setShowManageSermons(false); setViewingSermon(null); }}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl shadow-2xl max-w-2xl w-full relative overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-violet-600 via-purple-600 to-fuchsia-600" />
              <button
                type="button"
                onClick={() => { setShowManageSermons(false); setViewingSermon(null); }}
                className="absolute top-4 right-4 p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-full text-slate-500 dark:text-slate-400 transition-colors focus-visible:ring-2 focus-visible:ring-fuchsia-500"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Header */}
              <div className="px-4 sm:px-6 pt-6 pb-4 border-b border-slate-100 dark:border-slate-800/80 space-y-4">
                <div className="flex items-center gap-3 pr-12 min-w-0">
                  <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-fuchsia-600 to-purple-600 text-white shadow-md shadow-fuchsia-500/20 shrink-0">
                    <Mic2 className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-black tracking-tight text-slate-900 dark:text-white truncate">MANAGE SERMON LIBRARY</h3>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-extrabold uppercase mt-0.5 tracking-wider truncate">CREATE · READ · UPDATE · DELETE SERMONS</p>
                  </div>
                </div>

                {/* Primary Action Bar */}
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => { setShowManageSermons(false); setShowCreateSermon(true); }}
                    className="flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-fuchsia-600 via-purple-600 to-indigo-600 hover:from-fuchsia-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold transition-all active:scale-95 shadow-md shadow-fuchsia-500/20"
                  >
                    <PlusCircle className="w-4 h-4" /> Upload Sermon
                  </button>
                  <button
                    type="button"
                    onClick={fetchAllSermons}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all border border-slate-200/80 dark:border-slate-700 active:scale-95"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingSermons ? 'animate-spin' : ''}`} /> Refresh
                  </button>
                  <span className="ml-auto text-[11px] font-black text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                    {sermonsList.length} sermon{sermonsList.length !== 1 ? 's' : ''}
                  </span>
                </div>

                {/* Search & Filter Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={sermonSearchQuery}
                      onChange={(e) => setSermonSearchQuery(e.target.value)}
                      placeholder="Search title, pastor..."
                      className="w-full pl-10 pr-9 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-fuchsia-500 placeholder:text-slate-400"
                    />
                    {sermonSearchQuery && (
                      <button type="button" onClick={() => setSermonSearchQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="w-full sm:w-auto max-w-full flex items-center overflow-x-auto no-scrollbar flex-nowrap gap-2 pr-4 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200/80 dark:border-slate-800 text-[10px] font-bold shrink-0">
                    <button
                      type="button"
                      onClick={() => setSermonStatusFilter("ALL")}
                      className={`px-2.5 py-1 rounded-lg transition-all whitespace-nowrap shrink-0 ${sermonStatusFilter === "ALL" ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm font-black" : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"}`}
                    >
                      All ({sermonsList.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSermonStatusFilter("PUBLISHED")}
                      className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1 whitespace-nowrap shrink-0 ${sermonStatusFilter === "PUBLISHED" ? "bg-emerald-500 text-white font-black shadow-sm" : "text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-current" /> Published ({sermonsList.filter(s => s.status === "PUBLISHED" || s.visibility === "PUBLIC").length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSermonStatusFilter("DRAFT")}
                      className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1 whitespace-nowrap shrink-0 ${sermonStatusFilter === "DRAFT" ? "bg-amber-500 text-white font-black shadow-sm" : "text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-current" /> Draft ({sermonsList.filter(s => s.status !== "PUBLISHED" && s.visibility !== "PUBLIC").length})
                    </button>
                  </div>
                </div>
              </div>

              {/* Sermon Detail Drawer (Read) */}
              <AnimatePresence>
                {viewingSermon && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden border-b border-fuchsia-200/60 dark:border-fuchsia-500/20 bg-fuchsia-50/60 dark:bg-fuchsia-950/20"
                  >
                    <div className="px-4 sm:px-6 py-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-black text-fuchsia-700 dark:text-fuchsia-300 uppercase tracking-wider flex items-center gap-1.5">
                          <Eye className="w-3.5 h-3.5" /> Sermon Details
                        </h4>
                        <button type="button" onClick={() => setViewingSermon(null)} className="p-1 rounded-lg hover:bg-fuchsia-200/50 dark:hover:bg-white/10 text-fuchsia-500 transition-colors">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="bg-white dark:bg-slate-900/80 border border-fuchsia-200/50 dark:border-fuchsia-500/20 rounded-2xl p-4 space-y-2.5 shadow-sm">
                        <h5 className="text-sm font-extrabold text-slate-900 dark:text-white">{viewingSermon.title}</h5>
                        <div className="flex flex-wrap gap-2 text-[10px]">
                          <span className="bg-fuchsia-50 dark:bg-fuchsia-500/10 border border-fuchsia-200 dark:border-fuchsia-500/20 px-2.5 py-1 rounded-lg font-bold text-fuchsia-700 dark:text-fuchsia-300">By {viewingSermon.pastor || viewingSermon.speaker || 'Pastor'}</span>
                          <span className="bg-purple-50 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/20 px-2.5 py-1 rounded-lg font-bold text-purple-700 dark:text-purple-300">{viewingSermon.category || 'General'}</span>
                          <span className="bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1 rounded-lg font-bold text-slate-600 dark:text-slate-300">{new Date(viewingSermon.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                        </div>
                        {viewingSermon.description && <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{viewingSermon.description}</p>}
                        {(viewingSermon.bibleVerse || viewingSermon.scripture) && (
                          <p className="text-xs font-bold text-purple-600 dark:text-purple-400 flex items-center gap-1">
                            📖 {viewingSermon.bibleVerse || viewingSermon.scripture}
                          </p>
                        )}
                        <div className="flex gap-2 pt-1">
                          <button type="button" onClick={() => { setEditingSermon(viewingSermon); setShowEditSermon(true); setViewingSermon(null); }}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-fuchsia-50 hover:bg-fuchsia-100 dark:bg-fuchsia-950/40 dark:hover:bg-fuchsia-900/60 text-fuchsia-600 dark:text-fuchsia-400 rounded-xl text-xs font-extrabold transition-colors border border-fuchsia-200 dark:border-fuchsia-500/20">
                            <Pencil className="w-3.5 h-3.5" /> Edit Sermon
                          </button>
                          <button type="button" onClick={() => { setDeletingSermon(viewingSermon); setViewingSermon(null); }}
                            className="flex items-center justify-center gap-1.5 px-4 py-2 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 rounded-xl text-xs font-extrabold transition-colors border border-rose-200 dark:border-rose-500/20">
                            <Trash2 className="w-3.5 h-3.5" /> Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Sermon List */}
              <div className="px-6 py-5 space-y-2.5 max-h-[380px] overflow-y-auto">
                {loadingSermons ? (
                  <div className="py-12 text-center text-slate-500">
                    <Loader2 className="w-8 h-8 animate-spin mx-auto mb-2 text-fuchsia-600 dark:text-fuchsia-400" />
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Loading sermon library...</p>
                  </div>
                ) : sermonsList.length === 0 ? (
                  /* High-End Empty State */
                  <div className="py-12 px-6 text-center space-y-4 border-2 border-dashed border-slate-200/80 dark:border-slate-800 rounded-3xl bg-slate-50/50 dark:bg-slate-950/40 backdrop-blur-sm">
                    <div className="w-14 h-14 bg-gradient-to-tr from-fuchsia-500/10 to-purple-500/10 dark:from-fuchsia-500/20 dark:to-purple-500/20 border border-fuchsia-500/20 text-fuchsia-600 dark:text-fuchsia-400 rounded-2xl flex items-center justify-center mx-auto shadow-inner">
                      <Mic2 className="w-7 h-7" />
                    </div>
                    <div className="max-w-xs mx-auto space-y-1">
                      <h4 className="text-sm font-black text-slate-900 dark:text-white">No Sermons Found</h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
                        Upload inspiring messages, Sunday morning sermons, and bible study audio/video recordings.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setShowManageSermons(false); setShowCreateSermon(true); }}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-fuchsia-600 via-purple-600 to-indigo-600 hover:from-fuchsia-500 hover:to-indigo-500 text-white rounded-xl text-xs font-extrabold transition-all shadow-md shadow-fuchsia-500/20 active:scale-95"
                    >
                      <PlusCircle className="w-4 h-4" /> Upload First Sermon
                    </button>
                  </div>
                ) : (() => {
                  const filteredSermons = sermonsList.filter(sermon => {
                    const matchesStatus =
                      sermonStatusFilter === "ALL"
                        ? true
                        : sermonStatusFilter === "PUBLISHED"
                        ? sermon.status === "PUBLISHED" || sermon.visibility === "PUBLIC"
                        : sermon.status !== "PUBLISHED" && sermon.visibility !== "PUBLIC";
                    const matchesSearch =
                      !sermonSearchQuery ||
                      sermon.title?.toLowerCase().includes(sermonSearchQuery.toLowerCase()) ||
                      sermon.pastor?.toLowerCase().includes(sermonSearchQuery.toLowerCase()) ||
                      sermon.speaker?.toLowerCase().includes(sermonSearchQuery.toLowerCase()) ||
                      sermon.category?.toLowerCase().includes(sermonSearchQuery.toLowerCase()) ||
                      sermon.bibleVerse?.toLowerCase().includes(sermonSearchQuery.toLowerCase());
                    return matchesStatus && matchesSearch;
                  });

                  if (filteredSermons.length === 0) {
                    return (
                      <div className="py-10 text-center text-slate-500 space-y-2 border border-slate-100 dark:border-slate-800 rounded-2xl bg-slate-50/50 dark:bg-slate-950/40">
                        <Search className="w-6 h-6 mx-auto text-slate-400" />
                        <p className="text-xs font-bold text-slate-700 dark:text-slate-300">No matching sermons found</p>
                        <p className="text-[11px] text-slate-400">Try adjusting your search query or filter chip.</p>
                      </div>
                    );
                  }

                  return filteredSermons.map(sermon => (
                    <div
                      key={sermon.id}
                      className={`group flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 border rounded-2xl transition-all cursor-default ${
                        viewingSermon?.id === sermon.id
                          ? 'bg-fuchsia-50 dark:bg-fuchsia-950/30 border-fuchsia-300 dark:border-fuchsia-500/40 shadow-sm'
                          : 'bg-white dark:bg-slate-950/40 border-slate-200/80 dark:border-slate-800/80 hover:border-fuchsia-300 dark:hover:border-fuchsia-500/30 hover:shadow-md'
                      }`}
                    >
                      {/* Top Section: Thumbnail + Title + Status + Meta */}
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="h-12 w-12 rounded-xl overflow-hidden bg-gradient-to-br from-fuchsia-500 to-purple-600 shrink-0 flex items-center justify-center shadow-xs">
                          {sermon.thumbnail ? (
                            <img src={sermon.thumbnail} alt={sermon.title} className="w-full h-full object-cover" />
                          ) : (
                            <Mic2 className="w-5 h-5 text-white" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-sm font-semibold leading-snug text-slate-900 dark:text-white line-clamp-2">{sermon.title}</h4>
                            <span className={`px-2 py-0.5 text-[9px] font-black rounded-md uppercase border shrink-0 ${
                              sermon.status === 'PUBLISHED' || sermon.visibility === 'PUBLIC'
                                ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/20'
                                : 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/20'
                            }`}>
                              {sermon.status || sermon.visibility || 'PUBLISHED'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-semibold">
                            <span className="text-fuchsia-600 dark:text-fuchsia-400 font-bold">By {sermon.pastor || sermon.speaker || 'Pastor'}</span>
                            <span>•</span>
                            <span>{sermon.category || 'General'}</span>
                            <span>•</span>
                            <span>{sermon.date ? new Date(sermon.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'TBA'}</span>
                            {(sermon.bibleVerse || sermon.scripture) && (
                              <>
                                <span>•</span>
                                <span className="text-purple-600 dark:text-purple-400 font-bold">{sermon.bibleVerse || sermon.scripture}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            const isPub = sermon.status === 'PUBLISHED' || sermon.visibility === 'PUBLIC';
                            const nextStatus = isPub ? 'DRAFT' : 'PUBLISHED';
                            const nextVisibility = isPub ? 'PRIVATE' : 'PUBLIC';
                            setSermonsList(prev => prev.map(item => item.id === sermon.id ? { ...item, status: nextStatus, visibility: nextVisibility } : item));
                            try {
                              const res = await fetch(`/api/pastor/sermons?id=${sermon.id}`, {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ status: nextStatus, visibility: nextVisibility }),
                              });
                              if (!res.ok) throw new Error('Failed to update sermon status');
                            } catch {
                              setSermonsList(prev => prev.map(item => item.id === sermon.id ? { ...item, status: sermon.status, visibility: sermon.visibility } : item));
                            }
                          }}
                          className={`px-2.5 py-1.5 rounded-xl text-[10px] font-extrabold transition-colors ${
                            (sermon.status === 'PUBLISHED' || sermon.visibility === 'PUBLIC')
                              ? 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                              : 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {(sermon.status === 'PUBLISHED' || sermon.visibility === 'PUBLIC') ? 'Unpublish' : 'Publish'}
                        </button>
                        {/* Read */}
                        <button
                          type="button"
                          title="View Details"
                          onClick={() => setViewingSermon(viewingSermon?.id === sermon.id ? null : sermon)}
                          className={`h-9 w-9 flex items-center justify-center rounded-xl transition-colors ${
                            viewingSermon?.id === sermon.id
                              ? 'bg-fuchsia-600 text-white shadow-sm'
                              : 'bg-fuchsia-50 hover:bg-fuchsia-100 dark:bg-fuchsia-950/40 dark:hover:bg-fuchsia-900/60 text-fuchsia-600 dark:text-fuchsia-400'
                          }`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {/* Update */}
                        <button
                          type="button"
                          title="Edit Sermon"
                          onClick={() => { setEditingSermon(sermon); setShowEditSermon(true); setViewingSermon(null); }}
                          className="h-9 w-9 flex items-center justify-center bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/60 text-purple-600 dark:text-purple-400 rounded-xl transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {/* Delete */}
                        <button
                          type="button"
                          title="Delete Sermon"
                          onClick={() => { setDeletingSermon(sermon); setViewingSermon(null); }}
                          className="h-9 w-9 flex items-center justify-center bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 rounded-xl transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ));
                })()}
              </div>

              {/* Footer */}
              <div className="px-4 sm:px-6 py-4 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3 flex-wrap">
                {["ADMIN", "SUPER_ADMIN"].includes(user?.role || "") && sermonsList.length > 0 ? (
                  showClearSermonsConfirm ? (
                    <div className="flex items-center gap-2 animate-in fade-in duration-200">
                      <span className="text-xs font-bold text-rose-600 dark:text-rose-400">Clear all static sermons?</span>
                      <button
                        type="button"
                        disabled={clearingSeeded}
                        onClick={() => clearSeededSermons()}
                        className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-sm flex items-center gap-1 active:scale-95 transition-all"
                      >
                        {clearingSeeded ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Confirm Clear"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowClearSermonsConfirm(false)}
                        className="px-3 py-1.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-xl"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowClearSermonsConfirm(true)}
                      disabled={clearingSeeded || loadingSermons}
                      className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded-xl border border-rose-200/80 dark:border-rose-900/40 disabled:opacity-50 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Clear All Static Sermons
                    </button>
                  )
                ) : <div />}
                <button
                  type="button"
                  onClick={() => { setShowManageSermons(false); setViewingSermon(null); }}
                  className="px-4 py-2 text-xs font-extrabold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl border border-slate-200 dark:border-slate-700 transition-colors"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Manage Services / Landing Page Events Modal */}
      <AnimatePresence>
        {showManageServices && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 overflow-y-auto" onClick={() => setShowManageServices(false)}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl shadow-2xl max-w-2xl w-full relative overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600" />
              <button
                type="button"
                onClick={() => setShowManageServices(false)}
                className="absolute top-4 right-4 p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-full text-slate-500 dark:text-slate-400 transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Header */}
              <div className="px-4 sm:px-6 pt-6 pb-4 border-b border-slate-100 dark:border-slate-800/80 space-y-4">
                <div className="flex items-center gap-3 pr-12 min-w-0">
                  <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-indigo-600 to-purple-600 text-white shadow-md shadow-indigo-500/20 shrink-0">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-black tracking-tight text-slate-900 dark:text-white truncate">MANAGE LANDING PAGE EVENTS & SERVICES</h3>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-extrabold uppercase mt-0.5 tracking-wider truncate">CREATE · READ · UPDATE · DELETE PUBLISHED EVENTS</p>
                  </div>
                </div>

                {/* Primary Action Bar */}
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => { setShowManageServices(false); setShowCreateService(true); }}
                    className="flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-indigo-600 via-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-xl text-xs font-bold transition-all active:scale-95 shadow-md shadow-indigo-500/20"
                  >
                    <PlusCircle className="w-4 h-4" /> Create New Event
                  </button>
                  <button
                    type="button"
                    onClick={fetchAllServices}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all border border-slate-200/80 dark:border-slate-700 active:scale-95"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingServices ? 'animate-spin' : ''}`} /> Refresh
                  </button>
                  <span className="ml-auto text-[11px] font-black text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                    {servicesList.length} event{servicesList.length !== 1 ? 's' : ''}
                  </span>
                </div>

                {/* Search & Filter Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={serviceSearchQuery}
                      onChange={(e) => setServiceSearchQuery(e.target.value)}
                      placeholder="Search title, venue..."
                      className="w-full pl-10 pr-9 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-400"
                    />
                    {serviceSearchQuery && (
                      <button type="button" onClick={() => setServiceSearchQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="w-full sm:w-auto max-w-full flex items-center overflow-x-auto no-scrollbar flex-nowrap gap-2 pr-4 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200/80 dark:border-slate-800 text-[10px] font-bold shrink-0">
                    <button
                      type="button"
                      onClick={() => setServiceStatusFilter("ALL")}
                      className={`px-2.5 py-1 rounded-lg transition-all whitespace-nowrap shrink-0 ${serviceStatusFilter === "ALL" ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm font-black" : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"}`}
                    >
                      All ({servicesList.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setServiceStatusFilter("PUBLISHED")}
                      className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1 whitespace-nowrap shrink-0 ${serviceStatusFilter === "PUBLISHED" ? "bg-emerald-500 text-white font-black shadow-sm" : "text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-current" /> Published ({servicesList.filter(s => s.status === "PUBLISHED" || s.isPublished).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setServiceStatusFilter("DRAFT")}
                      className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1 whitespace-nowrap shrink-0 ${serviceStatusFilter === "DRAFT" ? "bg-amber-500 text-white font-black shadow-sm" : "text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-current" /> Draft ({servicesList.filter(s => s.status !== "PUBLISHED" && !s.isPublished).length})
                    </button>
                  </div>
                </div>
              </div>

              {/* Event List */}
              <div className="px-6 py-5 space-y-2.5 max-h-[380px] overflow-y-auto">
                {loadingServices ? (
                  <div className="py-12 text-center text-slate-500">
                    <Loader2 className="w-8 h-8 animate-spin mx-auto mb-2 text-indigo-600 dark:text-indigo-400" />
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Loading published events...</p>
                  </div>
                ) : servicesList.length === 0 ? (
                  /* High-End Empty State */
                  <div className="py-12 px-6 text-center space-y-4 border-2 border-dashed border-slate-200/80 dark:border-slate-800 rounded-3xl bg-slate-50/50 dark:bg-slate-950/40 backdrop-blur-sm">
                    <div className="w-14 h-14 bg-gradient-to-tr from-indigo-500/10 to-purple-500/10 dark:from-indigo-500/20 dark:to-purple-500/20 border border-indigo-500/20 text-indigo-600 dark:text-indigo-400 rounded-2xl flex items-center justify-center mx-auto shadow-inner">
                      <Calendar className="w-7 h-7" />
                    </div>
                    <div className="max-w-xs mx-auto space-y-1">
                      <h4 className="text-sm font-black text-slate-900 dark:text-white">No Published Events Found</h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
                        Create dynamic worship services, youth revival nights, and special church conferences for the landing page.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setShowManageServices(false); setShowCreateService(true); }}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 via-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-xl text-xs font-extrabold transition-all shadow-md shadow-indigo-500/20 active:scale-95"
                    >
                      <PlusCircle className="w-4 h-4" /> Create First Event
                    </button>
                  </div>
                ) : (() => {
                  const filteredServices = servicesList.filter(srv => {
                    const matchesStatus =
                      serviceStatusFilter === "ALL"
                        ? true
                        : serviceStatusFilter === "PUBLISHED"
                        ? srv.status === "PUBLISHED" || srv.isPublished
                        : srv.status !== "PUBLISHED" && !srv.isPublished;
                    const matchesSearch =
                      !serviceSearchQuery ||
                      srv.title?.toLowerCase().includes(serviceSearchQuery.toLowerCase()) ||
                      srv.location?.toLowerCase().includes(serviceSearchQuery.toLowerCase()) ||
                      srv.category?.toLowerCase().includes(serviceSearchQuery.toLowerCase());
                    return matchesStatus && matchesSearch;
                  });

                  if (filteredServices.length === 0) {
                    return (
                      <div className="py-10 text-center text-slate-500 space-y-2 border border-slate-100 dark:border-slate-800 rounded-2xl bg-slate-50/50 dark:bg-slate-950/40">
                        <Search className="w-6 h-6 mx-auto text-slate-400" />
                        <p className="text-xs font-bold text-slate-700 dark:text-slate-300">No matching events found</p>
                        <p className="text-[11px] text-slate-400">Try adjusting your search query or filter chip.</p>
                      </div>
                    );
                  }

                  return filteredServices.map(srv => (
                    <div
                      key={srv.id}
                      className="group flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 border rounded-2xl transition-all bg-white dark:bg-slate-950/40 border-slate-200/80 dark:border-slate-800/80 hover:border-indigo-300 dark:hover:border-indigo-500/30 hover:shadow-md cursor-default"
                    >
                      {/* Top Section: Thumbnail + Title + Status + Meta */}
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="h-12 w-12 rounded-lg overflow-hidden bg-gradient-to-br from-indigo-50 to-purple-50 dark:from-slate-800 dark:to-slate-900 border border-slate-200/60 dark:border-slate-700 shrink-0 flex items-center justify-center shadow-xs">
                          {srv.image && srv.image !== '/images/default-event.jpg' ? (
                            <img src={srv.image} alt={srv.title} className="w-full h-full object-cover" />
                          ) : (
                            <Calendar className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-sm font-semibold leading-snug text-slate-900 dark:text-white line-clamp-2">{srv.title}</h4>
                            <span className={`px-2 py-0.5 text-[9px] font-black rounded-md uppercase border shrink-0 ${
                              srv.status === 'PUBLISHED' || srv.isPublished
                                ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/20'
                                : 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/20'
                            }`}>
                              {srv.status || (srv.isPublished ? 'PUBLISHED' : 'DRAFT')}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-semibold">
                            <span className="text-indigo-600 dark:text-indigo-400 font-bold">{srv.category || 'Worship'}</span>
                            <span>•</span>
                            <span>{srv.date ? new Date(srv.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'TBA'}</span>
                            {srv.time && (
                              <>
                                <span>•</span>
                                <span>{srv.time}</span>
                              </>
                            )}
                            {srv.location && (
                              <>
                                <span>•</span>
                                <span className="text-slate-700 dark:text-slate-300">{srv.location}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      {confirmDeleteServiceId === srv.id ? (
                        <div className="flex items-center justify-end gap-1.5 animate-in fade-in duration-200 shrink-0">
                          <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                            {(srv.status === 'PUBLISHED' || srv.isPublished) ? 'Delete live event?' : 'Delete?'}
                          </span>
                          <button
                            type="button"
                            disabled={deletingServiceId === srv.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteService(srv.id);
                              setConfirmDeleteServiceId(null);
                            }}
                            className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-extrabold shadow-sm flex items-center gap-1 transition-all active:scale-95"
                          >
                            {deletingServiceId === srv.id ? <Loader2 className="w-3 h-3 animate-spin" /> : "Confirm"}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteServiceId(null);
                            }}
                            className="px-2 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-[10px] font-bold transition-all"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              const isPub = srv.status === 'PUBLISHED' || srv.isPublished;
                              const nextStatus = isPub ? 'DRAFT' : 'PUBLISHED';
                              setServicesList(prev => prev.map(item => item.id === srv.id ? { ...item, status: nextStatus, isPublished: !isPub } : item));
                              try {
                                const res = await fetch(`/api/events/${srv.id}`, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ status: nextStatus }),
                                });
                                if (!res.ok) throw new Error('Failed to update status');
                              } catch {
                                setServicesList(prev => prev.map(item => item.id === srv.id ? { ...item, status: srv.status, isPublished: srv.isPublished } : item));
                              }
                            }}
                            className={`px-2.5 py-1.5 rounded-xl text-[10px] font-extrabold transition-colors ${
                              (srv.status === 'PUBLISHED' || srv.isPublished)
                                ? 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                                : 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {(srv.status === 'PUBLISHED' || srv.isPublished) ? 'Unpublish' : 'Publish'}
                          </button>
                          <button
                            type="button"
                            title="Edit Event"
                            onClick={() => { setEditingService(srv); setShowEditService(true); }}
                            className="h-9 w-9 flex items-center justify-center bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/60 text-indigo-600 dark:text-indigo-400 rounded-xl transition-colors"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title="Delete Event"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteServiceId(srv.id);
                            }}
                            className="h-9 w-9 flex items-center justify-center bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 rounded-xl transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ));
                })()}
              </div>

              {/* Footer */}
              <div className="px-4 sm:px-6 py-4 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3 flex-wrap">
                {["ADMIN", "SUPER_ADMIN"].includes(user?.role || "") ? (
                  showClearServicesConfirm ? (
                    <div className="flex items-center gap-2 animate-in fade-in duration-200">
                      <span className="text-xs font-bold text-rose-600 dark:text-rose-400">Clear all sample events?</span>
                      <button
                        type="button"
                        disabled={clearingSeededServices}
                        onClick={() => clearSeededServices()}
                        className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-sm flex items-center gap-1 active:scale-95 transition-all"
                      >
                        {clearingSeededServices ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Confirm Clear"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowClearServicesConfirm(false)}
                        className="px-3 py-1.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-xl"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowClearServicesConfirm(true)}
                      disabled={clearingSeededServices || loadingServices}
                      className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded-xl border border-rose-200/80 dark:border-rose-900/40 disabled:opacity-50 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Clear Sample Events
                    </button>
                  )
                ) : <div />}
                <button
                  type="button"
                  onClick={() => setShowManageServices(false)}
                  className="px-4 py-2 text-xs font-extrabold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl border border-slate-200 dark:border-slate-700 transition-colors"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Manage Events Modal */}
      <AnimatePresence>
        {showManageEvents && (
          <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-md z-50 flex items-center justify-center p-4 overflow-y-auto" onClick={() => { setShowManageEvents(false); setViewingReport(null); }}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 12 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 12 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl shadow-2xl max-w-2xl w-full relative overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-violet-600 via-indigo-600 to-purple-600" />
              <button
                type="button"
                onClick={() => { setShowManageEvents(false); setViewingReport(null); }}
                className="absolute top-4 right-4 p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-full text-slate-500 dark:text-slate-400 transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Header */}
              <div className="px-4 sm:px-6 pt-6 pb-4 border-b border-slate-100 dark:border-slate-800/80 space-y-4">
                <div className="flex items-center gap-3 pr-12 min-w-0">
                  <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-violet-600 to-indigo-600 text-white shadow-md shadow-violet-500/20 shrink-0">
                    <ClipboardList className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-black tracking-tight text-slate-900 dark:text-white truncate">MANAGE EVENT REPORTS</h3>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-extrabold uppercase mt-0.5 tracking-wider truncate">CREATE · READ · UPDATE · DELETE</p>
                  </div>
                </div>

                {/* Primary Action Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="/event-manager/report"
                    className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2 bg-gradient-to-r from-violet-600 via-indigo-600 to-purple-600 hover:from-violet-500 hover:to-purple-500 text-white rounded-xl text-xs font-bold transition-all active:scale-95 shadow-md shadow-violet-500/20"
                  >
                    <PlusCircle className="w-4 h-4" /> Create New Report
                  </a>
                  <button
                    type="button"
                    onClick={fetchAllEventsReports}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all border border-slate-200/80 dark:border-slate-700 active:scale-95"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowManageEvents(false); setShowManageServices(true); }}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs font-bold transition-all border border-indigo-200 dark:border-indigo-800 active:scale-95"
                  >
                    <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" /> Manage Landing Page Events
                  </button>
                  <span className="ml-auto text-[11px] font-black text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0">
                    {eventsReportList.length} report{eventsReportList.length !== 1 ? 's' : ''}
                  </span>
                </div>

                {/* Search & Filter Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={reportSearchQuery}
                      onChange={(e) => setReportSearchQuery(e.target.value)}
                      placeholder="Search title or branch..."
                      className="w-full pl-10 pr-9 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-400"
                    />
                    {reportSearchQuery && (
                      <button type="button" onClick={() => setReportSearchQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="w-full sm:w-auto max-w-full flex items-center overflow-x-auto no-scrollbar flex-nowrap gap-2 pr-4 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200/80 dark:border-slate-800 text-[10px] font-bold shrink-0">
                    <button
                      type="button"
                      onClick={() => setReportStatusFilter("ALL")}
                      className={`px-2.5 py-1 rounded-lg transition-all whitespace-nowrap shrink-0 ${reportStatusFilter === "ALL" ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm font-black" : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"}`}
                    >
                      All ({eventsReportList.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportStatusFilter("APPROVED")}
                      className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1 whitespace-nowrap shrink-0 ${reportStatusFilter === "APPROVED" ? "bg-emerald-500 text-white font-black shadow-sm" : "text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-current" /> Approved ({eventsReportList.filter(r => r.status === "APPROVED").length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportStatusFilter("PENDING")}
                      className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1 whitespace-nowrap shrink-0 ${reportStatusFilter === "PENDING" ? "bg-amber-500 text-white font-black shadow-sm" : "text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-current" /> Pending ({eventsReportList.filter(r => r.status === "PENDING").length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportStatusFilter("REJECTED")}
                      className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1 whitespace-nowrap shrink-0 ${reportStatusFilter === "REJECTED" ? "bg-rose-500 text-white font-black shadow-sm" : "text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-current" /> Rejected ({eventsReportList.filter(r => r.status === "REJECTED").length})
                    </button>
                  </div>
                </div>
              </div>

              {/* Report Detail Drawer (Read) */}
              <AnimatePresence>
                {viewingReport && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden border-b border-violet-200/60 dark:border-violet-500/20 bg-violet-50/60 dark:bg-violet-950/20"
                  >
                    <div className="px-4 sm:px-6 py-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-black text-violet-700 dark:text-violet-300 uppercase tracking-wider flex items-center gap-1.5">
                          <Eye className="w-3.5 h-3.5" /> Viewing Report Details
                        </h4>
                        <button type="button" onClick={() => setViewingReport(null)} className="p-1 rounded-lg hover:bg-violet-200/50 dark:hover:bg-white/10 text-violet-500 transition-colors">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="bg-white dark:bg-slate-900/60 border border-violet-200/50 dark:border-violet-500/20 rounded-xl p-4 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h5 className="text-sm font-black text-slate-900 dark:text-white">{viewingReport.title}</h5>
                            <p className="text-[10px] text-slate-400 font-semibold mt-0.5">{viewingReport.branch?.name} • {new Date(viewingReport.reportDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
                          </div>
                          <span className={`px-2 py-0.5 text-[9px] font-black rounded-lg border ${
                            viewingReport.status === 'APPROVED' ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 text-emerald-700' :
                            viewingReport.status === 'REJECTED' ? 'bg-red-50 dark:bg-red-500/10 border-red-200 text-red-700' :
                            'bg-amber-50 dark:bg-amber-500/10 border-amber-200 text-amber-700'
                          }`}>{viewingReport.status}</span>
                        </div>
                        {viewingReport.description && <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{viewingReport.description}</p>}
                        <div className="bg-slate-50 dark:bg-white/5 rounded-lg p-2.5 text-center border border-slate-100 dark:border-white/5">
                          <p className="text-[9px] font-black text-slate-400 uppercase tracking-wide">Media Attachments</p>
                          <p className="text-base font-black text-indigo-600 dark:text-indigo-400 mt-0.5">{viewingReport.media?.length || 0}</p>
                        </div>
                        {viewingReport.volunteerNames?.length > 0 && (
                          <div>
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider mb-1">Volunteers</p>
                            <div className="flex flex-wrap gap-1">
                              {viewingReport.volunteerNames.map((v: string, i: number) => (
                                <span key={i} className="text-[9px] font-bold bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-500/20 px-2 py-0.5 rounded-lg">{v}</span>
                              ))}
                            </div>
                          </div>
                        )}
                        {(viewingReport.status !== "APPROVED" || ["SUPER_ADMIN", "ADMIN", "PASTOR"].includes(user?.role || "")) && (
                          <div className="flex flex-col sm:flex-row gap-2 pt-1">
                            <button type="button" onClick={() => { openEditModal(viewingReport); setViewingReport(null); }}
                              className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/20 dark:hover:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-xl text-[11px] font-black transition-colors border border-indigo-200 dark:border-indigo-500/20">
                              <Pencil className="w-3.5 h-3.5" /> Edit This Report
                            </button>
                            <button type="button" onClick={() => { setDeletingReport(viewingReport); setViewingReport(null); }}
                              className="flex items-center justify-center gap-1.5 px-4 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-950/20 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 rounded-xl text-[11px] font-black transition-colors border border-red-200 dark:border-red-500/20">
                              <Trash2 className="w-3.5 h-3.5" /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Report List */}
              <div className="px-6 py-5 space-y-2.5 max-h-[380px] overflow-y-auto">
                {loadingEventsReport ? (
                  <div className="py-12 text-center text-slate-500">
                    <Loader2 className="w-8 h-8 animate-spin mx-auto mb-2 text-violet-600 dark:text-violet-400" />
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Loading reports...</p>
                  </div>
                ) : eventsReportList.length === 0 ? (
                  /* High-End Empty State */
                  <div className="py-12 px-6 text-center space-y-4 border-2 border-dashed border-slate-200/80 dark:border-slate-800 rounded-3xl bg-slate-50/50 dark:bg-slate-950/40 backdrop-blur-sm">
                    <div className="w-14 h-14 bg-gradient-to-tr from-violet-500/10 to-indigo-500/10 dark:from-violet-500/20 dark:to-indigo-500/20 border border-violet-500/20 text-violet-600 dark:text-violet-400 rounded-2xl flex items-center justify-center mx-auto shadow-inner">
                      <FileText className="w-7 h-7" />
                    </div>
                    <div className="max-w-xs mx-auto space-y-1">
                      <h4 className="text-sm font-black text-slate-900 dark:text-white">No Event Reports Found</h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
                        Submit official ministry field reports, record attendance & offerings, and track volunteer contributions.
                      </p>
                    </div>
                    <a
                      href="/event-manager/report"
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-violet-600 via-indigo-600 to-purple-600 hover:from-violet-500 hover:to-purple-500 text-white rounded-xl text-xs font-extrabold transition-all shadow-md shadow-violet-500/20 active:scale-95"
                    >
                      <PlusCircle className="w-4 h-4" /> Submit First Report
                    </a>
                  </div>
                ) : (() => {
                  const filteredReports = eventsReportList.filter(report => {
                    const matchesStatus = reportStatusFilter === "ALL" || report.status === reportStatusFilter;
                    const matchesSearch = !reportSearchQuery ||
                      report.title?.toLowerCase().includes(reportSearchQuery.toLowerCase()) ||
                      report.branch?.name?.toLowerCase().includes(reportSearchQuery.toLowerCase());
                    return matchesStatus && matchesSearch;
                  });

                  if (filteredReports.length === 0) {
                    return (
                      <div className="py-10 text-center text-slate-500 space-y-2 border border-slate-100 dark:border-slate-800 rounded-2xl bg-slate-50/50 dark:bg-slate-950/40">
                        <Search className="w-6 h-6 mx-auto text-slate-400" />
                        <p className="text-xs font-bold text-slate-700 dark:text-slate-300">No matching reports found</p>
                        <p className="text-[11px] text-slate-400">Try adjusting your search query or filter chip.</p>
                      </div>
                    );
                  }

                  const canOverrideApproved = ["SUPER_ADMIN", "ADMIN", "PASTOR"].includes(user?.role || "");
                  return filteredReports.map(report => {
                    const isLocked = report.status === "APPROVED" && !canOverrideApproved;
                    return (
                    <div
                      key={report.id}
                      className={`group flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 border rounded-2xl transition-all cursor-default ${
                        viewingReport?.id === report.id
                          ? 'bg-violet-50 dark:bg-violet-950/40 border-violet-300 dark:border-violet-500/40 shadow-sm'
                          : 'bg-white dark:bg-slate-950/40 border-slate-200/80 dark:border-slate-800/80 hover:border-violet-300 dark:hover:border-violet-500/30 hover:shadow-md'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        {/* Top Row: Title + Status Badge */}
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-sm font-semibold text-slate-900 dark:text-white line-clamp-2">{report.title}</h4>
                          <span className={`px-2.5 py-1 text-[9px] font-black rounded-lg uppercase tracking-wider shrink-0 border ${
                            report.status === 'APPROVED' ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-400' :
                            report.status === 'REJECTED' ? 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-400' :
                            'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/20 text-amber-700 dark:text-amber-400'
                          }`}>
                            {report.status}
                          </span>
                        </div>
                        {/* Middle Row: Branch, Date, Attendees */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-semibold">
                          <span className="text-slate-700 dark:text-slate-300">{report.branch?.name || 'General'}</span>
                          <span>•</span>
                          <span>{new Date(report.reportDate).toLocaleDateString('en-IN')}</span>
                          <span>•</span>
                          <span className="text-indigo-600 dark:text-indigo-400 font-bold">{report.attendanceCount} attendees</span>
                        </div>
                      </div>

                      {/* Bottom / Right Row: CRUD Buttons */}
                      <div className="flex items-center justify-end gap-1.5 shrink-0">
                        <button
                          type="button"
                          title="View Details"
                          onClick={() => setViewingReport(viewingReport?.id === report.id ? null : report)}
                          className={`h-9 w-9 flex items-center justify-center rounded-xl transition-all text-xs font-bold ${
                            viewingReport?.id === report.id
                              ? 'bg-violet-600 text-white shadow-sm'
                              : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          title={isLocked ? "Approved reports are locked — contact Admin to modify" : "Edit Report"}
                          onClick={() => { if (!isLocked) { openEditModal(report); setViewingReport(null); } }}
                          className={`h-9 w-9 flex items-center justify-center rounded-xl transition-colors ${
                            isLocked
                              ? 'bg-slate-100 dark:bg-slate-800/60 text-slate-400 cursor-not-allowed opacity-60'
                              : 'bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/60 text-indigo-600 dark:text-indigo-400'
                          }`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          title={isLocked ? "Approved reports are locked — contact Admin to modify" : "Delete Report"}
                          onClick={() => { if (!isLocked) { setDeletingReport(report); setViewingReport(null); } }}
                          className={`h-9 w-9 flex items-center justify-center rounded-xl transition-colors ${
                            isLocked
                              ? 'bg-slate-100 dark:bg-slate-800/60 text-slate-400 cursor-not-allowed opacity-60'
                              : 'bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                  });
                })()}
              </div>

              {/* Interactive Footer Filter Chips */}
              <div className="px-4 sm:px-6 py-4 border-t border-slate-100 dark:border-slate-800/80 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center flex-wrap gap-2 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setReportStatusFilter("APPROVED")}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 transition-colors border border-emerald-200/60 dark:border-emerald-500/20 text-[10px]"
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-500" /> Approved
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportStatusFilter("PENDING")}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 hover:bg-amber-100 transition-colors border border-amber-200/60 dark:border-amber-500/20 text-[10px]"
                  >
                    <span className="w-2 h-2 rounded-full bg-amber-500" /> Pending
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportStatusFilter("REJECTED")}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 hover:bg-rose-100 transition-colors border border-rose-200/60 dark:border-rose-500/20 text-[10px]"
                  >
                    <span className="w-2 h-2 rounded-full bg-rose-500" /> Rejected
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => { setShowManageEvents(false); setViewingReport(null); }}
                  className="w-full sm:w-auto px-4 py-2 text-xs font-extrabold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl border border-slate-200 dark:border-slate-700 transition-colors"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Success Event Modal */}
      <AnimatePresence>
        {successEvent && (
          <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 16 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0, y: 16 }}
              transition={{ type: "spring", duration: 0.4 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl p-7 shadow-2xl max-w-md w-full relative overflow-hidden text-center"
            >
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-400 via-teal-500 to-emerald-600" />
              <div className="w-16 h-16 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/20 flex items-center justify-center mx-auto mb-5">
                <CheckCircle className="w-8 h-8 text-emerald-500" />
              </div>
              <h3 className="text-xl font-black tracking-tight text-slate-900 dark:text-white mb-2">Event Scheduled!</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed mb-5">
                Your event <span className="font-bold text-slate-800 dark:text-slate-200">"{successEvent.title}"</span> has been created and is now active on the church calendar.
              </p>
              <div className="bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-white/5 rounded-xl p-4 mb-6 text-left space-y-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <BadgeCheck className="w-4 h-4 text-violet-500 shrink-0" />
                  <div><span className="text-slate-400 font-semibold">Category: </span><span className="font-bold text-slate-700 dark:text-slate-200">{successEvent.category}</span></div>
                </div>
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-indigo-500 shrink-0" />
                  <div><span className="text-slate-400 font-semibold">Date: </span><span className="font-bold text-slate-700 dark:text-slate-200">{successEvent.date}</span></div>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-emerald-500 shrink-0" />
                  <div><span className="text-slate-400 font-semibold">Time: </span><span className="font-bold text-slate-700 dark:text-slate-200">{successEvent.time}</span></div>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-rose-500 shrink-0" />
                  <div><span className="text-slate-400 font-semibold">Location: </span><span className="font-bold text-slate-700 dark:text-slate-200">{successEvent.location}</span></div>
                </div>
              </div>
              <div className="flex items-center justify-center gap-3">
                <button onClick={() => setSuccessEvent(null)} className="px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-sm font-bold rounded-xl shadow-md transition-all active:scale-95">
                  Done
                </button>
                <button onClick={() => { setSuccessEvent(null); setShowManageServices(true); }} className="px-5 py-2.5 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-slate-300 text-sm font-bold rounded-xl border border-slate-200 dark:border-white/10 transition-colors">
                  View All Services
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Sermon Modal */}
      <AnimatePresence>
        {showEditSermon && editingSermon && (
          <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4 overflow-y-auto" onClick={() => { setShowEditSermon(false); setEditingSermon(null); }}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl p-6 shadow-2xl max-w-lg w-full relative overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-purple-500 via-rose-500 to-orange-500" />
              <button type="button" onClick={() => { setShowEditSermon(false); setEditingSermon(null); }} className="absolute top-4 right-4 p-2 bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 rounded-full text-slate-500 dark:text-slate-400 transition-colors">
                <X className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-3 border-b border-slate-100 dark:border-white/5 pb-4 mb-5">
                <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400"><Pencil className="w-5 h-5" /></div>
                <div>
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">Edit Sermon</h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase mt-0.5 tracking-wider">Update sermon details or thumbnail</p>
                </div>
              </div>
              <SermonInlineForm
                isEditMode={true}
                initialData={editingSermon}
                onClose={() => { setShowEditSermon(false); setEditingSermon(null); }}
                onSuccess={(title) => {
                  setShowEditSermon(false);
                  setEditingSermon(null);
                  fetchAllSermons();
                  showToast("✅ Sermon Updated", `Successfully updated sermon "${title}".`);
                }}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Service Confirmation Modal */}
      <AnimatePresence>
        {deletingService && (
          <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4" onClick={() => setDeletingService(null)}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl p-6 shadow-2xl max-w-md w-full space-y-5"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-start gap-4">
                <div className="bg-rose-50 dark:bg-rose-500/10 p-2.5 rounded-xl text-rose-600 dark:text-rose-400 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">Delete Worship Service</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium leading-relaxed">
                    Are you sure you want to delete service "{deletingService.title}"? This action is permanent and cannot be undone.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-3">
                <button onClick={() => setDeletingService(null)} className="px-4 py-2 border border-slate-200 dark:border-white/10 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                  Cancel
                </button>
                <button
                  onClick={() => handleDeleteService(deletingService.id)}
                  disabled={deletingServiceId === deletingService.id}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50 active:scale-95 shadow-md shadow-rose-500/10 flex items-center gap-1.5"
                >
                  {deletingServiceId === deletingService.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Delete Permanently
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Sermon Confirmation Modal */}
      <AnimatePresence>
        {deletingSermon && (
          <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4" onClick={() => setDeletingSermon(null)}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl p-6 shadow-2xl max-w-md w-full space-y-5"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-start gap-4">
                <div className="bg-rose-50 dark:bg-rose-500/10 p-2.5 rounded-xl text-rose-600 dark:text-rose-400 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">Delete Sermon</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium leading-relaxed">
                    Are you sure you want to delete sermon "{deletingSermon.title}"? This action is permanent and cannot be undone.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-3">
                <button onClick={() => setDeletingSermon(null)} className="px-4 py-2 border border-slate-200 dark:border-white/10 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                  Cancel
                </button>
                <button
                  onClick={() => handleDeleteSermon(deletingSermon.id)}
                  disabled={deletingSermonId === deletingSermon.id}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50 active:scale-95 shadow-md shadow-rose-500/10 flex items-center gap-1.5"
                >
                  {deletingSermonId === deletingSermon.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Delete Permanently
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Clear Seeded Services Confirmation Modal */}
      <AnimatePresence>
        {showClearServicesConfirm && (
          <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4" onClick={() => setShowClearServicesConfirm(false)}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl p-6 shadow-2xl max-w-md w-full space-y-5"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-start gap-4">
                <div className="bg-rose-50 dark:bg-rose-500/10 p-2.5 rounded-xl text-rose-600 dark:text-rose-400 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">Clear Seeded Services</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium leading-relaxed">
                    This will permanently delete all 8 placeholder services/events seeded from the database. Only real events you schedule will remain. Proceed?
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-3">
                <button onClick={() => setShowClearServicesConfirm(false)} className="px-4 py-2 border border-slate-200 dark:border-white/10 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                  Cancel
                </button>
                <button
                  onClick={clearSeededServices}
                  disabled={clearingSeededServices}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50 active:scale-95 shadow-md shadow-rose-500/10 flex items-center gap-1.5"
                >
                  {clearingSeededServices ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Clear All
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Clear Seeded Sermons Confirmation Modal */}
      <AnimatePresence>
        {showClearSermonsConfirm && (
          <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4" onClick={() => setShowClearSermonsConfirm(false)}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-2xl p-6 shadow-2xl max-w-md w-full space-y-5"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-start gap-4">
                <div className="bg-rose-50 dark:bg-rose-500/10 p-2.5 rounded-xl text-rose-600 dark:text-rose-400 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">Clear Seeded Sermons</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium leading-relaxed">
                    This will permanently delete all 6 placeholder sermons seeded from the database. Only real sermons you create will remain. Proceed?
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-3">
                <button onClick={() => setShowClearSermonsConfirm(false)} className="px-4 py-2 border border-slate-200 dark:border-white/10 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                  Cancel
                </button>
                <button
                  onClick={clearSeededSermons}
                  disabled={clearingSeeded}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50 active:scale-95 shadow-md shadow-rose-500/10 flex items-center gap-1.5"
                >
                  {clearingSeeded ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Clear All
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
