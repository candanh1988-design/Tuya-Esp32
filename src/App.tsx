import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Cloud,
  Cpu,
  DoorOpen,
  Home,
  LayoutGrid,
  Menu,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DeviceCategory,
  HubState,
  SmartDevice,
  TuyaConnectionStatus,
  TuyaDpItem,
  TuyaRegionOption,
} from './types/smartHome';
import { api } from './lib/api';
import {
  CATEGORY_LABELS,
  formatTimeRelative,
  getSwitchDpCode,
} from './lib/deviceHelpers';
import { DeviceCard } from './components/DeviceCard';
import { DeviceControlDrawer } from './components/DeviceControlDrawer';
import { SceneIcon } from './components/DeviceIcon';
import { TuyaConnectView } from './components/TuyaConnectView';
import { Esp32StudioView } from './components/Esp32StudioView';
import {
  AddAutomationModal,
  AddDeviceModal,
  AddRoomModal,
  AddSceneModal,
} from './components/Modals';

type ViewId = 'overview' | 'devices' | 'rooms' | 'scenes' | 'automations' | 'esp32' | 'connect';

interface ToastState {
  message: string;
  tone: 'info' | 'error';
}

const NAV_ITEMS: { id: ViewId; label: string; icon: typeof Home }[] = [
  { id: 'overview', label: 'Tổng quan', icon: Home },
  { id: 'devices', label: 'Thiết bị', icon: LayoutGrid },
  { id: 'rooms', label: 'Phòng', icon: DoorOpen },
  { id: 'scenes', label: 'Kịch bản', icon: Sparkles },
  { id: 'automations', label: 'Tự động hóa', icon: CalendarClock },
  { id: 'esp32', label: 'ESP32-C3', icon: Cpu },
  { id: 'connect', label: 'Kết nối Tuya', icon: Cloud },
];

export default function App() {
  const [view, setView] = useState<ViewId>('overview');
  const [hub, setHub] = useState<HubState | null>(null);
  const [connection, setConnection] = useState<
    (TuyaConnectionStatus & { regions: TuyaRegionOption[] }) | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('tuya_home_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [runningSceneId, setRunningSceneId] = useState<string | null>(null);

  // Filters
  const [roomFilter, setRoomFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<DeviceCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [addDeviceOpen, setAddDeviceOpen] = useState(false);
  const [addDeviceMode, setAddDeviceMode] = useState<'local' | 'cloud'>('local');
  const [addRoomOpen, setAddRoomOpen] = useState(false);
  const [addSceneOpen, setAddSceneOpen] = useState(false);
  const [addAutoOpen, setAddAutoOpen] = useState(false);

  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      window.localStorage.setItem('tuya_home_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedDeviceId(null);
        setAddDeviceOpen(false);
        setAddRoomOpen(false);
        setAddSceneOpen(false);
        setAddAutoOpen(false);
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [stateData, statusData] = await Promise.all([
        api.getState(),
        api.getTuyaStatus(),
      ]);
      setHub(stateData);
      setConnection(statusData);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Không thể tải dữ liệu nhà thông minh.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  const roomNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const r of hub?.rooms ?? []) map[r.id] = r.name;
    return map;
  }, [hub?.rooms]);

  const selectedDevice = useMemo(
    () => hub?.devices.find((d) => d.id === selectedDeviceId) ?? null,
    [hub?.devices, selectedDeviceId]
  );

  const stats = useMemo(() => {
    const devices = hub?.devices ?? [];
    const controllable = devices.filter((d) => d.category !== 'sensor');
    const activeCount = controllable.filter((d) => d.isOn).length;
    const totalWatts = devices.reduce((sum, d) => sum + (d.powerWatts ?? 0), 0);
    const avgTempSource = devices.filter((d) => typeof d.currentTemp === 'number');
    const avgTemp =
      avgTempSource.length > 0
        ? avgTempSource.reduce((s, d) => s + (d.currentTemp ?? 0), 0) / avgTempSource.length
        : null;
    const cloudCount = devices.filter(
      (d) => d.source === 'tuya_cloud' || d.source === 'tuya_qr'
    ).length;
    return {
      totalDevices: devices.length,
      controllableCount: controllable.length,
      activeCount,
      totalWatts,
      avgTemp,
      cloudCount,
    };
  }, [hub?.devices]);

  const filteredDevices = useMemo(() => {
    const list = hub?.devices ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((d) => {
      if (roomFilter !== 'all' && d.roomId !== roomFilter) return false;
      if (categoryFilter !== 'all' && d.category !== categoryFilter) return false;
      if (q) {
        const roomLabel = (roomNameById[d.roomId] ?? '').toLowerCase();
        return (
          d.name.toLowerCase().includes(q) ||
          d.productName.toLowerCase().includes(q) ||
          d.id.toLowerCase().includes(q) ||
          roomLabel.includes(q)
        );
      }
      return true;
    });
  }, [hub?.devices, roomFilter, categoryFilter, searchQuery, roomNameById]);

  const handleSendCommands = async (deviceId: string, commands: TuyaDpItem[]) => {
    setBusyDeviceId(deviceId);
    try {
      const res = await api.sendCommands(deviceId, commands);
      setHub(res.state);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gửi lệnh thất bại.', 'error');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleToggleDevice = async (device: SmartDevice) => {
    const code = getSwitchDpCode(device);
    const nextVal = device.category === 'lock' ? !device.locked : !device.isOn;
    await handleSendCommands(device.id, [{ code, value: nextVal }]);
  };

  const handleUpdateDeviceMeta = async (
    deviceId: string,
    payload: { name?: string; roomId?: string }
  ) => {
    setBusyDeviceId(deviceId);
    try {
      const res = await api.updateDevice(deviceId, payload);
      setHub(res.state);
      showToast('Đã lưu thông tin thiết bị.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể cập nhật thiết bị.', 'error');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleRefreshDevice = async (deviceId: string) => {
    setBusyDeviceId(deviceId);
    try {
      const res = await api.refreshDevice(deviceId);
      setHub(res.state);
      showToast('Đã làm mới trạng thái thiết bị.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể làm mới trạng thái.', 'error');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleDeleteDevice = async (deviceId: string) => {
    setBusyDeviceId(deviceId);
    try {
      const res = await api.deleteDevice(deviceId);
      setHub(res.state);
      showToast('Đã gỡ thiết bị.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gỡ thiết bị.', 'error');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleSyncTuya = async (mode: 'auto' | 'openapi' | 'qr' = 'auto') => {
    setSyncing(true);
    try {
      const res = await api.syncTuya(hub?.rooms[0]?.id, mode);
      setHub(res.state);
      const label = res.transport === 'tuya_qr' ? 'phiên QR Tuya' : 'Tuya Cloud OpenAPI';
      showToast(`Đã đồng bộ ${res.syncedCount} thiết bị từ ${label}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Đồng bộ Tuya thất bại.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleRunScene = async (sceneId: string) => {
    setRunningSceneId(sceneId);
    try {
      const res = await api.runScene(sceneId);
      setHub(res.state);
      const sceneName = hub?.scenes.find((s) => s.id === sceneId)?.name ?? 'kịch bản';
      showToast(`Đã kích hoạt "${sceneName}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể chạy kịch bản.', 'error');
    } finally {
      setRunningSceneId(null);
    }
  };

  const handleNavigate = (nextView: ViewId) => {
    setView(nextView);
    setMobileNavOpen(false);
  };

  const currentNavLabel = NAV_ITEMS.find((item) => item.id === view)?.label ?? 'Tổng quan';

  const anyConnected = Boolean(connection?.configured || connection?.qrSession?.connected);

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="flex items-center justify-between px-2.5 pb-6 pt-1">
          <button
            type="button"
            onClick={() => handleNavigate('overview')}
            className="font-display text-lg font-bold tracking-tight text-[#171A1D] dark:text-[#EEF0F2] whitespace-nowrap shrink-0"
          >
            Tuya Home
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Đóng menu"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#646E78] hover:bg-[#F1F3F2] lg:hidden dark:text-[#8E98A4] dark:hover:bg-[#232830]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav aria-label="Điều hướng chính" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#E9F1F1] text-[#0E6B6E] dark:bg-[#1C2A2B] dark:text-[#38B2AC]'
                    : 'text-[#525B64] hover:bg-[#F2F4F3] hover:text-[#171A1D] dark:text-[#98A2AE] dark:hover:bg-[#1E2329] dark:hover:text-[#EEF0F2]'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 border-t border-[#ECEFED] pt-4 dark:border-[#22272F]">
        <button
          type="button"
          onClick={() => handleNavigate('connect')}
          className="w-full rounded-lg bg-[#F4F6F5] px-3 py-2.5 text-left transition-colors hover:bg-[#EAEFED] dark:bg-[#1B2026] dark:hover:bg-[#232A32]"
        >
          <p className="text-xs font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
            {connection?.qrSession?.connected && connection?.configured
              ? 'OpenAPI + QR đã kết nối'
              : connection?.qrSession?.connected
                ? 'Đã liên kết qua QR'
                : connection?.configured
                  ? 'Tuya Cloud đã kết nối'
                  : 'Chưa liên kết Tuya'}
          </p>
          <p className="mt-0.5 text-[11px] text-[#646E78] dark:text-[#8E98A4] tabular-nums">
            {anyConnected
              ? `${stats.cloudCount} thiết bị đồng bộ`
              : 'Nhấn để quét QR hoặc nối API'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setDarkMode((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-[#525B64] transition-colors hover:bg-[#F2F4F3] hover:text-[#171A1D] dark:text-[#98A2AE] dark:hover:bg-[#1E2329] dark:hover:text-[#EEF0F2]"
        >
          <span>{darkMode ? 'Chế độ tối' : 'Chế độ sáng'}</span>
          {darkMode ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F7F6] text-[#171A1D] dark:bg-[#101215] dark:text-[#EEF0F2]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[248px] lg:flex-col border-r border-[#E6E8E7] bg-white dark:border-[#22272F] dark:bg-[#14171B]">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/35 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            className="h-full w-[264px] border-r border-[#E6E8E7] bg-white shadow-xl dark:border-[#22272F] dark:bg-[#14171B]"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-h-screen w-full flex-1 flex-col lg:pl-[248px]">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-[#E6E8E7] bg-white/95 px-4 backdrop-blur-sm sm:px-8 dark:border-[#22272F] dark:bg-[#14171B]/95">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Mở menu điều hướng"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#525B64] hover:bg-[#F2F4F3] lg:hidden dark:text-[#98A2AE] dark:hover:bg-[#1E2329]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-[#646E78] dark:text-[#8E98A4] whitespace-nowrap">
                {hub?.homeName ?? 'Nhà thông minh'}
              </span>
              <span className="hidden sm:inline text-[#A0A8B0]" aria-hidden="true">
                /
              </span>
              <h1 className="font-display text-base font-semibold text-[#171A1D] dark:text-[#EEF0F2] truncate">
                {currentNavLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {anyConnected && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => handleSyncTuya('auto')}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[#DCE1DF] bg-white px-3.5 py-2 text-xs font-medium text-[#171A1D] transition-colors hover:bg-[#F4F6F5] disabled:opacity-50 dark:border-[#2C333C] dark:bg-[#181B20] dark:text-[#EEF0F2] dark:hover:bg-[#22272F] whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Đồng bộ
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setAddDeviceMode('local');
                setAddDeviceOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6B6E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0A5558] dark:bg-[#2CA5A8] dark:text-[#0E1315] dark:hover:bg-[#38B2AC] whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Thêm thiết bị
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {loading ? (
            <div className="space-y-6">
              <div className="h-56 animate-pulse rounded-2xl bg-[#EAECEB] dark:bg-[#1A1E24]" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-36 animate-pulse rounded-xl bg-[#EAECEB] dark:bg-[#1A1E24]"
                  />
                ))}
              </div>
            </div>
          ) : loadError || !hub ? (
            <div className="rounded-xl border border-[#E6E8E7] bg-white p-8 text-center dark:border-[#262B33] dark:bg-[#181B20]">
              <h2 className="font-display text-lg font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                Không thể tải dữ liệu
              </h2>
              <p className="mt-2 text-sm text-[#646E78] dark:text-[#8E98A4]">
                {loadError || 'Đã xảy ra lỗi khi kết nối máy chủ.'}
              </p>
              <button
                type="button"
                onClick={loadInitialData}
                className="mt-5 rounded-lg bg-[#0E6B6E] px-4 py-2 text-sm font-medium text-white hover:bg-[#0A5558]"
              >
                Thử lại
              </button>
            </div>
          ) : view === 'overview' ? (
            <div className="space-y-8">
              {/* Hero Architectural Banner */}
              <section className="relative overflow-hidden rounded-2xl border border-[#E4E7E6] bg-[#1E2427] dark:border-[#262B33]">
                <img
                  src="/src/assets/images/room_living_modern_1798571189296.jpg"
                  alt="Không gian phòng khách hiện đại"
                  referrerPolicy="no-referrer"
                  className="h-64 w-full object-cover sm:h-72"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/10" />
                <div className="absolute inset-x-0 bottom-0 flex flex-col gap-4 p-6 sm:flex-row sm:items-end sm:justify-between sm:p-8">
                  <div className="max-w-xl text-white">
                    <p className="text-xs font-medium text-white/80">
                      {connection?.qrSession?.connected && !connection?.configured
                        ? `Liên kết qua phiên QR · ${connection.qrSession.username}`
                        : connection?.configured
                          ? `Liên kết Tuya Cloud · ${connection.regionLabel}`
                          : 'Không gian thiết kế mẫu · Hỗ trợ cả quét QR và OpenAPI'}
                    </p>
                    <h2 className="mt-1.5 font-display text-2xl font-semibold leading-tight tracking-tight sm:text-3xl [text-wrap:balance]">
                      Điều khiển mọi thiết bị Tuya Smart trong một nơi
                    </h2>
                  </div>

                  {!anyConnected ? (
                    <button
                      type="button"
                      onClick={() => handleNavigate('connect')}
                      className="inline-flex w-fit items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-[#171A1D] transition-colors hover:bg-[#F2F4F3] whitespace-nowrap shrink-0"
                    >
                      <Cloud className="w-4 h-4 text-[#0E6B6E]" />
                      Kết nối bằng QR
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => handleSyncTuya('auto')}
                      className="inline-flex w-fit items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-[#171A1D] transition-colors hover:bg-[#F2F4F3] whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`w-4 h-4 text-[#0E6B6E] ${syncing ? 'animate-spin' : ''}`} />
                      Đồng bộ thiết bị
                    </button>
                  )}
                </div>
              </section>

              {/* Key Home Summary Strip (Flat hairline divider row) */}
              <section className="grid grid-cols-2 divide-y divide-[#ECEFED] rounded-xl border border-[#E6E8E7] bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-[#232830] dark:border-[#262B33] dark:bg-[#181B20]">
                <div className="p-5">
                  <p className="text-xs text-[#646E78] dark:text-[#8E98A4]">Thiết bị đang bật</p>
                  <p className="mt-1.5 font-display text-2xl font-semibold text-[#171A1D] dark:text-[#EEF0F2] tabular-nums">
                    {stats.activeCount}
                    <span className="ml-1 text-sm font-normal text-[#646E78] dark:text-[#8E98A4]">
                      / {stats.controllableCount}
                    </span>
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-[#646E78] dark:text-[#8E98A4]">Nhiệt độ trung bình</p>
                  <p className="mt-1.5 font-display text-2xl font-semibold text-[#171A1D] dark:text-[#EEF0F2] tabular-nums">
                    {stats.avgTemp !== null ? `${stats.avgTemp.toFixed(1)}°C` : '--'}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-[#646E78] dark:text-[#8E98A4]">Công suất ước tính</p>
                  <p className="mt-1.5 font-display text-2xl font-semibold text-[#171A1D] dark:text-[#EEF0F2] tabular-nums">
                    {stats.totalWatts.toFixed(0)}
                    <span className="ml-1 text-sm font-normal text-[#646E78] dark:text-[#8E98A4]">
                      W
                    </span>
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-[#646E78] dark:text-[#8E98A4]">Không gian phòng</p>
                  <p className="mt-1.5 font-display text-2xl font-semibold text-[#171A1D] dark:text-[#EEF0F2] tabular-nums">
                    {hub.rooms.length}
                    <span className="ml-1 text-sm font-normal text-[#646E78] dark:text-[#8E98A4]">
                      phòng
                    </span>
                  </p>
                </div>
              </section>

              {/* Quick One-Tap Scenes */}
              <section>
                <div className="mb-4 flex items-center justify-between gap-4">
                  <h2 className="font-display text-lg font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                    Kịch bản một chạm
                  </h2>
                  <button
                    type="button"
                    onClick={() => handleNavigate('scenes')}
                    className="text-xs font-medium text-[#0E6B6E] hover:underline dark:text-[#38B2AC] whitespace-nowrap"
                  >
                    Quản lý kịch bản
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {hub.scenes.slice(0, 4).map((scene) => (
                    <button
                      key={scene.id}
                      type="button"
                      disabled={runningSceneId === scene.id}
                      onClick={() => handleRunScene(scene.id)}
                      className="flex items-start gap-3.5 rounded-xl border border-[#E6E8E7] bg-white p-4 text-left transition-colors hover:border-[#0E6B6E]/50 hover:bg-[#FAFBFB] disabled:opacity-60 dark:border-[#262B33] dark:bg-[#181B20] dark:hover:border-[#38B2AC]/50 dark:hover:bg-[#1D2228]"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#EBF3F3] text-[#0E6B6E] dark:bg-[#1B2B2C] dark:text-[#38B2AC]">
                        <SceneIcon icon={scene.icon} className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#171A1D] dark:text-[#EEF0F2] truncate">
                          {scene.name}
                        </p>
                        <p className="mt-0.5 text-xs text-[#646E78] dark:text-[#8E98A4] tabular-nums">
                          {scene.actions.length} thao tác ·{' '}
                          {runningSceneId === scene.id
                            ? 'Đang chạy...'
                            : scene.lastRunAt
                              ? formatTimeRelative(scene.lastRunAt)
                              : 'Chạm để chạy'}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Rooms Preview */}
              <section>
                <div className="mb-4 flex items-center justify-between gap-4">
                  <h2 className="font-display text-lg font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                    Các phòng trong nhà
                  </h2>
                  <button
                    type="button"
                    onClick={() => handleNavigate('rooms')}
                    className="text-xs font-medium text-[#0E6B6E] hover:underline dark:text-[#38B2AC] whitespace-nowrap"
                  >
                    Xem tất cả
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {hub.rooms.slice(0, 4).map((room) => {
                    const roomDevices = hub.devices.filter((d) => d.roomId === room.id);
                    const onCount = roomDevices.filter((d) => d.category !== 'sensor' && d.isOn).length;
                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() => {
                          setRoomFilter(room.id);
                          setCategoryFilter('all');
                          setView('devices');
                        }}
                        className="group overflow-hidden rounded-xl border border-[#E6E8E7] bg-white text-left transition-colors hover:border-[#C5CECC] dark:border-[#262B33] dark:bg-[#181B20] dark:hover:border-[#38414C]"
                      >
                        <div className="relative h-32 w-full overflow-hidden bg-[#EAECEB] dark:bg-[#20252C]">
                          {room.imageUrl ? (
                            <img
                              src={room.imageUrl}
                              alt={room.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#8E98A4]">
                              <DoorOpen className="w-7 h-7" />
                            </div>
                          )}
                        </div>
                        <div className="p-4">
                          <h3 className="font-display text-sm font-semibold text-[#171A1D] dark:text-[#EEF0F2] truncate">
                            {room.name}
                          </h3>
                          <p className="mt-1 text-xs text-[#646E78] dark:text-[#8E98A4] tabular-nums">
                            {onCount} đang bật · {roomDevices.length} thiết bị
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Priority Devices Grid */}
              <section>
                <div className="mb-4 flex items-center justify-between gap-4">
                  <h2 className="font-display text-lg font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                    Điều khiển nhanh
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setRoomFilter('all');
                      setView('devices');
                    }}
                    className="text-xs font-medium text-[#0E6B6E] hover:underline dark:text-[#38B2AC] whitespace-nowrap"
                  >
                    Tất cả {hub.devices.length} thiết bị
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {hub.devices.slice(0, 8).map((device) => (
                    <DeviceCard
                      key={device.id}
                      device={device}
                      roomName={roomNameById[device.roomId] ?? 'Khác'}
                      busy={busyDeviceId === device.id}
                      onToggle={handleToggleDevice}
                      onOpenDetail={(d) => setSelectedDeviceId(d.id)}
                    />
                  ))}
                </div>
              </section>
            </div>
          ) : view === 'devices' ? (
            <div className="space-y-6">
              {/* Filter Toolbar */}
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-[#EAECEB] p-1 dark:bg-[#1B2026]">
                  <button
                    type="button"
                    onClick={() => setRoomFilter('all')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      roomFilter === 'all'
                        ? 'bg-white text-[#171A1D] shadow-sm dark:bg-[#2A313B] dark:text-[#EEF0F2]'
                        : 'text-[#646E78] hover:text-[#171A1D] dark:text-[#8E98A4] dark:hover:text-[#EEF0F2]'
                    }`}
                  >
                    Tất cả ({hub.devices.length})
                  </button>
                  {hub.rooms.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setRoomFilter(r.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        roomFilter === r.id
                          ? 'bg-white text-[#171A1D] shadow-sm dark:bg-[#2A313B] dark:text-[#EEF0F2]'
                          : 'text-[#646E78] hover:text-[#171A1D] dark:text-[#8E98A4] dark:hover:text-[#EEF0F2]'
                      }`}
                    >
                      {r.name}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2.5">
                  <div className="relative flex-1 md:w-56">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7E8790]" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Tìm thiết bị, ID..."
                      className="w-full rounded-lg border border-[#DCE1DF] bg-white py-2 pl-9 pr-3 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#181B20] dark:text-[#EEF0F2]"
                    />
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value as DeviceCategory | 'all')}
                    aria-label="Lọc theo loại thiết bị"
                    className="rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#181B20] dark:text-[#EEF0F2]"
                  >
                    <option value="all">Mọi loại</option>
                    {(Object.keys(CATEGORY_LABELS) as DeviceCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {filteredDevices.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D3D8D6] bg-white p-10 text-center dark:border-[#2E3540] dark:bg-[#181B20]">
                  <p className="text-sm font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                    Không tìm thấy thiết bị phù hợp
                  </p>
                  <p className="mt-1 text-xs text-[#646E78] dark:text-[#8E98A4]">
                    Thử đổi bộ lọc phòng hoặc thêm thiết bị Tuya mới.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setRoomFilter('all');
                      setCategoryFilter('all');
                      setSearchQuery('');
                    }}
                    className="mt-4 rounded-lg border border-[#DCE1DF] px-3.5 py-2 text-xs font-medium text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:text-[#EEF0F2] dark:hover:bg-[#22272F]"
                  >
                    Xóa bộ lọc
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {filteredDevices.map((device) => (
                    <DeviceCard
                      key={device.id}
                      device={device}
                      roomName={roomNameById[device.roomId] ?? 'Khác'}
                      busy={busyDeviceId === device.id}
                      onToggle={handleToggleDevice}
                      onOpenDetail={(d) => setSelectedDeviceId(d.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : view === 'rooms' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-[#646E78] dark:text-[#8E98A4]">
                  Sắp xếp thiết bị Tuya theo từng khu vực để bật tắt tập trung dễ dàng.
                </p>
                <button
                  type="button"
                  onClick={() => setAddRoomOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE1DF] bg-white px-4 py-2 text-xs font-semibold text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:bg-[#181B20] dark:text-[#EEF0F2] dark:hover:bg-[#22272F] whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Thêm phòng
                </button>
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {hub.rooms.map((room) => {
                  const roomDevices = hub.devices.filter((d) => d.roomId === room.id);
                  const activeCount = roomDevices.filter((d) => d.category !== 'sensor' && d.isOn).length;
                  return (
                    <div
                      key={room.id}
                      className="overflow-hidden rounded-xl border border-[#E6E8E7] bg-white dark:border-[#262B33] dark:bg-[#181B20]"
                    >
                      <div className="relative h-44 w-full bg-[#EAECEB] dark:bg-[#20252C]">
                        {room.imageUrl ? (
                          <img
                            src={room.imageUrl}
                            alt={room.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#8E98A4]">
                            <DoorOpen className="w-10 h-10" />
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />
                        <div className="absolute bottom-4 left-5 right-5 flex items-end justify-between text-white">
                          <div>
                            <h3 className="font-display text-lg font-semibold">{room.name}</h3>
                            <p className="text-xs text-white/80">
                              {room.floor} · {activeCount}/{roomDevices.length} đang bật
                            </p>
                          </div>
                          {hub.rooms.length > 1 && (
                            <button
                              type="button"
                              aria-label={`Xóa phòng ${room.name}`}
                              onClick={async () => {
                                try {
                                  const res = await api.deleteRoom(room.id);
                                  setHub(res.state);
                                  showToast(`Đã xóa phòng ${room.name}.`);
                                } catch (err) {
                                  showToast(
                                    err instanceof Error ? err.message : 'Không thể xóa phòng.',
                                    'error'
                                  );
                                }
                              }}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/35 text-white hover:bg-black/55"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-4 p-5">
                        <p className="text-sm text-[#646E78] dark:text-[#8E98A4] truncate">
                          {room.description}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setRoomFilter(room.id);
                            setCategoryFilter('all');
                            setView('devices');
                          }}
                          className="text-xs font-semibold text-[#0E6B6E] hover:underline dark:text-[#38B2AC] whitespace-nowrap shrink-0"
                        >
                          Mở thiết bị
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : view === 'scenes' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-[#646E78] dark:text-[#8E98A4]">
                  Kết hợp nhiều lệnh Tuya DP thành một nút chạm nhanh cho thói quen hàng ngày.
                </p>
                <button
                  type="button"
                  onClick={() => setAddSceneOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE1DF] bg-white px-4 py-2 text-xs font-semibold text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:bg-[#181B20] dark:text-[#EEF0F2] dark:hover:bg-[#22272F] whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Tạo kịch bản
                </button>
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {hub.scenes.map((scene) => (
                  <div
                    key={scene.id}
                    className="flex flex-col justify-between rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-center gap-3.5">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EBF3F3] text-[#0E6B6E] dark:bg-[#1B2B2C] dark:text-[#38B2AC]">
                            <SceneIcon icon={scene.icon} className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="font-display text-base font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                              {scene.name}
                            </h3>
                            <p className="mt-0.5 text-xs text-[#646E78] dark:text-[#8E98A4]">
                              {scene.lastRunAt
                                ? `Chạy gần nhất: ${formatTimeRelative(scene.lastRunAt)}`
                                : `${scene.actions.length} hành động`}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          aria-label={`Xóa kịch bản ${scene.name}`}
                          onClick={async () => {
                            try {
                              const res = await api.deleteScene(scene.id);
                              setHub(res.state);
                              showToast(`Đã xóa kịch bản "${scene.name}".`);
                            } catch (err) {
                              showToast(
                                err instanceof Error ? err.message : 'Không thể xóa kịch bản.',
                                'error'
                              );
                            }
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#7E8790] hover:bg-[#F2F4F3] hover:text-[#B42318] dark:hover:bg-[#232830]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <p className="mt-3 text-sm text-[#646E78] dark:text-[#8E98A4]">
                        {scene.description}
                      </p>

                      <ul className="mt-4 divide-y divide-[#F0F2F1] border-t border-[#F0F2F1] text-xs text-[#4C5660] dark:divide-[#232830] dark:border-[#232830] dark:text-[#A4B0BC]">
                        {scene.actions.map((act, idx) => (
                          <li key={`${scene.id}-${idx}`} className="py-2">
                            {act.summary}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-5 pt-2">
                      <button
                        type="button"
                        disabled={runningSceneId === scene.id}
                        onClick={() => handleRunScene(scene.id)}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#0E6B6E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0A5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315]"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {runningSceneId === scene.id ? 'Đang kích hoạt...' : 'Chạy kịch bản'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : view === 'automations' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-[#646E78] dark:text-[#8E98A4]">
                  Lên lịch bật/tắt tự động theo giờ và các ngày trong tuần.
                </p>
                <button
                  type="button"
                  onClick={() => setAddAutoOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE1DF] bg-white px-4 py-2 text-xs font-semibold text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:bg-[#181B20] dark:text-[#EEF0F2] dark:hover:bg-[#22272F] whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Thêm lịch hẹn
                </button>
              </div>

              <div className="divide-y divide-[#ECEFED] rounded-xl border border-[#E6E8E7] bg-white dark:divide-[#232830] dark:border-[#262B33] dark:bg-[#181B20]">
                {hub.automations.length === 0 ? (
                  <div className="p-10 text-center text-sm text-[#646E78] dark:text-[#8E98A4]">
                    Chưa có lịch hẹn tự động nào.
                  </div>
                ) : (
                  hub.automations.map((auto) => (
                    <div
                      key={auto.id}
                      className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-3">
                          <span className="font-mono text-base font-medium text-[#0E6B6E] dark:text-[#38B2AC] tabular-nums">
                            {auto.time ?? '--:--'}
                          </span>
                          <h3 className="font-display text-sm font-semibold text-[#171A1D] dark:text-[#EEF0F2] truncate">
                            {auto.name}
                          </h3>
                        </div>
                        <p className="mt-1 text-xs text-[#646E78] dark:text-[#8E98A4]">
                          {auto.conditionText} · {auto.actionSummary}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={auto.enabled}
                          aria-label={auto.enabled ? `Tắt ${auto.name}` : `Bật ${auto.name}`}
                          onClick={async () => {
                            try {
                              const res = await api.toggleAutomation(auto.id, !auto.enabled);
                              setHub(res.state);
                            } catch (err) {
                              showToast(
                                err instanceof Error ? err.message : 'Không thể cập nhật lịch.',
                                'error'
                              );
                            }
                          }}
                          className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-150 ${
                            auto.enabled
                              ? 'bg-[#0E6B6E] dark:bg-[#2CA5A8]'
                              : 'bg-[#D6DADC] dark:bg-[#2E3540]'
                          }`}
                        >
                          <span
                            className={`inline-block h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                              auto.enabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>

                        <button
                          type="button"
                          aria-label={`Xóa lịch ${auto.name}`}
                          onClick={async () => {
                            try {
                              const res = await api.deleteAutomation(auto.id);
                              setHub(res.state);
                              showToast(`Đã xóa "${auto.name}".`);
                            } catch (err) {
                              showToast(
                                err instanceof Error ? err.message : 'Không thể xóa lịch.',
                                'error'
                              );
                            }
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#7E8790] hover:bg-[#F2F4F3] hover:text-[#B42318] dark:hover:bg-[#232830]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : view === 'esp32' ? (
            <Esp32StudioView
              rooms={hub.rooms}
              onRegisterDevice={async (payload) => {
                try {
                  const res = await api.addDevice(payload);
                  setHub(res.state);
                  showToast(`Đã thêm "${res.device.name}" vào danh sách thiết bị.`);
                  setView('devices');
                } catch (err) {
                  showToast(
                    err instanceof Error ? err.message : 'Không thể thêm thiết bị ESP32-C3.',
                    'error'
                  );
                }
              }}
            />
          ) : (
            <TuyaConnectView
              connection={connection}
              lastSyncedAt={hub.lastSyncedAt}
              recentCommands={hub.recentCommands}
              syncing={syncing}
              onSync={handleSyncTuya}
              onQrSessionChange={(qrSession) => {
                setConnection((prev) => (prev ? { ...prev, qrSession } : prev));
                if (qrSession.connected) {
                  showToast('Đã đăng nhập Tuya bằng QR thành công!');
                } else {
                  showToast('Đã ngắt phiên đăng nhập QR.');
                }
              }}
              onOpenAddById={() => {
                setAddDeviceMode('cloud');
                setAddDeviceOpen(true);
              }}
              onResetDemo={async () => {
                try {
                  const fresh = await api.resetDemoState();
                  setHub(fresh);
                  showToast('Đã khôi phục dữ liệu mẫu ban đầu.');
                } catch (err) {
                  showToast(
                    err instanceof Error ? err.message : 'Không thể khôi phục dữ liệu.',
                    'error'
                  );
                }
              }}
            />
          )}
        </main>
      </div>

      {/* Slide-over Device Control Drawer */}
      <DeviceControlDrawer
        device={selectedDevice}
        rooms={hub?.rooms ?? []}
        busy={Boolean(selectedDevice && busyDeviceId === selectedDevice.id)}
        onClose={() => setSelectedDeviceId(null)}
        onSendCommands={handleSendCommands}
        onUpdateMeta={handleUpdateDeviceMeta}
        onRefresh={handleRefreshDevice}
        onDelete={handleDeleteDevice}
      />

      {/* Modals */}
      {addDeviceOpen && hub && (
        <AddDeviceModal
          rooms={hub.rooms}
          defaultRoomId={roomFilter !== 'all' ? roomFilter : hub.rooms[0]?.id}
          cloudConfigured={Boolean(connection?.configured)}
          initialMode={addDeviceMode}
          onClose={() => setAddDeviceOpen(false)}
          onSubmit={async (payload) => {
            const res = await api.addDevice(payload);
            setHub(res.state);
            showToast(`Đã thêm "${res.device.name}".`);
          }}
        />
      )}

      {addRoomOpen && (
        <AddRoomModal
          onClose={() => setAddRoomOpen(false)}
          onSubmit={async (payload) => {
            const res = await api.addRoom(payload);
            setHub(res.state);
            showToast(`Đã tạo phòng "${payload.name}".`);
          }}
        />
      )}

      {addSceneOpen && hub && (
        <AddSceneModal
          devices={hub.devices}
          onClose={() => setAddSceneOpen(false)}
          onSubmit={async (payload) => {
            const res = await api.addScene(payload);
            setHub(res.state);
            showToast(`Đã tạo kịch bản "${payload.name}".`);
          }}
        />
      )}

      {addAutoOpen && hub && (
        <AddAutomationModal
          scenes={hub.scenes}
          onClose={() => setAddAutoOpen(false)}
          onSubmit={async (payload) => {
            const res = await api.addAutomation(payload);
            setHub(res.state);
            showToast(`Đã thêm lịch "${payload.name}".`);
          }}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${
            toast.tone === 'error'
              ? 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318] dark:border-[#7A271A] dark:bg-[#2A1513] dark:text-[#FDA29B]'
              : 'border-[#DCE1DF] bg-white text-[#171A1D] dark:border-[#2E3540] dark:bg-[#1C2026] dark:text-[#EEF0F2]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
