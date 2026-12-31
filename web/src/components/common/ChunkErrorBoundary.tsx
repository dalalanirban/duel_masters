import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ChunkErrorBoundaryProps {
  label: string;
  fullViewport?: boolean;
  onRetry?: () => void;
  children: React.ReactNode;
}

interface ChunkErrorBoundaryState {
  hasError: boolean;
  retryCount: number;
}

export class ChunkErrorBoundary extends React.Component<
  ChunkErrorBoundaryProps,
  ChunkErrorBoundaryState
> {
  state: ChunkErrorBoundaryState = {
    hasError: false,
    retryCount: 0
  };

  static getDerivedStateFromError(): Partial<ChunkErrorBoundaryState> {
    return { hasError: true };
  }

  private handleRetry = () => {
    this.setState((prev) => ({
      hasError: false,
      retryCount: prev.retryCount + 1
    }));
    this.props.onRetry?.();
  };

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          className={
            this.props.fullViewport
              ? 'h-[100dvh] w-full flex items-center justify-center safe-p-modal sm:p-6 bg-dark-background text-dark-on-surface font-body overflow-y-auto'
              : 'min-h-[55vh] w-full flex items-center justify-center p-4 sm:p-6 text-dark-on-surface font-body'
          }
          role="alert"
        >
          <div className="max-w-md w-full rounded-xl bg-dark-surface-container border border-dark-error/45 p-5 sm:p-6 text-center shadow-2xl space-y-4">
            <div className="mx-auto w-11 h-11 rounded-lg bg-dark-error-container/50 border border-dark-error/40 flex items-center justify-center text-dark-error">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display font-bold text-base text-dark-on-surface">
                Failed to load {this.props.label}
              </h2>
              <p className="text-xs text-dark-on-surface-variant leading-relaxed">
                A network interruption prevented this view chunk from loading cleanly.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleRetry}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg bg-dark-primary hover:brightness-110 text-dark-on-primary font-display font-semibold text-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Retry
              </button>
              {this.state.retryCount > 0 && (
                <button
                  type="button"
                  onClick={this.handleReload}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg bg-dark-surface-container-high hover:bg-dark-surface-container-highest border border-dark-outline-variant text-dark-on-surface font-medium text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                >
                  Reload App
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
