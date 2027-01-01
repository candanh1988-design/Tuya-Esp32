import { useCallback, useEffect, useState } from 'react';
import { Mic, PlugZap, Unplug, RefreshCw } from 'lucide-react';
import type { XiaozhiStatus } from '../types/smartHome';
import { api } from '../lib/api';

const STATE_LABEL: Record<XiaozhiStatus['state'], string> = {
  connected: 'Đã kết nối',
  connecting: 'Đang kết nối…',
  error: 'Lỗi kết nối',
  disconnected: 'Chưa kết nối',
};

export function XiaozhiConnectCard() {
  const [status, setStatus] = useState<XiaozhiStatus | null>(null);
  const [endpointInput, setEndpointInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const next = await api.getXiaozhiStatus();
      setStatus(next);
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    const timer = window.setInterval(() => {
      void loadStatus();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [loadStatus]);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const value = endpointInput.trim();
    if (!value) {
      setError('Vui lòng dán URL MCP Endpoint từ bảng điều khiển xiaozhi.me.');
      return;
    }

    setBusy(true);
    try {
      const next = await api.connectXiaozhi(value);
      setStatus(next);
      setEndpointInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể kết nối Xiaozhi MCP.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await api.disconnectXiaozhi();
      setStatus(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể ngắt kết nối Xiaozhi.');
    } finally {
      setBusy(false);
    }
  };

  const connState = status?.state ?? 'disconnected';
  const isActive = connState === 'connected' || connState === 'connecting';

  return (
    <section className="rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-2xl flex-1">
          <div className="flex items-start gap-4">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                connState === 'connected'
                  ? 'bg-[#0E6B6E] text-white dark:bg-[#2CA5A8] dark:text-[#0E1315]'
                  : 'bg-[#EBF3F3] text-[#0E6B6E] dark:bg-[#1B2B2C] dark:text-[#38B2AC]'
              }`}
            >
              <Mic className="w-6 h-6" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-lg font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                  Điều khiển giọng nói với Xiaozhi AI (MCP)
                </h2>
                <span
                  className={`text-xs font-medium ${
                    connState === 'connected'
                      ? 'text-[#0E6B6E] dark:text-[#38B2AC]'
                      : connState === 'error'
                        ? 'text-[#B42318] dark:text-[#F97066]'
                        : 'text-[#646E78] dark:text-[#8E98A4]'
                  }`}
                >
                  {STATE_LABEL[connState]}
                </span>
              </div>
              <p className="mt-1 text-sm text-[#646E78] dark:text-[#8E98A4]">
                Dán <strong>MCP Endpoint</strong> từ trang quản trị{' '}
                <code className="font-mono text-xs">xiaozhi.me</code> (dạng{' '}
                <code className="font-mono text-xs">wss://api.xiaozhi.me/mcp/?token=...</code>) để
                loa/bo Xiaozhi AI điều khiển trực tiếp công tắc 2 kênh và kịch bản qua giọng nói.
              </p>
            </div>
          </div>

          {isActive || status?.configured ? (
            <div className="mt-5 space-y-3">
              <div className="rounded-lg bg-[#F4F7F6] p-4 text-sm dark:bg-[#1E2429]">
                <p className="font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                  Máy chủ: <span className="font-mono text-xs">{status?.host ?? 'api.xiaozhi.me'}</span>
                  {' · '}
                  Token: <span className="font-mono text-xs">****{status?.tokenTail ?? '----'}</span>
                </p>
                {status?.source === 'env' && (
                  <p className="mt-1 text-xs text-[#4C5660] dark:text-[#A4B0BC]">
                    Đang đọc từ biến môi trường máy chủ{' '}
                    <code className="font-mono">XIAOZHI_MCP_ENDPOINT</code>.
                  </p>
                )}
                {status?.lastToolCall && (
                  <p className="mt-1.5 text-xs text-[#4C5660] dark:text-[#A4B0BC]">
                    Lệnh gần nhất:{' '}
                    <span className="font-mono font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                      {status.lastToolCall.name}
                    </span>{' '}
                    — {status.lastToolCall.summary}
                  </p>
                )}
                {status?.lastError && (
                  <p className="mt-1.5 text-xs text-[#B42318] dark:text-[#F97066]">
                    {status.lastError}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void loadStatus()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D8DDDC] bg-white px-3.5 text-xs font-medium text-[#171A1D] transition-colors hover:bg-[#F4F6F5] disabled:opacity-50 dark:border-[#343B45] dark:bg-[#1E2228] dark:text-[#EEF0F2] dark:hover:bg-[#262B33]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Kiểm tra lại
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDisconnect()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#F2C6C2] bg-white px-3.5 text-xs font-medium text-[#B42318] transition-colors hover:bg-[#FEF3F2] disabled:opacity-50 dark:border-[#5C2B29] dark:bg-[#1E2228] dark:text-[#F97066] dark:hover:bg-[#2B1D1D]"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  Ngắt kết nối
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleConnect} className="mt-5 space-y-3">
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  type="password"
                  value={endpointInput}
                  onChange={(e) => setEndpointInput(e.target.value)}
                  placeholder="wss://api.xiaozhi.me/mcp/?token=..."
                  autoComplete="off"
                  spellCheck={false}
                  className="h-10 flex-1 rounded-lg border border-[#D8DDDC] bg-white px-3.5 font-mono text-xs text-[#171A1D] placeholder:text-[#8E98A4] focus:border-[#0E6B6E] focus:outline-none dark:border-[#343B45] dark:bg-[#121519] dark:text-[#EEF0F2] dark:focus:border-[#2CA5A8]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0E6B6E] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0B5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315] dark:hover:bg-[#38B8BC]"
                >
                  <PlugZap className="h-4 w-4" />
                  {busy ? 'Đang nối…' : 'Kết nối Xiaozhi'}
                </button>
              </div>
              {error && (
                <p className="text-xs text-[#B42318] dark:text-[#F97066]">{error}</p>
              )}
              <p className="text-xs text-[#646E78] dark:text-[#8E98A4]">
                Token chỉ lưu trong bộ nhớ máy chủ (hoặc đặt qua{' '}
                <code className="font-mono">XIAOZHI_MCP_ENDPOINT</code> trong Secrets để tự nối khi
                khởi động lại). Không lưu xuống file hoặc trình duyệt.
              </p>
            </form>
          )}
        </div>

        <div className="w-full rounded-lg bg-[#F7F9F8] p-4 text-xs text-[#4C5660] lg:w-72 shrink-0 dark:bg-[#1E2228] dark:text-[#A4B0BC]">
          <p className="font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
            Câu lệnh mẫu cho Xiaozhi
          </p>
          <ul className="mt-2 space-y-1.5 list-disc pl-4">
            <li>“Liệt kê các thiết bị đang bật trong nhà”</li>
            <li>“Bật kênh 1 công tắc phòng khách”</li>
            <li>“Tắt kênh 2 và chạy kịch bản đi ngủ”</li>
          </ul>
          <p className="mt-3 text-[11px] leading-relaxed text-[#646E78] dark:text-[#8E98A4]">
            Gợi ý phần cứng: giữ bo ESP32-C3 SuperMini 2CH chạy TuyaOpen, còn bo loa/micro Xiaozhi
            (ESP32-S3) sẽ gọi app này qua MCP.
          </p>
        </div>
      </div>
    </section>
  );
}
