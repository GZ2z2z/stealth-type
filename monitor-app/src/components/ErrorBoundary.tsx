import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string | number;
  title?: string;
  onFallbackAction?: () => void;
  fallbackActionLabel?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: ''
  };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message = error instanceof Error ? error.message : String(error || '未知错误');
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(_error: unknown, _info: ErrorInfo): void {
    // Error captured by state for graceful UI recovery
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const title = this.props.title ?? '页面渲染遇到异常';
    return (
      <div className="error-fallback" role="alert">
        <div className="card error-fallback-card">
          <h2 className="card-title">{title}</h2>
          <p className="error-fallback-desc">
            {this.state.errorMessage || '发生了未预期的渲染错误，您可以尝试重试或切换其他页面。'}
          </p>
          <div className="error-fallback-actions">
            <button type="button" className="btn-primary" onClick={this.handleRetry}>
              重试加载
            </button>
            {this.props.onFallbackAction && (
              <button type="button" className="btn-secondary" onClick={this.props.onFallbackAction}>
                {this.props.fallbackActionLabel ?? '返回总览'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
