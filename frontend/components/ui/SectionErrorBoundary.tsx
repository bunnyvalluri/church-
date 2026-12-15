"use client";

import React, { Component, ErrorInfo, ReactNode } from "react";

interface Props {
  children: ReactNode;
  sectionName?: string;
}

interface State {
  hasError: boolean;
}

export default class SectionErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
  };

  public static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    if (process.env.NODE_ENV !== "production") {
      console.error(`Error in ${this.props.sectionName || "section"}:`, error, errorInfo);
    }
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="py-12 px-4 text-center text-slate-600 dark:text-slate-400">
          <p className="text-sm font-medium">
            {this.props.sectionName
              ? `Unable to load ${this.props.sectionName} right now.`
              : "Unable to load this section right now."}
          </p>
        </div>
      );
    }

    return this.props.children;
  }
}
