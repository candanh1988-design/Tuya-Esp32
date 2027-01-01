import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  KeyRound,
  Link2,
  LogOut,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type {
  CommandLogEntry,
  TuyaConnectionStatus,
  TuyaQrSessionStatus,
  TuyaRegionOption,
} from '../types/smartHome';
import { api } from '../lib/api';
import { formatTimeRelative } from '../lib/deviceHelpers';
import { XiaozhiConnectCard } from './XiaozhiConnectCard';

interface TuyaConnectViewProps {
  connection: (TuyaConnectionStatus & { regions: TuyaRegionOption[] }) | null;
  lastSyncedAt?: string;
  recentCommands: CommandLogEntry[];
  qrDevicesCount: number;
  syncing: boolean;
  onSync: (mode?: 'auto' | 'openapi' | 'qr') => Promise<{ syncedCount: number; error?: string } | void>;
  onQrSessionChange: (qrSession: TuyaQrSessionStatus) => void;
  onOpenHome: () => void;
  onOpenAddById: () => void;
  onResetDemo: () => Promise<void>;
}

const ENV_VARS = [
  { key: 'TUYA_ACCESS_ID', note: 'Access ID / Client ID từ trang Overview của dự án Tuya Cloud' },
  { key: 'TUYA_ACCESS_SECRET', note: 'Access Secret / Client Secret (lưu bảo mật phía máy chủ)' },
  { key: 'TUYA_REGION', note: 'Mã máy chủ khu vực: sg (Đông Nam Á), us, eu, cn, in, we' },
  { key: 'TUYA_UID', note: 'Tùy chọn: UID tài khoản app Tuya Smart / Smart Life đã liên kết' },
];

export function TuyaConnectView({
  connection,
  lastSyncedAt,
  recentCommands,
  qrDevicesCount,
  syncing,
  onSync,
  onQrSessionChange,
  onOpenHome,
  onOpenAddById,
  onResetDemo,
}: TuyaConnectViewProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // User Code + QR Login states
  const [userCode, setUserCode] = useState('');
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrSyncInfo, setQrSyncInfo] = useState<string | null>(null);
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [qrImageUrl, setQrImageUrl] = useState<string | null>(null);
  const [qrSecondsLeft, setQrSecondsLeft] = useState<number>(0);
  const [disconnecting, setDisconnecting] = useState(false);

  const pollTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopPolling();
  }, []);

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(text);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleStartQr = async (e: React.FormEvent) => {
    e.preventDefault();
    stopPolling();
    setQrError(null);
    setQrSyncInfo(null);
    const cleaned = userCode.trim();
    if (!cleaned) {
      setQrError('Vui lòng nhập User Code lấy từ app Smart Life hoặc Tuya Smart.');
      return;
    }

    setQrLoading(true);
    try {
      const res = await api.startQrLogin(cleaned);
      setQrToken(res.token);
      setQrImageUrl(res.qrImageDataUrl);
      setQrSecondsLeft(res.expiresInSec);

      countdownTimerRef.current = window.setInterval(() => {
        setQrSecondsLeft((prev) => {
          if (prev <= 1) {
            stopPolling();
            setQrToken(null);
            setQrImageUrl(null);
            setQrError('Mã QR đã hết hạn. Vui lòng tạo lại mã mới.');
            return 0;
          }
          return prev - 1;
        });
      }, 1000);

      pollTimerRef.current = window.setInterval(async () => {
        try {
          const poll = await api.pollQrLogin(res.token);
          if (poll.status === 'connected') {
            stopPolling();
            setQrToken(null);
            setQrImageUrl(null);
            setQrSecondsLeft(0);
            onQrSessionChange(poll.qrSession);
            const syncRes = await onSync('qr');
            if (syncRes?.error) {
              setQrError(syncRes.error);
            } else if (syncRes && syncRes.syncedCount > 0) {
              setQrSyncInfo(`Đã tự động đồng bộ ${syncRes.syncedCount} thiết bị từ tài khoản Tuya.`);
            } else if (syncRes && syncRes.syncedCount === 0) {
              setQrError('Đã liên kết QR thành công nhưng tài khoản Tuya chưa có thiết bị nào.');
            }
          } else if (poll.status === 'expired') {
            stopPolling();
            setQrToken(null);
            setQrImageUrl(null);
            setQrSecondsLeft(0);
            setQrError(poll.message);
          }
        } catch {
          // Keep polling quietly on transient network hiccups
        }
      }, 2500);
    } catch (err) {
      setQrError(err instanceof Error ? err.message : 'Không thể tạo mã QR Tuya.');
    } finally {
      setQrLoading(false);
    }
  };

  const handleDisconnectQr = async () => {
    setDisconnecting(true);
    try {
      stopPolling();
      const res = await api.disconnectQr();
      onQrSessionChange(res.qrSession);
      setQrToken(null);
      setQrImageUrl(null);
      setQrError(null);
      setQrSyncInfo(null);
    } finally {
      setDisconnecting(false);
    }
  };

  const isConfigured = Boolean(connection?.configured);
  const qrSession = connection?.qrSession;
  const isQrConnected = Boolean(qrSession?.connected);

  return (
    <div className="space-y-8">
      <XiaozhiConnectCard />

      {/* Method 1: User Code + QR Login (No Access ID / Secret required) */}
      <section className="rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-xl flex-1">
            <div className="flex items-start gap-4">
              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                  isQrConnected
                    ? 'bg-[#0E6B6E] text-white dark:bg-[#2CA5A8] dark:text-[#0E1315]'
                    : 'bg-[#EBF3F3] text-[#0E6B6E] dark:bg-[#1B2B2C] dark:text-[#38B2AC]'
                }`}
              >
                <QrCode className="w-6 h-6" />
              </div>
              <div>
                <h2 className="font-display text-lg font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                  Cách 1: Đăng nhập bằng User Code + Quét QR
                </h2>
                <p className="mt-1 text-sm text-[#646E78] dark:text-[#8E98A4]">
                  Kết nối nhanh tài khoản <strong>Smart Life / Tuya Smart</strong> không cần tạo Cloud Project hay điền <code className="font-mono text-xs">TUYA_ACCESS_ID</code> / <code className="font-mono text-xs">TUYA_ACCESS_SECRET</code>.
                </p>
              </div>
            </div>

            {isQrConnected ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-lg bg-[#F4F7F6] p-4 text-sm dark:bg-[#1E2429]">
                  <p className="font-semibold text-[#0E6B6E] dark:text-[#38B2AC]">
                    Đã liên kết phiên QR Tuya · {qrDevicesCount} thiết bị đã đồng bộ
                  </p>
                  <p className="mt-1 text-xs text-[#4C5660] dark:text-[#A4B0BC]">
                    Tài khoản: <span className="font-medium text-[#171A1D] dark:text-[#EEF0F2]">{qrSession?.username}</span>
                    {' · '}
                    Máy chủ: <span className="font-mono">{qrSession?.endpointHost}</span>
                    {' · '}
                    Kết nối: {formatTimeRelative(qrSession?.connectedAt ?? undefined)}
                  </p>
                </div>

                {qrSyncInfo && (
                  <p className="text-xs font-medium text-[#0E6B6E] dark:text-[#38B2AC]">
                    {qrSyncInfo}
                  </p>
                )}
                {qrError && (
                  <p className="text-xs font-medium text-[#B42318] dark:text-[#F97066]">
                    {qrError}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={async () => {
                      setQrError(null);
                      setQrSyncInfo(null);
                      const syncRes = await onSync('qr');
                      if (syncRes?.error) {
                        setQrError(syncRes.error);
                      } else if (syncRes && syncRes.syncedCount > 0) {
                        setQrSyncInfo(`Đã đồng bộ ${syncRes.syncedCount} thiết bị từ tài khoản Tuya.`);
                      } else if (syncRes && syncRes.syncedCount === 0) {
                        setQrError('Kết nối thành công nhưng tài khoản Tuya không có thiết bị nào.');
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0E6B6E] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0A5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315] whitespace-nowrap"
                  >
                    <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                    {syncing ? 'Đang đồng bộ...' : 'Đồng bộ qua QR'}
                  </button>
                  {qrDevicesCount > 0 && (
                    <button
                      type="button"
                      onClick={onOpenHome}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#DCE1DF] bg-white px-4 py-2.5 text-sm font-medium text-[#171A1D] transition-colors hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:bg-[#14171B] dark:text-[#EEF0F2] dark:hover:bg-[#22272F] whitespace-nowrap"
                    >
                      Mở bảng điều khiển
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={disconnecting}
                    onClick={handleDisconnectQr}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#DCE1DF] bg-white px-4 py-2.5 text-sm font-medium text-[#B42318] transition-colors hover:bg-[#FEF3F2] disabled:opacity-50 dark:border-[#2C333C] dark:bg-[#14171B] dark:text-[#F97066] dark:hover:bg-[#2A1513] whitespace-nowrap"
                  >
                    <LogOut className="w-4 h-4" />
                    Ngắt phiên QR
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                <ol className="space-y-1.5 text-xs leading-relaxed text-[#646E78] dark:text-[#8E98A4]">
                  <li>1. Mở app <strong>Smart Life</strong> hoặc <strong>Tuya Smart</strong> → <strong>Của tôi</strong> → <strong>Cài đặt</strong> → <strong>Tài khoản và bảo mật</strong> → chép <strong>User Code</strong>.</li>
                  <li>2. Dán mã vào ô bên dưới rồi nhấn <strong>Tạo mã QR</strong>.</li>
                  <li>3. Dùng camera trong app Smart Life / Tuya Smart quét mã QR hiện ra và bấm <strong>Xác nhận đăng nhập</strong>.</li>
                </ol>

                <form onSubmit={handleStartQr} className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    type="text"
                    value={userCode}
                    onChange={(e) => setUserCode(e.target.value)}
                    placeholder="Nhập User Code (VD: AbC12345)"
                    className="flex-1 rounded-lg border border-[#DCE1DF] bg-white px-3.5 py-2.5 font-mono text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                  />
                  <button
                    type="submit"
                    disabled={qrLoading}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0E6B6E] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0A5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315] whitespace-nowrap shrink-0"
                  >
                    <QrCode className="w-4 h-4" />
                    {qrLoading ? 'Đang tạo...' : qrToken ? 'Tạo lại mã QR' : 'Tạo mã QR'}
                  </button>
                </form>

                {qrError && (
                  <p className="text-xs font-medium text-[#B42318] dark:text-[#F97066]">
                    {qrError}
                  </p>
                )}

                <p className="text-[11px] text-[#7A848E] dark:text-[#7E8995]">
                  Lưu ý: Token phiên QR chỉ lưu tạm trong bộ nhớ máy chủ và không hiển thị ra trình duyệt. Nếu cần kết nối ổn định dài hạn, bạn vẫn có thể dùng song song Cách 2 (OpenAPI chính thức) bên dưới.
                </p>
              </div>
            )}
          </div>

          {/* QR Code Display Slot */}
          {!isQrConnected && qrImageUrl && (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-[#E6E8E7] bg-[#FBFBFA] p-5 dark:border-[#2C333C] dark:bg-[#14171B] shrink-0">
              <img
                src={qrImageUrl}
                alt="Mã QR đăng nhập Smart Life / Tuya Smart"
                className="h-52 w-52 rounded-lg bg-white p-2"
              />
              <div className="text-center">
                <p className="text-xs font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                  Đang chờ quét trên điện thoại
                </p>
                <p className="mt-0.5 font-mono text-xs text-[#646E78] dark:text-[#8E98A4] tabular-nums">
                  Hết hạn sau {qrSecondsLeft}s
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopPolling();
                  setQrToken(null);
                  setQrImageUrl(null);
                  setQrSecondsLeft(0);
                }}
                className="text-xs font-medium text-[#646E78] hover:underline dark:text-[#8E98A4]"
              >
                Hủy mã QR
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Method 2: Official Tuya Cloud OpenAPI */}
      <section className="rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                isConfigured
                  ? 'bg-[#0E6B6E] text-white dark:bg-[#2CA5A8] dark:text-[#0E1315]'
                  : 'bg-[#F0F2F1] text-[#5B646D] dark:bg-[#232830] dark:text-[#8E98A4]'
              }`}
            >
              <Cloud className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                Cách 2: Tuya Cloud OpenAPI {isConfigured ? '(đã cấu hình)' : '(chưa cấu hình)'}
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-[#646E78] dark:text-[#8E98A4]">
                {isConfigured
                  ? `Đang kết nối tới ${connection?.regionLabel} (${connection?.endpointHost}). Access ID: ${connection?.accessIdMasked}.`
                  : 'Dùng khóa dự án riêng từ iot.tuya.com khai báo trong Settings → Secrets. Hoạt động song song và độc lập với phiên đăng nhập QR.'}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#646E78] dark:text-[#8E98A4]">
                <span>Khu vực: {connection?.regionLabel ?? 'Đông Nam Á (Singapore)'}</span>
                <span aria-hidden="true">·</span>
                <span>Lần đồng bộ gần nhất: {formatTimeRelative(lastSyncedAt)}</span>
                {connection?.hasUid && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Đã cấu hình TUYA_UID</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={!isConfigured || syncing}
              onClick={() => onSync('openapi')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0E6B6E] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0A5558] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315] dark:hover:bg-[#38B2AC] whitespace-nowrap"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Đang đồng bộ...' : 'Đồng bộ OpenAPI'}
            </button>
            <button
              type="button"
              onClick={onOpenAddById}
              className="inline-flex items-center gap-2 rounded-lg border border-[#DCE1DF] bg-white px-4 py-2.5 text-sm font-medium text-[#171A1D] transition-colors hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:bg-[#14171B] dark:text-[#EEF0F2] dark:hover:bg-[#22272F] whitespace-nowrap"
            >
              <Link2 className="w-4 h-4" />
              Liên kết Device ID
            </button>
          </div>
        </div>
      </section>

      {/* 4-Step Linking Guide + Env Vars */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lg:col-span-7 rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
          <h3 className="font-display text-base font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
            Hướng dẫn thiết lập OpenAPI (Cách 2)
          </h3>
          <p className="mt-1 text-sm text-[#646E78] dark:text-[#8E98A4]">
            Thực hiện một lần trên nền tảng Tuya Developer để kết nối lâu dài và ổn định.
          </p>

          <ol className="mt-6 space-y-5 divide-y divide-[#F0F2F1] dark:divide-[#232830]">
            {[
              {
                step: '01',
                title: 'Tạo Cloud Project trên Tuya IoT Platform',
                desc: 'Đăng nhập iot.tuya.com → Cloud → Development → Create Cloud Project. Chọn Development Method là Smart Home và Data Center là Singapore (nếu ở Việt Nam).',
              },
              {
                step: '02',
                title: 'Kích hoạt bộ API điều khiển thiết bị',
                desc: 'Trong bước Authorize API Services, bật sẵn IoT Core, Authorization Token Management và Device Status Notification.',
              },
              {
                step: '03',
                title: 'Quét mã QR liên kết app Tuya Smart / Smart Life',
                desc: 'Vào mục Devices → Link Tuya App Account → Add App Account. Mở app Tuya Smart trên điện thoại, quét mã QR để cấp quyền truy cập danh sách thiết bị.',
              },
              {
                step: '04',
                title: 'Cấu hình biến môi trường bảo mật phía máy chủ',
                desc: 'Sao chép Access ID, Access Secret và UID vào phần Settings → Secrets của ứng dụng. Không bao giờ dán khóa bí mật lên trình duyệt.',
              },
            ].map((item, idx) => (
              <li key={item.step} className={`flex gap-4 ${idx > 0 ? 'pt-5' : ''}`}>
                <span className="font-mono text-sm font-medium text-[#0E6B6E] dark:text-[#38B2AC] tabular-nums shrink-0 pt-0.5">
                  {item.step}.
                </span>
                <div>
                  <h4 className="text-sm font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                    {item.title}
                  </h4>
                  <p className="mt-1 text-sm leading-relaxed text-[#646E78] dark:text-[#8E98A4]">
                    {item.desc}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="lg:col-span-5 flex flex-col gap-6">
          <div className="rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0E6B6E] dark:text-[#38B2AC]" />
              <h3 className="font-display text-base font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                Biến môi trường cho OpenAPI
              </h3>
            </div>
            <p className="mt-1 text-xs text-[#646E78] dark:text-[#8E98A4]">
              Thêm các tên biến sau vào Settings → Secrets của dự án (chỉ cần nếu dùng Cách 2).
            </p>

            <div className="mt-4 divide-y divide-[#F0F2F1] dark:divide-[#232830]">
              {ENV_VARS.map((item) => (
                <div key={item.key} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <code className="font-mono text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                      {item.key}
                    </code>
                    <p className="mt-0.5 text-xs text-[#646E78] dark:text-[#8E98A4]">
                      {item.note}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(item.key)}
                    aria-label={`Sao chép ${item.key}`}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#646E78] hover:bg-[#F2F4F3] hover:text-[#171A1D] dark:text-[#8E98A4] dark:hover:bg-[#232830] dark:hover:text-[#EEF0F2]"
                  >
                    {copiedKey === item.key ? (
                      <Check className="w-3.5 h-3.5 text-[#0E6B6E] dark:text-[#38B2AC]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-start gap-2.5 rounded-lg bg-[#F4F7F6] p-3 text-xs text-[#4C5660] dark:bg-[#1E2329] dark:text-[#A4B0BC]">
              <ShieldCheck className="w-4 h-4 shrink-0 text-[#0E6B6E] dark:text-[#38B2AC] mt-0.5" />
              <span>
                Cả chữ ký OpenAPI HMAC-SHA256 lẫn token phiên QR đều được giữ kín hoàn toàn trên máy chủ backend.
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
            <h3 className="font-display text-sm font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
              Khôi phục dữ liệu mẫu
            </h3>
            <p className="mt-1 text-xs text-[#646E78] dark:text-[#8E98A4]">
              Đặt lại danh sách phòng, thiết bị mẫu, kịch bản và lịch hẹn về trạng thái ban đầu.
            </p>
            <div className="mt-4">
              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DCE1DF] px-3.5 py-2 text-xs font-medium text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:text-[#EEF0F2] dark:hover:bg-[#22272F]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Đặt lại không gian mẫu
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onResetDemo();
                      setConfirmReset(false);
                    }}
                    className="rounded-lg bg-[#171A1D] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#2C3238] dark:bg-[#EEF0F2] dark:text-[#14171B]"
                  >
                    Xác nhận đặt lại
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="rounded-lg px-3 py-2 text-xs font-medium text-[#646E78] hover:bg-[#F2F4F3] dark:text-[#8E98A4] dark:hover:bg-[#22272F]"
                  >
                    Hủy
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Regional Endpoints Table */}
      <section className="rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
        <h3 className="font-display text-base font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
          Danh sách máy chủ vùng Tuya Cloud (OpenAPI)
        </h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#E8ECEB] text-xs font-medium text-[#646E78] dark:border-[#262B33] dark:text-[#8E98A4]">
                <th className="py-2.5 pr-4">Mã TUYA_REGION</th>
                <th className="py-2.5 pr-4">Khu vực Data Center</th>
                <th className="py-2.5 pr-4">OpenAPI Endpoint</th>
                <th className="py-2.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F2F1] dark:divide-[#232830]">
              {(connection?.regions ?? []).map((reg) => {
                const isActive = connection?.region === reg.code;
                return (
                  <tr
                    key={reg.code}
                    className="transition-colors hover:bg-[#F9FAFA] dark:hover:bg-[#1D2127]"
                  >
                    <td className="py-3 pr-4 font-mono text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                      {reg.code}
                      {isActive ? ' (đang chọn)' : ''}
                    </td>
                    <td className="py-3 pr-4 text-[#171A1D] dark:text-[#D5DBE1]">
                      {reg.label}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-[#646E78] dark:text-[#8E98A4]">
                      {reg.host}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleCopy(reg.code)}
                        className="text-xs font-medium text-[#0E6B6E] hover:underline dark:text-[#38B2AC]"
                      >
                        {copiedKey === reg.code ? 'Đã chép mã' : 'Chép mã'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Command History */}
      <section className="rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
              Nhật ký lệnh Tuya DP gần đây
            </h3>
            <p className="mt-0.5 text-xs text-[#646E78] dark:text-[#8E98A4]">
              Hiển thị gói lệnh DP mới nhất và kênh truyền (OpenAPI, QR hoặc cục bộ).
            </p>
          </div>
          <span className="text-xs text-[#646E78] dark:text-[#8E98A4] tabular-nums">
            {recentCommands.length} lệnh
          </span>
        </div>

        {recentCommands.length === 0 ? (
          <p className="mt-5 text-sm text-[#646E78] dark:text-[#8E98A4]">
            Chưa có lệnh nào được gửi. Hãy thử bật/tắt một thiết bị hoặc chạy một kịch bản để xem gói lệnh DP thực tế.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#E8ECEB] text-xs font-medium text-[#646E78] dark:border-[#262B33] dark:text-[#8E98A4]">
                  <th className="py-2.5 pr-4">Thời gian</th>
                  <th className="py-2.5 pr-4">Thiết bị</th>
                  <th className="py-2.5 pr-4">Kênh</th>
                  <th className="py-2.5 pr-4">Payload DP</th>
                  <th className="py-2.5 text-right">Kết quả</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F1] dark:divide-[#232830]">
                {recentCommands.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#F9FAFA] dark:hover:bg-[#1D2127]">
                    <td className="py-2.5 pr-4 text-xs text-[#646E78] dark:text-[#8E98A4] tabular-nums whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleTimeString('vi-VN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-[#171A1D] dark:text-[#EEF0F2] whitespace-nowrap">
                      {entry.deviceName}
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-[#646E78] dark:text-[#8E98A4] whitespace-nowrap">
                      {entry.transport === 'tuya_cloud'
                        ? 'OpenAPI'
                        : entry.transport === 'tuya_qr'
                          ? 'Phiên QR'
                          : 'Cục bộ'}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-[#2C333C] dark:text-[#C5CCD4]">
                      {JSON.stringify(entry.commands)}
                    </td>
                    <td className="py-2.5 text-right text-xs font-medium whitespace-nowrap">
                      <span
                        className={
                          entry.ok
                            ? 'text-[#0E6B6E] dark:text-[#38B2AC]'
                            : 'text-[#B42318] dark:text-[#F97066]'
                        }
                      >
                        {entry.ok ? 'Thành công' : 'Lỗi'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
