import { Capacitor } from '@capacitor/core';
import { auth } from '../firebase';
import type {
  DeviceCategory,
  HubState,
  SmartDevice,
  TuyaConnectionStatus,
  TuyaDpItem,
  TuyaQrSessionStatus,
  TuyaRegionOption,
  XiaozhiStatus,
} from '../types/smartHome';

const API_BASE_STORAGE_KEY = 'mtmn_api_base_url';
export const DEFAULT_REMOTE_API_URL =
  'https://ais-pre-kz423cpfma33punlewoqe3-232218698499.asia-southeast1.run.app';

export function isNativeApp(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    return window.location.protocol === 'capacitor:' || window.location.protocol === 'ionic:';
  }
  return false;
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function getApiBaseUrl(): string {
  const envUrl = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL || '');
  if (typeof window !== 'undefined') {
    const saved = normalizeBaseUrl(window.localStorage.getItem(API_BASE_STORAGE_KEY) || '');
    if (saved) return saved;
  }
  if (envUrl) return envUrl;
  return isNativeApp() ? DEFAULT_REMOTE_API_URL : '';
}

export function setApiBaseUrl(url: string): string {
  const normalized = normalizeBaseUrl(url);
  if (typeof window !== 'undefined') {
    if (normalized) {
      window.localStorage.setItem(API_BASE_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(API_BASE_STORAGE_KEY);
    }
  }
  return getApiBaseUrl();
}

function resolveApiUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  const base = getApiBaseUrl();
  if (!base) return url;
  return `${base}${url.startsWith('/') ? url : `/${url}`}`;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
  let res: Response;
  try {
    res = await fetch(resolveApiUrl(url), {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new Error(
      isNativeApp()
        ? 'Không kết nối được tới máy chủ API. Hãy kiểm tra địa chỉ máy chủ hoặc kết nối mạng.'
        : 'Không kết nối được tới máy chủ.'
    );
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Yêu cầu thất bại (HTTP ${res.status}).`);
  }
  return data;
}

export const api = {
  getTuyaStatus: () =>
    requestJson<TuyaConnectionStatus & { regions: TuyaRegionOption[] }>('/api/tuya/status'),

  getState: () => requestJson<HubState>('/api/state'),

  hydrateState: (state: Partial<HubState>) =>
    requestJson<HubState>('/api/state/hydrate', {
      method: 'POST',
      body: JSON.stringify(state),
    }),

  syncTuya: (defaultRoomId?: string, mode: 'auto' | 'openapi' | 'qr' = 'auto') =>
    requestJson<{ syncedCount: number; transport: 'tuya_cloud' | 'tuya_qr'; state: HubState }>(
      '/api/tuya/sync',
      {
        method: 'POST',
        body: JSON.stringify({ defaultRoomId, mode }),
      }
    ),

  startQrLogin: (userCode: string) =>
    requestJson<{
      token: string;
      qrUri: string;
      qrImageDataUrl: string;
      expiresInSec: number;
    }>('/api/tuya/qr/start', {
      method: 'POST',
      body: JSON.stringify({ userCode }),
    }),

  pollQrLogin: (token: string) =>
    requestJson<
      | { status: 'pending' }
      | { status: 'expired'; message: string }
      | { status: 'connected'; qrSession: TuyaQrSessionStatus }
    >('/api/tuya/qr/poll', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),

  disconnectQr: () =>
    requestJson<{ qrSession: TuyaQrSessionStatus }>('/api/tuya/qr/disconnect', {
      method: 'POST',
    }),

  resetDemoState: () =>
    requestJson<HubState>('/api/state/reset-demo', { method: 'POST' }),

  addDevice: (payload: {
    name: string;
    roomId: string;
    category: DeviceCategory;
    tuyaDeviceId?: string;
    productName?: string;
    connectCloud?: boolean;
  }) =>
    requestJson<{ device: SmartDevice; state: HubState }>('/api/devices', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateDevice: (id: string, payload: { name?: string; roomId?: string }) =>
    requestJson<{ device: SmartDevice; state: HubState }>(`/api/devices/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteDevice: (id: string) =>
    requestJson<{ state: HubState }>(`/api/devices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  sendCommands: (id: string, commands: TuyaDpItem[]) =>
    requestJson<{ device: SmartDevice; state: HubState }>(
      `/api/devices/${encodeURIComponent(id)}/commands`,
      {
        method: 'POST',
        body: JSON.stringify({ commands }),
      }
    ),

  refreshDevice: (id: string) =>
    requestJson<{ device: SmartDevice; state: HubState }>(
      `/api/devices/${encodeURIComponent(id)}/refresh`,
      { method: 'POST' }
    ),

  addRoom: (payload: { name: string; floor: string; description: string }) =>
    requestJson<{ state: HubState }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteRoom: (id: string) =>
    requestJson<{ state: HubState }>(`/api/rooms/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  addScene: (payload: {
    name: string;
    description: string;
    icon: string;
    actions: { deviceId: string; commands: TuyaDpItem[]; summary: string }[];
  }) =>
    requestJson<{ state: HubState }>('/api/scenes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runScene: (id: string) =>
    requestJson<{ state: HubState }>(`/api/scenes/${encodeURIComponent(id)}/run`, {
      method: 'POST',
    }),

  deleteScene: (id: string) =>
    requestJson<{ state: HubState }>(`/api/scenes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  addAutomation: (payload: {
    name: string;
    time: string;
    days: string[];
    sceneId?: string;
    actionSummary?: string;
  }) =>
    requestJson<{ state: HubState }>('/api/automations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleAutomation: (id: string, enabled: boolean) =>
    requestJson<{ state: HubState }>(`/api/automations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),

  deleteAutomation: (id: string) =>
    requestJson<{ state: HubState }>(`/api/automations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getXiaozhiStatus: () => requestJson<XiaozhiStatus>('/api/xiaozhi/status'),

  connectXiaozhi: (endpointUrl: string) =>
    requestJson<XiaozhiStatus>('/api/xiaozhi/connect', {
      method: 'POST',
      body: JSON.stringify({ endpointUrl }),
    }),

  disconnectXiaozhi: () =>
    requestJson<XiaozhiStatus>('/api/xiaozhi/disconnect', {
      method: 'POST',
    }),
};
