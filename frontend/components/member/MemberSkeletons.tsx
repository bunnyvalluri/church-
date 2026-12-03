"use client";

import React from "react";

export function MemberCardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="rounded-2xl sm:rounded-3xl bg-white dark:bg-gray-900/80 border border-purple-200/70 dark:border-purple-900/40 p-4 sm:p-5 space-y-4 animate-pulse">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-purple-100 dark:bg-purple-950/60" />
          <div className="space-y-1.5">
            <div className="h-3.5 w-32 rounded-lg bg-gray-200 dark:bg-gray-800" />
            <div className="h-2.5 w-24 rounded-lg bg-gray-100 dark:bg-gray-800/70" />
          </div>
        </div>
        <div className="h-5 w-16 rounded-full bg-purple-100 dark:bg-purple-950/50" />
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={idx}
            className="h-14 w-full rounded-2xl bg-gray-100/90 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-800"
          />
        ))}
      </div>
    </div>
  );
}

export function MemberListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-3.5 sm:gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="rounded-2xl bg-white dark:bg-gray-900/80 border border-gray-200/80 dark:border-gray-800 p-4 sm:p-5 space-y-3 animate-pulse"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="h-4 w-48 rounded-lg bg-gray-200 dark:bg-gray-800" />
            <div className="h-6 w-20 rounded-full bg-purple-100 dark:bg-purple-950/50" />
          </div>
          <div className="h-3 w-full rounded-lg bg-gray-100 dark:bg-gray-800/70" />
          <div className="h-3 w-2/3 rounded-lg bg-gray-100 dark:bg-gray-800/70" />
          <div className="flex items-center gap-2 pt-1">
            <div className="h-5 w-24 rounded-full bg-gray-100 dark:bg-gray-800" />
            <div className="h-5 w-20 rounded-full bg-gray-100 dark:bg-gray-800" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MemberEmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl sm:rounded-3xl bg-white/80 dark:bg-gray-900/70 border border-dashed border-purple-200 dark:border-purple-800/50 p-6 sm:p-10 text-center space-y-3">
      {icon && (
        <div className="w-12 h-12 mx-auto rounded-2xl bg-purple-50 dark:bg-purple-950/50 border border-purple-200/60 dark:border-purple-800/50 flex items-center justify-center text-purple-600 dark:text-purple-400">
          {icon}
        </div>
      )}
      <div className="space-y-1 max-w-md mx-auto">
        <h4 className="text-sm sm:text-base font-black text-gray-900 dark:text-white">
          {title}
        </h4>
        {description && (
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400">
            {description}
          </p>
        )}
      </div>
      {action && <div className="pt-1 flex justify-center">{action}</div>}
    </div>
  );
}
