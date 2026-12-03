"use client";

import React from "react";
import { AlertTriangle, RefreshCw, ShieldAlert } from "lucide-react";

interface MemberErrorBoundaryProps {
  children: React.ReactNode;
  sectionName?: string;
  compact?: boolean;
  onRetry?: () => void;
}

interface MemberErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Resilient React Error Boundary for the Member Portal.
 * Isolates failures inside individual portal cards or widgets so one broken section
 * never crashes the entire member dashboard or navigation shell.
 */
export class MemberErrorBoundary extends React.Component<
  MemberErrorBoundaryProps,
  MemberErrorBoundaryState
> {
  constructor(props: MemberErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): MemberErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "Something went wrong while rendering this section.",
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[MemberErrorBoundary:${this.props.sectionName || "Portal"}]`, error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: "" });
    if (this.props.onRetry) {
      try {
        this.props.onRetry();
      } catch {
        // Guard against retry callback errors
      }
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.compact) {
      return (
        <div
          role="alert"
          className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 className="text-sm font-extrabold text-gray-900 dark:text-white">
                {this.props.sectionName ? `${this.props.sectionName} temporarily unavailable` : "Card temporarily unavailable"}
              </h4>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 line-clamp-2">
                {this.state.errorMessage}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-gray-900 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs font-bold hover:bg-amber-100/60 dark:hover:bg-amber-900/30 transition-all shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className="w-full rounded-3xl border border-purple-200/80 dark:border-purple-900/40 bg-white dark:bg-gray-900/85 p-6 sm:p-8 shadow-xl shadow-purple-500/5 text-center space-y-4"
      >
        <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 flex items-center justify-center text-rose-600 dark:text-rose-400">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div className="space-y-1 max-w-md mx-auto">
          <h3 className="text-base sm:text-lg font-black text-gray-900 dark:text-white">
            {this.props.sectionName ? `Could not load ${this.props.sectionName}` : "Unable to display this view"}
          </h3>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400">
            The rest of your Member Portal remains safe and interactive. Try reloading just this section.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-bold shadow-md shadow-purple-500/20 transition-all cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry Section</span>
          </button>
        </div>
      </div>
    );
  }
}

export default MemberErrorBoundary;
