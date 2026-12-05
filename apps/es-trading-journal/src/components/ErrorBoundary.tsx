import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Translation } from 'react-i18next';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[renderer] unhandled render error', error.name, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <Translation>
        {(t) => (
          <div className="error-surface" role="alert">
            <div className="error-card">
              <div className="eyebrow">{t('app.name')}</div>
              <h1>{t('errorBoundary.title')}</h1>
              <p>{t('errorBoundary.body')}</p>
              <button
                type="button"
                className="btn btn-primary btn-md"
                onClick={() => window.location.reload()}
              >
                {t('errorBoundary.reload')}
              </button>
            </div>
          </div>
        )}
      </Translation>
    );
  }
}
