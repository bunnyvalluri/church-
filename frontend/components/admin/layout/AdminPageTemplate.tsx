"use client";

import React, { useState, useEffect } from "react";
import AdminBreadcrumb from "./AdminBreadcrumb";
import { Search, Filter, RefreshCw, X } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { adminTranslations } from "@/components/admin/adminTranslations";

interface AdminPageTemplateProps {
  title: string;
  description?: string;
  icon?: React.ElementType;
  actions?: React.ReactNode;
  filters?: React.ReactNode;
  searchPlaceholder?: string;
  searchPlaceholderMobile?: string;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  onRefresh?: () => void;
  isLoading?: boolean;
  lastSyncedAt?: string | null;
  resultCount?: number;
  children: React.ReactNode;
}

export default function AdminPageTemplate({
  title,
  description,
  icon: Icon,
  actions,
  filters,
  searchPlaceholder,
  searchPlaceholderMobile,
  searchValue,
  onSearchChange,
  onRefresh,
  isLoading = false,
  lastSyncedAt,
  resultCount,
  children,
}: AdminPageTemplateProps) {
  const { language } = useLanguage();
  const t = adminTranslations[language || "en"] as any;

  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 640);
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const displayTitle = t?.pageTitles?.[title] || title;
  const displayDescription = description ? (t?.pageDescriptions?.[description] || description) : undefined;
  const refreshLabel = t?.common?.refreshData || "Refresh Data";

  const resolvedPlaceholder = isMobile
    ? (searchPlaceholderMobile || searchPlaceholder?.replace(", records...", "...") || searchPlaceholder || "Search...")
    : (searchPlaceholder || "Search...");

  return (
    <div className="space-y-6 pb-12 text-slate-900 dark:text-white">
      {/* ── Top Bar: Breadcrumb + Refresh ── */}
      <div className="flex items-center justify-between gap-4">
        <AdminBreadcrumb />
        {onRefresh && (
          <div className="flex items-center gap-2.5">
            {lastSyncedAt && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Last synced {lastSyncedAt}
              </span>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/10 active:scale-95 transition-all disabled:opacity-50 shadow-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin text-indigo-600 dark:text-indigo-400" : ""}`} />
              <span className="hidden sm:inline">{refreshLabel}</span>
            </button>
          </div>
        )}
      </div>

      {/* ── Page Title Header & Actions Row ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 bg-white dark:bg-[#121428] backdrop-blur-md border border-slate-200 dark:border-white/10 p-3.5 sm:p-5 rounded-2xl shadow-sm dark:shadow-none">
        <div className="flex items-start sm:items-center gap-2.5 sm:gap-3.5">
          {Icon && (
            <div className="p-2.5 sm:p-3 rounded-xl sm:rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-100 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-400 flex-shrink-0">
              <Icon className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
          )}
          <div>
            <h1 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight leading-snug">
              {displayTitle}
            </h1>
            {displayDescription && (
              <p className="text-[11px] sm:text-sm text-slate-600 dark:text-slate-300 font-medium mt-0.5 leading-normal">
                {displayDescription}
              </p>
            )}
          </div>
        </div>

        {/* Primary Action Buttons */}
        {actions && (
          <div className="flex items-center flex-wrap gap-2.5 flex-shrink-0">
            {actions}
          </div>
        )}
      </div>

      {/* ── Optional Filters Bar & Search ── */}
      {(onSearchChange || filters) && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-[#0F1021]/60 p-3 rounded-2xl border border-gray-200/80 dark:border-white/10 shadow-sm dark:shadow-lg backdrop-blur-md">
          {/* Search Input */}
          {onSearchChange && (
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={searchValue || ""}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={resolvedPlaceholder}
                className="w-full pl-9 sm:pl-10 pr-8 sm:pr-9 py-2 rounded-xl text-xs bg-gray-50 dark:bg-black/40 border border-gray-200 dark:border-white/10 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 placeholder:text-[11px] sm:placeholder:text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 transition-all font-medium"
              />
              {searchValue && (
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                  {typeof resultCount === "number" && (
                    <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold">
                      {resultCount}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onSearchChange("")}
                    className="p-0.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-full transition-colors"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Quick Filters */}
          {filters && (
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 text-xs font-semibold text-gray-400 mr-1">
                <Filter className="w-3.5 h-3.5" />
                <span>Filter:</span>
              </div>
              {filters}
            </div>
          )}
        </div>
      )}

      {/* ── Main Content Responsive Container ── */}
      <div className="w-full">
        {children}
      </div>
    </div>
  );
}
