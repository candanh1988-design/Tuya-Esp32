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

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });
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
