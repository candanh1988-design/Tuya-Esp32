import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'Đã xảy ra lỗi không mong muốn.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught application error:', error, info);
  }

  public render() {
    if (this.state.hasError) {
      let friendly = 'Ứng dụng gặp sự cố kết nối hoặc dữ liệu. Vui lòng thử tải lại.';
      if (this.state.message.includes('Missing or insufficient permissions')) {
        friendly = 'Phiên đăng nhập không có quyền truy cập dữ liệu này. Hãy đăng nhập lại.';
      }
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F3F5F8] p-4 text-slate-900 dark:bg-[#0A0D12] dark:text-[#F8FAFC]">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-lg dark:border-white/10 dark:bg-[#12161D]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="mt-4 font-display text-lg font-bold">Đã có sự cố xảy ra</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#0E6B6E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0A5558] dark:bg-[#2CA5A8] dark:text-[#0E1315]"
            >
              <RotateCcw className="h-4 w-4" />
              Tải lại ứng dụng
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
