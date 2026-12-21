import React from 'react';
import { RefreshCw, AlertTriangle, Home } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  name?: string;
  compact?: boolean;
  onReset?: () => void;
  fallback?: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: ''
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error'
    };
  }

  componentDidCatch(error: Error): void {
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error(`[Stardusty ErrorBoundary:${this.props.name || 'app'}]`, error);
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.fallback) {
      return this.props.fallback;
    }

    if (this.props.compact) {
      return (
        <div
          role="alert"
          className="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/10 bg-[#111111] p-6 text-center text-white"
        >
          <AlertTriangle className="h-6 w-6 text-[#f04452]" />
          <div className="space-y-1">
            <p className="text-sm font-bold">
              {this.props.name ? `${this.props.name} encountered an issue` : 'This section encountered an issue'}
            </p>
            <p className="max-w-sm text-xs text-neutral-400">
              Your session is safe. Tap below to reload this view.
            </p>
          </div>
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 rounded-lg bg-[#d93444] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#b92736]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-[#070707] px-6 text-center text-white"
      >
        <div className="flex max-w-md flex-col items-center gap-4 rounded-2xl border border-white/10 bg-[#121212] p-8 shadow-2xl">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#d93444]/15 text-[#f04452]">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-extrabold tracking-tight">Something went wrong</h1>
          <p className="text-sm text-neutral-400">
            Stardusty caught an unexpected error so your screen stays protected.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 rounded-lg bg-[#d93444] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#b92736]"
            >
              <RefreshCw className="h-4 w-4" />
              Try Again
            </button>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined') window.location.assign('/');
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10"
            >
              <Home className="h-4 w-4" />
              Reload Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}
