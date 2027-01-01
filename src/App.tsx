import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  ArrowLeft,
  BedDouble,
  ChefHat,
  Cpu,
  DoorOpen,
  Home,
  Laptop,
  LogOut,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Sofa,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import type {
  HubState,
  Room,
  SmartDevice,
  TuyaConnectionStatus,
  TuyaDpItem,
  TuyaRegionOption,
} from './types/smartHome';
import { auth } from './firebase';
import { api } from './lib/api';
import {
  clearUserWorkspaceInFirestore,
  deleteAutomationFromFirestore,
  deleteDeviceFromFirestore,
  deleteRoomFromFirestore,
  deleteSceneFromFirestore,
  ensureUserWorkspace,
  loadUserSmartHome,
  saveChannelLabelToFirestore,
  syncDevicesToFirestore,
  upsertAutomationToFirestore,
  upsertDeviceToFirestore,
  upsertRoomToFirestore,
  upsertSceneToFirestore,
} from './lib/userFirestore';
import { formatTimeRelative, getSwitchDpCode } from './lib/deviceHelpers';
import { AuthGate } from './components/AuthGate';
import { DeviceCard } from './components/DeviceCard';
import { DeviceControlDrawer } from './components/DeviceControlDrawer';
import {
  extractSwitchChannels,
  TactileSwitchTile,
} from './components/DualSwitchTiles';
import { SceneIcon } from './components/DeviceIcon';
import { TuyaConnectView } from './components/TuyaConnectView';
import { Esp32StudioView } from './components/Esp32StudioView';
import {
  AddAutomationModal,
  AddDeviceModal,
  AddRoomModal,
  AddSceneModal,
} from './components/Modals';

type ViewId = 'home' | 'esp32' | 'settings';
type SettingsTab = 'connect' | 'scenes' | 'automations' | 'rooms';

interface ToastState {
  message: string;
  tone: 'info' | 'error';
}

const FALLBACK_HERO_IMG = '/src/assets/images/room_living_modern_1798571189296.jpg';
const SYSTEM_TITLE = 'MÁY TÍNH MŨI NÉ - HỆ THỐNG ĐIỀU KHIỂN NHÀ THÔNG MINH';
const SYSTEM_LOGO_URL = '/assets/aistudio/logo_b2a870c0.jpg';

function shortenRoomLabel(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('khách')) return 'Khách';
  if (lower.includes('ngủ')) return 'Ngủ';
  if (lower.includes('bếp')) return 'Bếp';
  if (lower.includes('làm việc')) return 'Làm việc';
  if (lower.includes('vườn')) return 'Vườn';
  return name.length > 10 ? name.slice(0, 10) : name;
}

function getRoomIcon(room: Room) {
  const lower = room.name.toLowerCase();
  if (lower.includes('khách')) return Sofa;
  if (lower.includes('ngủ')) return BedDouble;
  if (lower.includes('bếp')) return ChefHat;
  if (lower.includes('làm việc')) return Laptop;
  return DoorOpen;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [view, setView] = useState<ViewId>('home');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('connect');
  const [hub, setHub] = useState<HubState | null>(null);
  const [connection, setConnection] = useState<
    (TuyaConnectionStatus & { regions: TuyaRegionOption[] }) | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('tuya_home_theme');
      if (saved === 'light') return false;
      if (saved === 'dark') return true;
      return true;
    } catch {
      return true;
    }
  });

  const [channelLabels, setChannelLabels] = useState<Record<string, string>>({});

  const [selectedRoomId, setSelectedRoomId] = useState<string>('all');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [busyCommandKey, setBusyCommandKey] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [runningSceneId, setRunningSceneId] = useState<string | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());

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
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setHub(null);
        setConnection(null);
        setChannelLabels({});
        setSelectedRoomId('all');
        setSelectedDeviceId(null);
        setView('home');
        setLoading(false);
      }
    });
    return unsubscribe;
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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadInitialData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError(null);
    try {
      await ensureUserWorkspace(user);
      const fsData = await loadUserSmartHome(user.uid);
      const [serverResult, statusResult] = await Promise.allSettled([
        api.getState(),
        api.getTuyaStatus(),
      ]);

      const serverState = serverResult.status === 'fulfilled' ? serverResult.value : null;
      const statusData: TuyaConnectionStatus & { regions: TuyaRegionOption[] } =
        statusResult.status === 'fulfilled'
          ? statusResult.value
          : {
              configured: false,
              hasUid: false,
              region: 'sg',
              regionLabel: 'Singapore (Cục bộ)',
              endpointHost: '',
              accessIdMasked: null,
              qrSession: {
                connected: false,
                username: null,
                endpointHost: null,
                connectedAt: null,
                expiresAtMs: null,
              },
              regions: [],
            };

      const fsHasData =
        fsData.state.rooms.length > 0 ||
        fsData.state.devices.length > 0 ||
        fsData.state.scenes.length > 0 ||
        fsData.state.automations.length > 0;

      if (serverState) {
        if (fsHasData) {
          const hydrated = await api.hydrateState(fsData.state).catch(() => fsData.state);
          setHub(hydrated);
        } else {
          setHub(serverState);
        }
      } else {
        setHub(fsData.state);
        showToast('Máy chủ API chưa trực tuyến — đang dùng dữ liệu Firestore.', 'info');
      }
      setChannelLabels(fsData.channelLabels);
      setConnection(statusData);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Không thể tải dữ liệu nhà thông minh.'
      );
    } finally {
      setLoading(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    if (authReady && user) {
      void loadInitialData();
    }
  }, [authReady, user, loadInitialData]);

  const roomById = useMemo(() => {
    const map: Record<string, Room> = {};
    for (const r of hub?.rooms ?? []) map[r.id] = r;
    return map;
  }, [hub?.rooms]);

  const selectedRoom = selectedRoomId === 'all' ? null : roomById[selectedRoomId] ?? null;

  const selectedDevice = useMemo(
    () => hub?.devices.find((d) => d.id === selectedDeviceId) ?? null,
    [hub?.devices, selectedDeviceId]
  );

  const devicesInScope = useMemo(() => {
    const list = hub?.devices ?? [];
    if (selectedRoomId === 'all') return list;
    return list.filter((d) => d.roomId === selectedRoomId);
  }, [hub?.devices, selectedRoomId]);

  // Primary 2-channel / wall switch devices
  const primaryChannels = useMemo(() => {
    const switches = devicesInScope.filter((d) => d.category === 'switch');
    return switches.flatMap((sw) => extractSwitchChannels(sw));
  }, [devicesInScope]);

  const primaryDeviceIds = useMemo(
    () => new Set(primaryChannels.map((ch) => ch.device.id)),
    [primaryChannels]
  );

  const secondaryDevices = useMemo(
    () => devicesInScope.filter((d) => !primaryDeviceIds.has(d.id)),
    [devicesInScope, primaryDeviceIds]
  );

  const qrDevicesCount = useMemo(
    () => (hub?.devices ?? []).filter((d) => d.source === 'tuya_qr').length,
    [hub?.devices]
  );

  const anyConnected = Boolean(connection?.configured || connection?.qrSession?.connected);

  const handleSendCommands = async (
    deviceId: string,
    commands: TuyaDpItem[],
    channelKey?: string
  ) => {
    if (channelKey) {
      setBusyCommandKey(channelKey);
    } else {
      setBusyDeviceId(deviceId);
    }
    try {
      const res = await api.sendCommands(deviceId, commands);
      setHub(res.state);
      if (user && res.device) {
        void upsertDeviceToFirestore(user.uid, res.device);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gửi lệnh thất bại.', 'error');
    } finally {
      if (channelKey) {
        setBusyCommandKey((prev) => (prev === channelKey ? null : prev));
      } else {
        setBusyDeviceId((prev) => (prev === deviceId ? null : prev));
      }
    }
  };

  const handleRenameChannel = (channelKey: string, nextLabel: string) => {
    setChannelLabels((prev) => ({ ...prev, [channelKey]: nextLabel }));
    if (user) {
      void saveChannelLabelToFirestore(user.uid, channelKey, nextLabel);
    }
    showToast(`Đã đổi tên thành "${nextLabel}".`);
  };

  const handleUpdateDeviceMeta = async (
    deviceId: string,
    payload: { name?: string; roomId?: string }
  ) => {
    setBusyDeviceId(deviceId);
    try {
      const res = await api.updateDevice(deviceId, payload);
      setHub(res.state);
      if (user && res.device) {
        await upsertDeviceToFirestore(user.uid, res.device);
      }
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
      if (user && res.device) {
        await upsertDeviceToFirestore(user.uid, res.device);
      }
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
      if (user) {
        await deleteDeviceFromFirestore(user.uid, deviceId);
      }
      showToast('Đã gỡ thiết bị.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gỡ thiết bị.', 'error');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleSyncTuya = async (
    mode: 'auto' | 'openapi' | 'qr' = 'auto'
  ): Promise<{ syncedCount: number; error?: string }> => {
    setSyncing(true);
    try {
      const res = await api.syncTuya(hub?.rooms[0]?.id, mode);
      setHub(res.state);
      if (user) {
        await syncDevicesToFirestore(user.uid, res.state.devices, res.state.lastSyncedAt);
      }
      const label = res.transport === 'tuya_qr' ? 'phiên QR Tuya' : 'Tuya Cloud OpenAPI';
      if (res.syncedCount === 0) {
        showToast(`Đã kết nối ${label} nhưng chưa tìm thấy thiết bị nào.`, 'error');
      } else {
        showToast(`Đã đồng bộ ${res.syncedCount} thiết bị từ ${label}.`);
      }
      return { syncedCount: res.syncedCount };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Đồng bộ Tuya thất bại.';
      showToast(msg, 'error');
      return { syncedCount: 0, error: msg };
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleCardDevice = (device: SmartDevice) => {
    if (device.category === 'curtain') {
      const nextPos = (device.position ?? 0) > 0 ? 0 : 100;
      void handleSendCommands(device.id, [{ code: 'percent_control', value: nextPos }]);
      return;
    }
    const code = getSwitchDpCode(device);
    const nextVal = device.category === 'lock' ? !(device.locked ?? true) : !device.isOn;
    void handleSendCommands(device.id, [{ code, value: nextVal }]);
  };

  const handleRunScene = async (sceneId: string) => {
    setRunningSceneId(sceneId);
    try {
      const res = await api.runScene(sceneId);
      setHub(res.state);
      if (user) {
        const ranScene = res.state.scenes.find((s) => s.id === sceneId);
        if (ranScene) {
          void upsertSceneToFirestore(user.uid, ranScene, false);
        }
        void syncDevicesToFirestore(user.uid, res.state.devices, res.state.lastSyncedAt);
      }
      const sceneName = hub?.scenes.find((s) => s.id === sceneId)?.name ?? 'kịch bản';
      showToast(`Đã kích hoạt "${sceneName}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể chạy kịch bản.', 'error');
    } finally {
      setRunningSceneId(null);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      showToast('Đã đăng xuất tài khoản Google.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể đăng xuất.', 'error');
    }
  };

  const totalDevicesCount = hub?.devices.length ?? 0;
  const connectionSummary = connection?.qrSession?.connected && connection?.configured
    ? `Đã kết nối · OpenAPI + QR${totalDevicesCount > 0 ? ` · ${totalDevicesCount} thiết bị` : ''}`
    : connection?.qrSession?.connected
      ? `Đã kết nối QR · ${connection.qrSession.username}${totalDevicesCount > 0 ? ` · ${totalDevicesCount} thiết bị` : ''}`
      : connection?.configured
        ? `Đã kết nối · ${connection.regionLabel}${totalDevicesCount > 0 ? ` · ${totalDevicesCount} thiết bị` : ''}`
        : `Chế độ cục bộ${totalDevicesCount > 0 ? ` · ${totalDevicesCount} thiết bị` : ''}`;

  const heroImageUrl = selectedRoom?.imageUrl || FALLBACK_HERO_IMG;

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F5F8] dark:bg-[#0A0D12]">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#0E6B6E] border-t-transparent dark:border-[#38B2AC]" />
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#F3F5F8] text-slate-900 transition-colors duration-200 dark:bg-[#0A0D12] dark:text-[#F8FAFC]">
      {/* Subtle Ambient Top Wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] bg-gradient-to-b from-amber-500/[0.06] via-transparent to-transparent dark:from-amber-400/[0.06]"
      />

      <div className="relative mx-auto flex min-h-screen w-full max-w-[1060px] flex-col px-3.5 pb-[calc(5.25rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pb-14 sm:pt-7">
        {/* Clean Single-Row Header */}
        <header className="flex flex-nowrap items-center justify-between gap-3 pb-5 sm:pb-6">
          <div className="flex flex-1 items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setView('home')}
              aria-label={SYSTEM_TITLE}
              className="relative flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl sm:rounded-2xl border border-sky-500/30 bg-[#05184D] shadow-sm transition-transform duration-150 hover:scale-[1.04] active:scale-95 dark:border-sky-400/35"
            >
              <img
                src={SYSTEM_LOGO_URL}
                alt="Logo Máy Tính Mũi Né"
                className="h-full w-full scale-[1.64] object-cover select-none pointer-events-none"
              />
            </button>
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setView('home')}
                aria-label={SYSTEM_TITLE}
                className="block max-w-full text-left leading-tight"
              >
                <span className="block lg:inline font-display text-[12px] sm:text-[13px] lg:text-[13.5px] font-bold tracking-tight text-slate-900 dark:text-white lg:whitespace-nowrap">
                  MÁY TÍNH MŨI NÉ
                </span>
                <span className="hidden lg:inline mx-1.5 text-sky-500 dark:text-sky-400 font-bold">
                  -
                </span>
                <span className="block lg:inline font-display text-[9.5px] sm:text-[10px] lg:text-[13.5px] font-semibold lg:font-bold tracking-tight text-slate-700 lg:text-slate-900 dark:text-slate-200 dark:lg:text-white lg:whitespace-nowrap">
                  HỆ THỐNG ĐIỀU KHIỂN NHÀ THÔNG MINH
                </span>
              </button>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
                <span
                  className={`h-1.5 w-1.5 sm:h-2 sm:w-2 shrink-0 rounded-full ${
                    anyConnected
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : 'bg-amber-500/90 dark:bg-amber-400/90'
                  }`}
                />
                <span className="truncate">{connectionSummary}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {view !== 'home' && (
              <button
                type="button"
                onClick={() => setView('home')}
                className="hidden sm:inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/10"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Bảng nút</span>
              </button>
            )}

            {anyConnected && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => handleSyncTuya('auto')}
                aria-label="Đồng bộ thiết bị Tuya"
                className="inline-flex sm:hidden h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors active:scale-95 disabled:opacity-50 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200"
              >
                <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setView('settings');
                setSettingsTab('scenes');
              }}
              className={`hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                view === 'settings' && settingsTab === 'scenes'
                  ? 'border-amber-500/45 bg-amber-500/12 text-amber-800 dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-200'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/10'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span>Kịch bản</span>
            </button>

            <button
              type="button"
              onClick={() => setView('esp32')}
              className={`hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                view === 'esp32'
                  ? 'border-sky-500/45 bg-sky-500/12 text-sky-700 dark:border-sky-400/50 dark:bg-sky-400/15 dark:text-sky-300'
                  : 'border-sky-200 bg-sky-50/80 text-sky-700 hover:bg-sky-100/80 dark:border-sky-400/25 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-900/50'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>ESP32-C3</span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={darkMode ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              title={darkMode ? 'Giao diện sáng (Light)' : 'Giao diện tối (Dark)'}
              className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-amber-200/90 bg-white sm:px-3 text-xs font-semibold text-amber-700 shadow-xs transition-colors hover:bg-amber-50 active:scale-95 dark:border-white/12 dark:bg-white/[0.05] dark:text-amber-300 dark:hover:bg-white/10"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{darkMode ? 'Light' : 'Dark'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setView('settings');
                setSettingsTab('connect');
              }}
              className={`hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                view === 'settings' && settingsTab !== 'scenes'
                  ? 'border-amber-500/45 bg-amber-500/12 text-amber-800 dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-200'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/10'
              }`}
            >
              <Settings className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span>Cấu hình</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              title={`Đăng xuất (${user.email || user.displayName || 'Google'})`}
              aria-label="Đăng xuất Google"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 sm:px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-rose-50 hover:text-rose-700 active:scale-95 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Tài khoản'}
                  referrerPolicy="no-referrer"
                  className="h-5 w-5 rounded-full object-cover"
                />
              ) : null}
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Đăng xuất</span>
            </button>
          </div>
        </header>

        {/* Main View Router */}
        <main className="flex-1">
          {loading ? (
            <div className="space-y-6">
              <div className="flex items-center gap-4">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div
                    key={n}
                    className="h-14 w-14 animate-pulse rounded-full bg-slate-200/80 dark:bg-white/[0.06]"
                  />
                ))}
              </div>
              <div className="h-[340px] animate-pulse rounded-[28px] bg-slate-200/80 dark:bg-white/[0.06]" />
            </div>
          ) : loadError || !hub ? (
            <div className="rounded-[24px] border border-slate-200 bg-white p-8 text-center dark:border-white/10 dark:bg-[#12161D]">
              <h2 className="font-display text-lg font-semibold">Không thể tải dữ liệu</h2>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                {loadError || 'Đã xảy ra lỗi khi kết nối máy chủ.'}
              </p>
              <button
                type="button"
                onClick={loadInitialData}
                className="mt-5 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400"
              >
                Thử lại
              </button>
            </div>
          ) : view === 'home' ? (
            <div className="space-y-5 sm:space-y-7">
              {/* Circular Room Selector Row (compact & smooth snap on mobile) */}
              <nav aria-label="Khu vực trong nhà" className="no-scrollbar flex snap-x items-center gap-3 sm:gap-4 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedRoomId('all')}
                  className="group flex shrink-0 snap-start flex-col items-center gap-1.5 sm:gap-2 focus-visible:outline-none"
                >
                  <span
                    className={`flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full border transition-all duration-150 active:scale-95 ${
                      selectedRoomId === 'all'
                        ? 'border-slate-900 bg-slate-900 text-white shadow-md dark:border-white dark:bg-white dark:text-[#0B0E12]'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-300 dark:hover:bg-white/10'
                    }`}
                  >
                    <Home className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                  </span>
                  <span
                    className={`text-[11px] sm:text-xs font-medium transition-colors ${
                      selectedRoomId === 'all'
                        ? 'text-slate-900 dark:text-white font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Tất cả
                  </span>
                </button>

                {hub.rooms.map((room) => {
                  const Icon = getRoomIcon(room);
                  const active = selectedRoomId === room.id;
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => setSelectedRoomId(room.id)}
                      className="group flex shrink-0 snap-start flex-col items-center gap-1.5 sm:gap-2 focus-visible:outline-none"
                    >
                      <span
                        className={`flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full border transition-all duration-150 active:scale-95 ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white shadow-md dark:border-white dark:bg-white dark:text-[#0B0E12]'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-300 dark:hover:bg-white/10'
                        }`}
                      >
                        <Icon className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                      </span>
                      <span
                        className={`text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'text-slate-900 dark:text-white font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {shortenRoomLabel(room.name)}
                      </span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setAddRoomOpen(true)}
                  aria-label="Thêm khu vực"
                  className="group flex shrink-0 snap-start flex-col items-center gap-1.5 sm:gap-2 focus-visible:outline-none"
                >
                  <span className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full border border-dashed border-slate-300 bg-transparent text-slate-500 transition-colors active:scale-95 hover:border-amber-500 hover:text-amber-600 dark:border-white/20 dark:text-slate-400 dark:hover:border-amber-400 dark:hover:text-amber-300">
                    <Plus className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                  </span>
                  <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
                    Thêm
                  </span>
                </button>
              </nav>

              {/* Panoramic Hero Room Panel with Tactile 2-Button Tiles */}
              <section className="relative overflow-hidden rounded-[24px] sm:rounded-[28px] border border-slate-200/80 shadow-[0_18px_40px_rgba(15,23,42,0.08)] dark:border-white/10 dark:shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
                {/* Atmospheric Background Image */}
                <img
                  src={heroImageUrl}
                  alt={selectedRoom ? selectedRoom.name : 'Toàn bộ khu vực'}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover"
                />
                {/* Theme-aware Architectural Veil (Airy Frost in Light, Moody Cinema in Dark) */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#F8FAFC]/94 via-[#F8FAFC]/78 to-[#F8FAFC]/52 dark:from-[#080B10]/90 dark:via-[#080B10]/58 dark:to-[#080B10]/38"
                />

                {/* Hero Inner Content */}
                <div className="relative flex min-h-[300px] sm:min-h-[340px] flex-col items-center justify-between gap-6 p-5 sm:p-8">
                  {anyConnected && (
                    <div className="hidden sm:flex w-full items-center justify-end">
                      <button
                        type="button"
                        disabled={syncing}
                        onClick={() => handleSyncTuya('auto')}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-300/80 bg-white/80 px-3 text-xs font-semibold text-slate-800 backdrop-blur-md transition-colors hover:bg-white disabled:opacity-50 dark:border-white/20 dark:bg-black/35 dark:text-white dark:hover:bg-black/50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                        Đồng bộ
                      </button>
                    </div>
                  )}

                  {/* Centered Live Clock */}
                  <div className="flex flex-col items-center justify-center py-2 text-center select-none">
                    <div className="font-display text-5xl sm:text-6xl font-bold tracking-tight text-slate-900 tabular-nums drop-shadow-xs dark:text-white dark:drop-shadow-[0_4px_20px_rgba(0,0,0,0.45)]">
                      {now.toLocaleTimeString('vi-VN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })}
                    </div>
                    <p className="mt-1.5 text-xs sm:text-sm font-medium capitalize text-slate-700 dark:text-white/80">
                      {now.toLocaleDateString('vi-VN', {
                        weekday: 'long',
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                      })}
                    </p>
                  </div>

                  {/* Primary Compact 2-Button Tactile Switch Grid */}
                  {primaryChannels.length > 0 ? (
                    <div
                      className={`grid gap-2.5 sm:gap-3 ${
                        primaryChannels.length <= 2
                          ? 'mx-auto grid-cols-2 w-full sm:max-w-[420px]'
                          : 'w-full grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
                      }`}
                    >
                      {primaryChannels.map((channel) => {
                        const roomLabel = roomById[channel.device.roomId]?.name;
                        const boardBadge =
                          channel.device.source !== 'local'
                            ? channel.device.name
                            : selectedRoomId === 'all' && primaryChannels.length > 2
                              ? roomLabel
                              : undefined;
                        return (
                          <TactileSwitchTile
                            key={channel.key}
                            channel={channel}
                            customLabel={channelLabels[channel.key]}
                            boardBadge={boardBadge}
                            busy={
                              busyCommandKey === channel.key ||
                              busyDeviceId === channel.device.id
                            }
                            onToggle={(d, cmds) => {
                              void handleSendCommands(d.id, cmds, channel.key);
                            }}
                            onRenameChannel={handleRenameChannel}
                            onOpenDetail={(d) => setSelectedDeviceId(d.id)}
                          />
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white/75 p-6 text-center backdrop-blur-md dark:border-white/20 dark:bg-black/30">
                      <p className="text-sm font-medium text-slate-800 dark:text-white/90">
                        Chưa gán công tắc 2 nút cho khu vực này
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setView('settings');
                          setSettingsTab('connect');
                        }}
                        className="mt-2.5 text-xs font-semibold text-amber-700 hover:underline dark:text-amber-300"
                      >
                        Vào Cấu hình để đồng bộ Tuya
                      </button>
                    </div>
                  )}
                </div>
              </section>

              {/* Other & Synced Tuya Devices Grid */}
              {secondaryDevices.length > 0 && (
                <section className="space-y-3.5">
                  <div className="flex items-center justify-between gap-3 px-0.5">
                    <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                      {primaryDeviceIds.size > 0
                        ? `Thiết bị khác (${secondaryDevices.length}) · Tổng ${devicesInScope.length}`
                        : `Thiết bị ${selectedRoom ? `· ${selectedRoom.name}` : 'trong nhà'} (${secondaryDevices.length})`}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setAddDeviceMode('local');
                        setAddDeviceOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/10"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Thêm thiết bị
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {secondaryDevices.map((device) => (
                      <DeviceCard
                        key={device.id}
                        device={device}
                        roomName={roomById[device.roomId]?.name ?? 'Chưa phân phòng'}
                        busy={busyDeviceId === device.id}
                        onToggle={handleToggleCardDevice}
                        onOpenDetail={(d) => setSelectedDeviceId(d.id)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          ) : view === 'esp32' ? (
            <Esp32StudioView
              rooms={hub.rooms}
              onRegisterDevice={async (payload) => {
                try {
                  const res = await api.addDevice(payload);
                  setHub(res.state);
                  if (user && res.device) {
                    await upsertDeviceToFirestore(user.uid, res.device);
                  }
                  showToast(`Đã thêm "${res.device.name}" vào hệ thống.`);
                  setView('home');
                } catch (err) {
                  showToast(
                    err instanceof Error ? err.message : 'Không thể thêm thiết bị ESP32-C3.',
                    'error'
                  );
                }
              }}
            />
          ) : (
            <div className="space-y-6">
              {/* Settings Tabs */}
              <div className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white p-1.5 dark:border-white/10 dark:bg-[#12161D]">
                {(
                  [
                    { id: 'connect', label: 'Kết nối Tuya' },
                    { id: 'scenes', label: 'Kịch bản' },
                    { id: 'automations', label: 'Lịch hẹn' },
                    { id: 'rooms', label: 'Khu vực' },
                  ] as const
                ).map((tab) => {
                  const active = settingsTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSettingsTab(tab.id)}
                      className={`flex-1 rounded-xl px-2.5 sm:px-4 py-2 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-amber-400 dark:text-[#0A0D12]'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {settingsTab === 'connect' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/85 bg-white px-4 py-3 dark:border-white/10 dark:bg-[#12161D]">
                    <div className="flex items-center gap-3 min-w-0">
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt={user.displayName || 'Google'}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0E6B6E] text-xs font-bold text-white">
                          {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                          {user.displayName || 'Tài khoản Google'}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {user.email} · Dữ liệu lưu riêng theo tài khoản
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 dark:border-white/12 dark:text-slate-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Đổi tài khoản / Đăng xuất
                    </button>
                  </div>

                  <TuyaConnectView
                    connection={connection}
                    lastSyncedAt={hub.lastSyncedAt}
                    recentCommands={hub.recentCommands}
                    qrDevicesCount={qrDevicesCount}
                    syncing={syncing}
                    onSync={handleSyncTuya}
                    onQrSessionChange={(qrSession) => {
                      setConnection((prev) => (prev ? { ...prev, qrSession } : prev));
                      if (qrSession.connected) {
                        showToast('Đã đăng nhập Tuya bằng QR! Đang đồng bộ thiết bị...');
                      } else {
                        showToast('Đã ngắt phiên đăng nhập QR.');
                      }
                    }}
                    onOpenHome={() => setView('home')}
                    onOpenAddById={() => {
                      setAddDeviceMode('cloud');
                      setAddDeviceOpen(true);
                    }}
                    onResetDemo={async () => {
                      try {
                        const fresh = await api.resetDemoState();
                        setHub(fresh);
                        setChannelLabels({});
                        await clearUserWorkspaceInFirestore(user.uid);
                        showToast('Đã xóa toàn bộ thiết bị và khu vực của tài khoản này.');
                      } catch (err) {
                        showToast(
                          err instanceof Error ? err.message : 'Không thể đặt lại dữ liệu.',
                          'error'
                        );
                      }
                    }}
                  />
                </div>
              )}

              {settingsTab === 'scenes' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Kết hợp nhiều nút bật/tắt thành một chạm nhanh.
                    </p>
                    <button
                      type="button"
                      onClick={() => setAddSceneOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap"
                    >
                      <Plus className="h-4 w-4" />
                      Tạo kịch bản
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {hub.scenes.map((scene) => (
                      <div
                        key={scene.id}
                        className="flex flex-col justify-between rounded-[20px] border border-slate-200/85 bg-white p-5 dark:border-white/10 dark:bg-[#12161D]"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-700 dark:bg-amber-400/12 dark:text-amber-300">
                                <SceneIcon icon={scene.icon} className="h-5 w-5" />
                              </span>
                              <div>
                                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                                  {scene.name}
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {scene.lastRunAt
                                    ? `Chạy: ${formatTimeRelative(scene.lastRunAt)}`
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
                                  await deleteSceneFromFirestore(user.uid, scene.id);
                                  showToast(`Đã xóa kịch bản "${scene.name}".`);
                                } catch (err) {
                                  showToast(
                                    err instanceof Error ? err.message : 'Không thể xóa kịch bản.',
                                    'error'
                                  );
                                }
                              }}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-white/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">
                            {scene.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={runningSceneId === scene.id}
                          onClick={() => handleRunScene(scene.id)}
                          className="mt-4 inline-flex w-fit items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-amber-400 dark:text-[#0A0D12]"
                        >
                          <Play className="h-3.5 w-3.5" />
                          {runningSceneId === scene.id ? 'Đang chạy...' : 'Chạy kịch bản'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {settingsTab === 'automations' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Tự động bật/tắt công tắc theo khung giờ hàng ngày.
                    </p>
                    <button
                      type="button"
                      onClick={() => setAddAutoOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap"
                    >
                      <Plus className="h-4 w-4" />
                      Thêm lịch hẹn
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100 rounded-[20px] border border-slate-200/85 bg-white dark:divide-white/[0.06] dark:border-white/10 dark:bg-[#12161D]">
                    {hub.automations.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                        Chưa có lịch hẹn nào.
                      </div>
                    ) : (
                      hub.automations.map((auto) => (
                        <div
                          key={auto.id}
                          className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-3">
                              <span className="font-mono text-base font-semibold text-amber-600 dark:text-amber-300 tabular-nums">
                                {auto.time ?? '--:--'}
                              </span>
                              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {auto.name}
                              </h3>
                            </div>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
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
                                  const updated = res.state.automations.find((a) => a.id === auto.id);
                                  if (updated) {
                                    void upsertAutomationToFirestore(user.uid, updated, false);
                                  }
                                } catch (err) {
                                  showToast(
                                    err instanceof Error ? err.message : 'Không thể cập nhật lịch.',
                                    'error'
                                  );
                                }
                              }}
                              className={`relative inline-flex h-6.5 w-11.5 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors ${
                                auto.enabled
                                  ? 'bg-amber-500 dark:bg-amber-400'
                                  : 'bg-slate-300 dark:bg-white/15'
                              }`}
                            >
                              <span
                                className={`inline-block h-5.5 w-5.5 rounded-full bg-white shadow-sm transition-transform ${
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
                                  await deleteAutomationFromFirestore(user.uid, auto.id);
                                  showToast(`Đã xóa "${auto.name}".`);
                                } catch (err) {
                                  showToast(
                                    err instanceof Error ? err.message : 'Không thể xóa lịch.',
                                    'error'
                                  );
                                }
                              }}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-white/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {settingsTab === 'rooms' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Quản lý các khu vực hiển thị trên thanh chọn tròn.
                    </p>
                    <button
                      type="button"
                      onClick={() => setAddRoomOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap"
                    >
                      <Plus className="h-4 w-4" />
                      Thêm khu vực
                    </button>
                  </div>

                  {hub.rooms.length === 0 ? (
                    <div className="rounded-[20px] border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-white/15 dark:bg-[#12161D] dark:text-slate-400">
                      Chưa có khu vực nào. Bấm <strong>Thêm khu vực</strong> để tự tạo phòng theo nhu cầu của bạn.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {hub.rooms.map((room) => {
                        const roomDevices = hub.devices.filter((d) => d.roomId === room.id);
                        return (
                          <div
                            key={room.id}
                            className="overflow-hidden rounded-[20px] border border-slate-200/85 bg-white dark:border-white/10 dark:bg-[#12161D]"
                          >
                            <div className="relative h-32 w-full bg-slate-200 dark:bg-white/[0.04]">
                              {room.imageUrl && (
                                <img
                                  src={room.imageUrl}
                                  alt={room.name}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              )}
                              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />
                              <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between text-white">
                                <div>
                                  <h3 className="font-display text-base font-bold">{room.name}</h3>
                                  <p className="text-xs text-white/80">
                                    {room.floor} · {roomDevices.length} thiết bị
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Xóa phòng ${room.name}`}
                                  onClick={async () => {
                                    try {
                                      const res = await api.deleteRoom(room.id);
                                      setHub(res.state);
                                      const changedDevices = res.state.devices.filter((d) =>
                                        hub.devices.some((prevD) => prevD.id === d.id && prevD.roomId === room.id && d.roomId !== room.id)
                                      );
                                      await deleteRoomFromFirestore(user.uid, room.id, changedDevices);
                                      if (selectedRoomId === room.id) setSelectedRoomId('all');
                                      showToast(`Đã xóa phòng ${room.name}.`);
                                    } catch (err) {
                                      showToast(
                                        err instanceof Error ? err.message : 'Không thể xóa phòng.',
                                        'error'
                                      );
                                    }
                                  }}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/40 text-white hover:bg-black/60"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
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
          defaultRoomId={selectedRoomId !== 'all' ? selectedRoomId : hub.rooms[0]?.id}
          cloudConfigured={Boolean(connection?.configured)}
          initialMode={addDeviceMode}
          onClose={() => setAddDeviceOpen(false)}
          onSubmit={async (payload) => {
            const res = await api.addDevice(payload);
            setHub(res.state);
            if (res.device) {
              await upsertDeviceToFirestore(user.uid, res.device);
            }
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
            const createdRoom = res.state.rooms[res.state.rooms.length - 1];
            if (createdRoom) {
              await upsertRoomToFirestore(user.uid, createdRoom, true);
            }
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
            const createdScene = res.state.scenes[res.state.scenes.length - 1];
            if (createdScene) {
              await upsertSceneToFirestore(user.uid, createdScene, true);
            }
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
            const createdAuto = res.state.automations[0];
            if (createdAuto) {
              await upsertAutomationToFirestore(user.uid, createdAuto, true);
            }
            showToast(`Đã thêm lịch "${payload.name}".`);
          }}
        />
      )}

      {/* Mobile Bottom Navigation Dock */}
      <nav
        aria-label="Điều hướng điện thoại"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/85 bg-white/92 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg sm:hidden dark:border-white/10 dark:bg-[#0E1218]/92"
      >
        <div className="mx-auto grid max-w-[460px] grid-cols-4 gap-1 px-2 py-1.5">
          <button
            type="button"
            onClick={() => setView('home')}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition-colors active:scale-95 ${
              view === 'home'
                ? 'bg-amber-500/14 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Home className="h-4.5 w-4.5" />
            <span>Trang chủ</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setView('settings');
              setSettingsTab('scenes');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition-colors active:scale-95 ${
              view === 'settings' && settingsTab === 'scenes'
                ? 'bg-amber-500/14 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Sparkles className="h-4.5 w-4.5" />
            <span>Kịch bản</span>
          </button>

          <button
            type="button"
            onClick={() => setView('esp32')}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition-colors active:scale-95 ${
              view === 'esp32'
                ? 'bg-sky-500/14 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Cpu className="h-4.5 w-4.5" />
            <span>ESP32-C3</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setView('settings');
              setSettingsTab('connect');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition-colors active:scale-95 ${
              view === 'settings' && settingsTab !== 'scenes'
                ? 'bg-amber-500/14 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Settings className="h-4.5 w-4.5" />
            <span>Cấu hình</span>
          </button>
        </div>
      </nav>

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-4 right-4 z-50 rounded-2xl border px-4 py-3 text-center text-sm font-medium shadow-lg backdrop-blur-md sm:bottom-5 sm:left-auto sm:right-5 sm:text-left ${
            toast.tone === 'error'
              ? 'border-rose-200 bg-rose-50/95 text-rose-700 dark:border-rose-500/35 dark:bg-rose-950/90 dark:text-rose-200'
              : 'border-slate-200 bg-white/95 text-slate-900 dark:border-white/15 dark:bg-[#141922]/95 dark:text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
