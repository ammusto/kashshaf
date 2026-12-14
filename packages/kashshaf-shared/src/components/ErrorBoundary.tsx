import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Catches a render error in what it wraps and shows a message in its place,
 * rather than letting React unmount the whole tree to a white window. Used
 * around the readers: a state loop there ("Maximum update depth exceeded")
 * once took the app down with it.
 *
 * "Try again" remounts the children from scratch.
 */
export interface ErrorBoundaryProps {
  /** What the message calls the thing that failed: "The reader". Already in the interface language. */
  what: string;
  children: ReactNode;
  /** Called with the error, for a log or a report. */
  onError?: (error: Error, info: ErrorInfo) => void;
}

interface State {
  error: Error | null;
  /** Bumped by "Try again" to remount the children. */
  attempt: number;
}

/** The message in place of what failed: a function component, for the hook. */
function ErrorFallback({ what, message, onRetry }: { what: string; message: string; onRetry: () => void }) {
  const { t } = useTranslation('shared');
  return (
    <div role="alert" data-testid="error-boundary" className="flex-1 min-w-0 min-h-0 flex flex-col items-center justify-center gap-3 p-8 text-center">
      <p className="text-sm font-medium text-app-text-primary">{t('errorBoundary.stopped', { what })}</p>
      <p className="text-xs text-app-text-secondary font-mono max-w-lg break-words">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="px-3 py-1.5 rounded text-xs font-medium border border-app-border-medium text-app-text-primary hover:bg-app-accent-light hover:text-app-accent"
      >
        {t('errorBoundary.tryAgain')}
      </button>
    </div>
  );
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError?.(error, info);
  }

  reset = () => {
    this.setState((s) => ({ error: null, attempt: s.attempt + 1 }));
  };

  render() {
    if (this.state.error) {
      return <ErrorFallback what={this.props.what} message={this.state.error.message} onRetry={this.reset} />;
    }
    // The key remounts the subtree on "Try again"; a fragment adds no box to
    // the flex row the children sit in.
    return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
  }
}
