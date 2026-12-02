import { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = 'Something went wrong while loading store data.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed.error === 'string') {
        message = parsed.error.includes('Missing or insufficient permissions')
          ? 'Database access permission denied. Please sign in with the authorized store admin account.'
          : parsed.error;
      }
    } catch {
      if (error?.message) message = error.message;
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught ErrorBoundary exception:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#EDF6F9] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl border border-[#D2E4E8] p-6 space-y-4 shadow-sm text-center">
            <h1
              className="text-xl font-semibold text-[#0F292E]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Unable to load Vastrotam
            </h1>
            <p className="text-sm text-[#466369] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-[#006D77] text-white text-sm font-semibold hover:bg-[#00575F] cursor-pointer"
            >
              Reload Storefront
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
