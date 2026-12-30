import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@heroui/react';

export interface ErrorBoundaryProps {
  readonly children: ReactNode;
  readonly fallback?: ReactNode;
}

interface ErrorBoundaryState {
  readonly hasError: boolean;
  readonly error: Error | null;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  public override state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary] Uncaught render error:', error, info);
  }

  private handleReload = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  public override render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <div className="ui-page-gradient flex h-screen w-screen items-center justify-center p-6">
          <div className="ui-modal-dialog max-w-md p-6 text-center">
            <h2 className="text-ui-lg font-semibold text-ink">
              页面渲染发生异常
            </h2>
            <p className="mt-2 text-ui-xs leading-relaxed text-ink-muted">
              {this.state.error?.message || '请尝试重新加载界面。'}
            </p>
            <Button
              type="button"
              onPress={this.handleReload}
              className="ui-btn-primary mt-5 h-9 rounded-control px-5 text-ui font-medium"
            >
              重新加载
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
