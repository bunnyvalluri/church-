'use client';

/**
 * frontend/app/pastor/openclaw-orchestrator/page.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Pastor Portal - OpenClaw Specialized AI Skill Orchestrator
 * Wrapped in a React Error Boundary for crash-proof resilience.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React from 'react';
import OpenClawOrchestratorView from '@/components/openclaw/OpenClawOrchestratorView';

class OrchestratorErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected orchestrator error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 space-y-3">
          <h2 className="text-base font-black">Orchestrator Recovered from an Error</h2>
          <p className="text-xs">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition-colors"
          >
            Reset Console
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function PastorOpenClawOrchestratorPage() {
  return (
    <OrchestratorErrorBoundary>
      <OpenClawOrchestratorView />
    </OrchestratorErrorBoundary>
  );
}
