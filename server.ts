import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  fetchTuyaDeviceById,
  fetchTuyaDeviceStatus,
  fetchTuyaDevices,
  getTuyaConnectionStatus,
  sendTuyaDeviceCommands,
  TUYA_REGIONS,
} from './server/tuyaClient.ts';
import {
  clearQrSession,
  fetchQrDevices,
  fetchQrDeviceStatus,
  getQrSessionStatus,
  pollQrLogin,
  sendQrDeviceCommands,
  startQrLogin,
} from './server/tuyaQrClient.ts';
import { createInitialHubState, loadHubState, saveHubState } from './server/store.ts';
import { getAuthUid, requireFirebaseAuth } from './server/firebaseAuth.ts';
import { XiaozhiMcpBridge } from './server/xiaozhiMcp.ts';
import type {
  AutomationRule,
  DeviceCategory,
  Room,
  SmartDevice,
  SmartScene,
  TuyaDpItem,
} from './src/types/smartHome.ts';

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin === 'https://localhost' ||
    origin === 'http://localhost' ||
    origin === 'capacitor://localhost' ||
    origin === 'ionic://localhost'
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});
app.use('/api', requireFirebaseAuth);

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{2,64}$/;
const SAFE_DP_CODE_REGEX = /^[a-zA-Z0-9_]{1,48}$/;
const ALLOWED_CATEGORIES: DeviceCategory[] = [
  'light',
  'switch',
  'plug',
  'climate',
  'fan',
  'curtain',
  'sensor',
  'camera',
  'lock',
];

function isValidDpValue(value: unknown): value is TuyaDpItem['value'] {
  if (typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return value.length <= 256;
  if (value && typeof value === 'object' && !Array.isArray(value)) return true;
  return false;
}

function validateCommands(input: unknown): TuyaDpItem[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > 10) {
    return null;
  }
  const result: TuyaDpItem[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') return null;
    const code = (item as { code?: unknown }).code;
    const value = (item as { value?: unknown }).value;
    if (typeof code !== 'string' || !SAFE_DP_CODE_REGEX.test(code)) return null;
    if (!isValidDpValue(value)) return null;
    result.push({ code, value });
  }
  return result;
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function applyCommandsToLocalDevice(device: SmartDevice, commands: TuyaDpItem[]): SmartDevice {
  const nextDps = [...device.dps];
  const updated: SmartDevice = { ...device, updatedAt: new Date().toISOString() };

  for (const cmd of commands) {
    const idx = nextDps.findIndex((dp) => dp.code === cmd.code);
    if (idx >= 0) {
      nextDps[idx] = cmd;
    } else {
      nextDps.push(cmd);
    }

    switch (cmd.code) {
      case 'switch_led':
      case 'switch':
      case 'switch_1':
      case 'switch_2':
      case 'switch_3':
      case 'switch_4':
      case 'Power':
        if (typeof cmd.value === 'boolean') {
          if (
            cmd.code === 'switch_1' ||
            cmd.code === 'switch_2' ||
            cmd.code === 'switch_3' ||
            cmd.code === 'switch_4'
          ) {
            const ch1 = nextDps.find((dp) => dp.code === 'switch_1')?.value === true;
            const ch2 = nextDps.find((dp) => dp.code === 'switch_2')?.value === true;
            const ch3 = nextDps.find((dp) => dp.code === 'switch_3')?.value === true;
            const ch4 = nextDps.find((dp) => dp.code === 'switch_4')?.value === true;
            updated.isOn = ch1 || ch2 || ch3 || ch4;
            if (!updated.isOn && (updated.category === 'switch' || updated.category === 'plug')) {
              updated.powerWatts = 0;
            } else if (updated.category === 'switch') {
              updated.powerWatts =
                (ch1 ? 25 : 0) + (ch2 ? 25 : 0) + (ch3 ? 25 : 0) + (ch4 ? 25 : 0);
            } else if (updated.category === 'plug') {
              updated.powerWatts = updated.isOn ? 850 : 0;
            }
          } else {
            updated.isOn = cmd.value;
            if (!cmd.value && (updated.category === 'fan' || updated.category === 'plug' || updated.category === 'switch' || updated.category === 'light' || updated.category === 'climate')) {
              updated.powerWatts = 0;
            } else if (cmd.value && updated.category === 'light') {
              updated.powerWatts = Number((((updated.brightness ?? 80) / 100) * 18).toFixed(1));
            } else if (cmd.value && updated.category === 'climate') {
              updated.powerWatts = 620;
            } else if (cmd.value && updated.category === 'fan') {
              updated.powerWatts = (updated.fanSpeed ?? 2) * 16;
            } else if (cmd.value && updated.category === 'plug') {
              updated.powerWatts = 850;
            } else if (cmd.value && updated.category === 'switch') {
              updated.powerWatts = 45;
            }
          }
        }
        break;
      case 'bright_value_v2':
      case 'bright_value':
        if (typeof cmd.value === 'number') {
          const pct = cmd.value > 100 ? Math.round((cmd.value / 1000) * 100) : Math.round(cmd.value);
          updated.brightness = Math.min(100, Math.max(10, pct));
          if (updated.isOn) {
            updated.powerWatts = Number(((updated.brightness / 100) * 20).toFixed(1));
          }
        }
        break;
      case 'temp_value_v2':
      case 'temp_value':
        if (typeof cmd.value === 'number') {
          if (cmd.value > 1000) {
            updated.colorTempK = Math.min(6500, Math.max(2700, Math.round(cmd.value)));
          } else {
            updated.colorTempK = Math.round(2700 + (Math.min(1000, Math.max(0, cmd.value)) / 1000) * 3800);
          }
        }
        break;
      case 'temp_set':
        if (typeof cmd.value === 'number') {
          updated.targetTemp = Math.min(32, Math.max(16, cmd.value));
        }
        break;
      case 'mode':
        if (typeof cmd.value === 'string' && ['cool', 'dry', 'fan', 'auto'].includes(cmd.value)) {
          updated.climateMode = cmd.value as SmartDevice['climateMode'];
        }
        break;
      case 'fan_speed_enum':
      case 'fan_speed':
        {
          const speed = Number(cmd.value);
          if (Number.isFinite(speed)) {
            updated.fanSpeed = Math.min(4, Math.max(1, Math.round(speed)));
            if (updated.isOn) {
              updated.powerWatts = updated.fanSpeed * 16;
            }
          }
        }
        break;
      case 'percent_control':
      case 'percent_state':
        if (typeof cmd.value === 'number') {
          updated.position = Math.min(100, Math.max(0, Math.round(cmd.value)));
          updated.isOn = updated.position > 0;
        }
        break;
      case 'control':
        if (cmd.value === 'open') {
          updated.position = 100;
          updated.isOn = true;
        } else if (cmd.value === 'close') {
          updated.position = 0;
          updated.isOn = false;
        }
        break;
      case 'lock_motor_state':
        if (typeof cmd.value === 'boolean') {
          updated.locked = cmd.value;
          updated.isOn = !cmd.value;
        }
        break;
      default:
        break;
    }
  }

  updated.dps = nextDps;
  return updated;
}

async function executeDeviceCommands(userUid: string, deviceId: string, commands: TuyaDpItem[]) {
  const state = loadHubState(userUid);
  const idx = state.devices.findIndex((d) => d.id === deviceId);
  if (idx < 0) {
    return {
      ok: false as const,
      status: 404,
      message: 'Không tìm thấy thiết bị.',
      transport: 'local' as const,
      state,
    };
  }

  const device = state.devices[idx];
  const conn = getTuyaConnectionStatus();
  const qrStatus = getQrSessionStatus(userUid);
  let transport: 'tuya_cloud' | 'tuya_qr' | 'local' = 'local';
  let ok = true;
  let message = 'Đã cập nhật trạng thái thiết bị';

  if (device.source === 'tuya_qr' && qrStatus.connected) {
    try {
      await sendQrDeviceCommands(userUid, device.id, commands);
      transport = 'tuya_qr';
      message = 'Đã gửi lệnh qua phiên QR Tuya';
    } catch (err) {
      ok = false;
      transport = 'tuya_qr';
      message = err instanceof Error ? err.message : 'Gửi lệnh qua phiên QR Tuya thất bại.';
    }
  } else if (device.source === 'tuya_cloud' && conn.configured) {
    try {
      await sendTuyaDeviceCommands(device.id, commands);
      transport = 'tuya_cloud';
      message = 'Đã gửi lệnh tới Tuya Cloud';
    } catch (err) {
      ok = false;
      transport = 'tuya_cloud';
      message = err instanceof Error ? err.message : 'Gửi lệnh tới Tuya Cloud thất bại.';
    }
  }

  if (ok) {
    state.devices[idx] = applyCommandsToLocalDevice(device, commands);
  }

  state.recentCommands = [
    {
      id: `cmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      deviceId: device.id,
      deviceName: device.name,
      commands,
      transport,
      timestamp: new Date().toISOString(),
      ok,
      message,
    },
    ...state.recentCommands,
  ].slice(0, 20);

  saveHubState(userUid, state);

  return {
    ok,
    status: ok ? 200 : 502,
    device: state.devices[idx],
    message,
    transport,
    state,
  };
}

async function executeSceneById(userUid: string, sceneId: string) {
  const state = loadHubState(userUid);
  const scene = state.scenes.find((s) => s.id === sceneId);
  if (!scene) {
    return {
      ok: false as const,
      status: 404,
      message: 'Không tìm thấy kịch bản.',
      state,
    };
  }

  const conn = getTuyaConnectionStatus();
  const qrStatus = getQrSessionStatus(userUid);
  for (const action of scene.actions) {
    const idx = state.devices.findIndex((d) => d.id === action.deviceId);
    if (idx < 0) continue;
    const device = state.devices[idx];
    let ok = true;
    let transport: 'tuya_cloud' | 'tuya_qr' | 'local' = 'local';
    let msg = `Kịch bản "${scene.name}"`;

    if (device.source === 'tuya_qr' && qrStatus.connected) {
      try {
        await sendQrDeviceCommands(userUid, device.id, action.commands);
        transport = 'tuya_qr';
      } catch (err) {
        ok = false;
        transport = 'tuya_qr';
        msg = err instanceof Error ? err.message : 'Lỗi gửi lệnh qua phiên QR';
      }
    } else if (device.source === 'tuya_cloud' && conn.configured) {
      try {
        await sendTuyaDeviceCommands(device.id, action.commands);
        transport = 'tuya_cloud';
      } catch (err) {
        ok = false;
        transport = 'tuya_cloud';
        msg = err instanceof Error ? err.message : 'Lỗi gửi lệnh Tuya Cloud';
      }
    }

    if (ok) {
      state.devices[idx] = applyCommandsToLocalDevice(device, action.commands);
    }

    state.recentCommands = [
      {
        id: `cmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        deviceId: device.id,
        deviceName: device.name,
        commands: action.commands,
        transport,
        timestamp: new Date().toISOString(),
        ok,
        message: msg,
      },
      ...state.recentCommands,
    ].slice(0, 20);
  }

  scene.lastRunAt = new Date().toISOString();
  saveHubState(userUid, state);
  return { ok: true as const, status: 200, scene, state, message: `Đã chạy kịch bản "${scene.name}"` };
}

let activeXiaozhiOwnerUid: string | null = null;

const xiaozhiBridge = new XiaozhiMcpBridge({
  getState: () =>
    activeXiaozhiOwnerUid ? loadHubState(activeXiaozhiOwnerUid) : createInitialHubState(),
  executeDeviceCommands: (deviceId, commands) =>
    activeXiaozhiOwnerUid
      ? executeDeviceCommands(activeXiaozhiOwnerUid, deviceId, commands)
      : Promise.resolve({
          ok: false,
          message: 'Chưa gắn người dùng cho cầu nối Xiaozhi.',
          transport: 'local',
        }),
  executeScene: (sceneId) =>
    activeXiaozhiOwnerUid
      ? executeSceneById(activeXiaozhiOwnerUid, sceneId)
      : Promise.resolve({ ok: false, message: 'Chưa gắn người dùng cho cầu nối Xiaozhi.' }),
});

// --- API Routes ---

app.get('/api/xiaozhi/status', (_req: Request, res: Response) => {
  const uid = getAuthUid(res);
  if (activeXiaozhiOwnerUid && activeXiaozhiOwnerUid !== uid) {
    res.json({
      connected: false,
      connecting: false,
      configuredViaEnv: false,
      endpointHost: null,
      connectedAt: null,
      toolCount: 0,
      lastToolCallAt: null,
      lastError: null,
    });
    return;
  }
  res.json(xiaozhiBridge.getStatus());
});

app.post('/api/xiaozhi/connect', (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const endpointUrl = cleanText(req.body?.endpointUrl, 1024);
  if (!endpointUrl) {
    res.status(400).json({ error: 'Vui lòng dán URL MCP Endpoint từ xiaozhi.me.' });
    return;
  }
  try {
    activeXiaozhiOwnerUid = uid;
    const status = xiaozhiBridge.connect(endpointUrl, 'manual');
    res.json(status);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Không thể kết nối Xiaozhi MCP.';
    res.status(400).json({ error: message });
  }
});

app.post('/api/xiaozhi/disconnect', (_req: Request, res: Response) => {
  const uid = getAuthUid(res);
  if (activeXiaozhiOwnerUid === uid) {
    activeXiaozhiOwnerUid = null;
    res.json(xiaozhiBridge.disconnect());
    return;
  }
  res.json({
    connected: false,
    connecting: false,
    configuredViaEnv: false,
    endpointHost: null,
    connectedAt: null,
    toolCount: 0,
    lastToolCallAt: null,
    lastError: null,
  });
});

app.get('/api/tuya/status', (_req: Request, res: Response) => {
  const uid = getAuthUid(res);
  res.json({
    ...getTuyaConnectionStatus(),
    qrSession: getQrSessionStatus(uid),
    regions: Object.values(TUYA_REGIONS),
  });
});

app.post('/api/tuya/qr/start', async (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const userCode = cleanText(req.body?.userCode, 40);
  if (!userCode) {
    res.status(400).json({ error: 'Vui lòng nhập User Code lấy từ app Smart Life / Tuya Smart.' });
    return;
  }
  try {
    const result = await startQrLogin(uid, userCode);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Không thể tạo mã QR Tuya.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/tuya/qr/poll', async (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const token = cleanText(req.body?.token, 128);
  if (!token) {
    res.status(400).json({ error: 'Thiếu mã phiên QR.' });
    return;
  }
  try {
    const result = await pollQrLogin(uid, token);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi kiểm tra xác nhận QR.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/tuya/qr/disconnect', (_req: Request, res: Response) => {
  const uid = getAuthUid(res);
  clearQrSession(uid);
  res.json({ qrSession: getQrSessionStatus(uid) });
});

app.get('/api/state', (_req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const state = loadHubState(uid);
  res.json(state);
});

app.post('/api/state/hydrate', (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const incoming = req.body as Partial<ReturnType<typeof createInitialHubState>>;
  const current = loadHubState(uid);
  const next = {
    homeName: cleanText(incoming?.homeName, 80) || current.homeName || 'MTMN SMART',
    rooms: Array.isArray(incoming?.rooms) ? incoming.rooms.slice(0, 64) : current.rooms,
    devices: Array.isArray(incoming?.devices) ? incoming.devices.slice(0, 128) : current.devices,
    scenes: Array.isArray(incoming?.scenes) ? incoming.scenes.slice(0, 64) : current.scenes,
    automations: Array.isArray(incoming?.automations)
      ? incoming.automations.slice(0, 64)
      : current.automations,
    recentCommands: current.recentCommands,
    lastSyncedAt:
      typeof incoming?.lastSyncedAt === 'string'
        ? incoming.lastSyncedAt.slice(0, 40)
        : current.lastSyncedAt,
  };
  saveHubState(uid, next);
  res.json(next);
});

app.post('/api/state/reset-demo', (_req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const initial = createInitialHubState();
  saveHubState(uid, initial);
  res.json(initial);
});

app.post('/api/tuya/sync', async (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const conn = getTuyaConnectionStatus();
  const qrStatus = getQrSessionStatus(uid);
  const requestedMode = cleanText(req.body?.mode, 16) || 'auto';

  const useQr =
    requestedMode === 'qr'
      ? true
      : requestedMode === 'openapi'
        ? false
        : !conn.configured && qrStatus.connected;

  if (useQr && !qrStatus.connected) {
    res.status(400).json({ error: 'Chưa đăng nhập Tuya bằng User Code / QR.' });
    return;
  }
  if (!useQr && !conn.configured) {
    res.status(400).json({
      error:
        'Chưa kết nối Tuya Cloud OpenAPI hoặc chưa đăng nhập bằng User Code / QR.',
    });
    return;
  }

  try {
    const state = loadHubState(uid);
    const defaultRoomId =
      typeof req.body?.defaultRoomId === 'string' && state.rooms.some((r) => r.id === req.body.defaultRoomId)
        ? req.body.defaultRoomId
        : state.rooms[0]?.id ?? 'unassigned';

    const targetSource = useQr ? 'tuya_qr' : 'tuya_cloud';
    const fetchedDevices = useQr
      ? await fetchQrDevices(uid, defaultRoomId)
      : await fetchTuyaDevices(defaultRoomId);

    const existingById = new Map(state.devices.map((d) => [d.id, d]));

    const mergedFetched = fetchedDevices.map((item) => {
      const prev = existingById.get(item.id);
      if (prev && prev.source === targetSource) {
        return { ...item, roomId: prev.roomId };
      }
      return item;
    });

    const fetchedIds = new Set(mergedFetched.map((d) => d.id));
    // Keep devices from the other transport (OpenAPI <-> QR) and local preview devices without ID collision
    const keptOthers = state.devices.filter(
      (d) => d.source !== targetSource && !fetchedIds.has(d.id)
    );

    state.devices = [...mergedFetched, ...keptOthers];
    state.lastSyncedAt = new Date().toISOString();
    saveHubState(uid, state);

    res.json({
      syncedCount: mergedFetched.length,
      transport: targetSource,
      state,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Đồng bộ thiết bị Tuya thất bại.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/devices', async (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const name = cleanText(req.body?.name, 80);
  const roomId = cleanText(req.body?.roomId, 64);
  const category = req.body?.category as DeviceCategory;
  const tuyaDeviceId = cleanText(req.body?.tuyaDeviceId, 64);
  const productName = cleanText(req.body?.productName, 80) || 'Thiết bị Tuya Smart';
  const connectCloud = Boolean(req.body?.connectCloud);

  const state = loadHubState(uid);
  const resolvedRoomId =
    roomId && state.rooms.some((r) => r.id === roomId)
      ? roomId
      : state.rooms[0]?.id ?? 'unassigned';
  if (roomId && state.rooms.length > 0 && !state.rooms.some((r) => r.id === roomId)) {
    res.status(400).json({ error: 'Phòng được chọn không tồn tại.' });
    return;
  }

  // Real Tuya Cloud lookup by Device ID
  if (connectCloud && tuyaDeviceId) {
    if (!SAFE_ID_REGEX.test(tuyaDeviceId)) {
      res.status(400).json({ error: 'Device ID không hợp lệ.' });
      return;
    }
    const conn = getTuyaConnectionStatus();
    if (!conn.configured) {
      res.status(400).json({
        error: 'Chưa cấu hình TUYA_ACCESS_ID và TUYA_ACCESS_SECRET trên máy chủ.',
      });
      return;
    }
    try {
      const cloudDevice = await fetchTuyaDeviceById(tuyaDeviceId, resolvedRoomId);
      if (name) cloudDevice.name = name;
      const idx = state.devices.findIndex((d) => d.id === cloudDevice.id);
      if (idx >= 0) {
        state.devices[idx] = cloudDevice;
      } else {
        state.devices.unshift(cloudDevice);
      }
      saveHubState(uid, state);
      res.status(201).json({ device: cloudDevice, state });
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không tìm thấy thiết bị trên Tuya Cloud.';
      res.status(502).json({ error: message });
      return;
    }
  }

  if (!name) {
    res.status(400).json({ error: 'Vui lòng nhập tên thiết bị.' });
    return;
  }
  if (!ALLOWED_CATEGORIES.includes(category)) {
    res.status(400).json({ error: 'Loại thiết bị không hợp lệ.' });
    return;
  }

  const tuyaCatMap: Record<DeviceCategory, string> = {
    light: 'dj',
    switch: 'kg',
    plug: 'cz',
    climate: 'kt',
    fan: 'fs',
    curtain: 'cl',
    sensor: 'wsdcg',
    camera: 'sp',
    lock: 'ms',
  };

  const defaultDpsMap: Record<DeviceCategory, TuyaDpItem[]> = {
    light: [
      { code: 'switch_led', value: false },
      { code: 'bright_value_v2', value: 800 },
      { code: 'temp_value_v2', value: 350 },
    ],
    switch: [
      { code: 'switch_1', value: false },
      { code: 'switch_2', value: false },
    ],
    plug: [
      { code: 'switch_1', value: false },
      { code: 'cur_power', value: 0 },
    ],
    climate: [
      { code: 'switch', value: false },
      { code: 'temp_set', value: 24 },
      { code: 'mode', value: 'cool' },
    ],
    fan: [
      { code: 'switch', value: false },
      { code: 'fan_speed_enum', value: '2' },
    ],
    curtain: [
      { code: 'control', value: 'close' },
      { code: 'percent_control', value: 0 },
    ],
    sensor: [
      { code: 'va_temperature', value: 260 },
      { code: 'va_humidity', value: 60 },
      { code: 'battery_percentage', value: 100 },
    ],
    camera: [{ code: 'basic_indicator', value: true }],
    lock: [{ code: 'lock_motor_state', value: true }],
  };

  const id =
    tuyaDeviceId && SAFE_ID_REGEX.test(tuyaDeviceId)
      ? tuyaDeviceId
      : `tuya-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const newDevice: SmartDevice = {
    id,
    name,
    roomId: resolvedRoomId,
    category,
    tuyaCategory: tuyaCatMap[category],
    productName,
    online: true,
    isOn: category === 'sensor' || category === 'camera',
    source: 'local',
    brightness: category === 'light' ? 80 : undefined,
    colorTempK: category === 'light' ? 4000 : undefined,
    colorHex: category === 'light' ? '#FFE9C6' : undefined,
    targetTemp: category === 'climate' ? 24 : undefined,
    currentTemp: category === 'climate' || category === 'sensor' ? 26.0 : undefined,
    humidity: category === 'climate' || category === 'sensor' ? 60 : undefined,
    climateMode: category === 'climate' ? 'cool' : undefined,
    fanSpeed: category === 'fan' ? 2 : undefined,
    position: category === 'curtain' ? 0 : undefined,
    locked: category === 'lock' ? true : undefined,
    battery: category === 'sensor' || category === 'lock' ? 100 : undefined,
    powerWatts: 0,
    dps: defaultDpsMap[category],
    updatedAt: new Date().toISOString(),
  };

  state.devices.unshift(newDevice);
  saveHubState(uid, state);
  res.status(201).json({ device: newDevice, state });
});

app.patch('/api/devices/:id', (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const id = String(req.params.id);
  if (!SAFE_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Mã thiết bị không hợp lệ.' });
    return;
  }
  const state = loadHubState(uid);
  const idx = state.devices.findIndex((d) => d.id === id);
  if (idx < 0) {
    res.status(404).json({ error: 'Không tìm thấy thiết bị.' });
    return;
  }

  const nextName = req.body?.name !== undefined ? cleanText(req.body.name, 80) : undefined;
  const nextRoomId = req.body?.roomId !== undefined ? cleanText(req.body.roomId, 64) : undefined;

  if (nextName !== undefined && nextName.length > 0) {
    state.devices[idx].name = nextName;
  }
  if (nextRoomId !== undefined && state.rooms.some((r) => r.id === nextRoomId)) {
    state.devices[idx].roomId = nextRoomId;
  }
  state.devices[idx].updatedAt = new Date().toISOString();
  saveHubState(uid, state);
  res.json({ device: state.devices[idx], state });
});

app.delete('/api/devices/:id', (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const id = String(req.params.id);
  if (!SAFE_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Mã thiết bị không hợp lệ.' });
    return;
  }
  const state = loadHubState(uid);
  state.devices = state.devices.filter((d) => d.id !== id);
  saveHubState(uid, state);
  res.json({ state });
});

app.post('/api/devices/:id/commands', async (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const id = String(req.params.id);
  if (!SAFE_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Mã thiết bị không hợp lệ.' });
    return;
  }
  const commands = validateCommands(req.body?.commands);
  if (!commands) {
    res.status(400).json({ error: 'Danh sách lệnh Tuya DP không hợp lệ.' });
    return;
  }

  const result = await executeDeviceCommands(uid, id, commands);
  if (result.status === 404) {
    res.status(404).json({ error: result.message });
    return;
  }
  if (!result.ok) {
    res.status(502).json({ error: result.message, state: result.state });
    return;
  }
  res.json({ device: result.device, state: result.state });
});

app.post('/api/devices/:id/refresh', async (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const id = String(req.params.id);
  if (!SAFE_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Mã thiết bị không hợp lệ.' });
    return;
  }
  const state = loadHubState(uid);
  const idx = state.devices.findIndex((d) => d.id === id);
  if (idx < 0) {
    res.status(404).json({ error: 'Không tìm thấy thiết bị.' });
    return;
  }
  const device = state.devices[idx];
  if (device.source === 'tuya_qr' && getQrSessionStatus(uid).connected) {
    try {
      const liveDps = await fetchQrDeviceStatus(uid, device.id);
      if (liveDps.length > 0) {
        state.devices[idx] = applyCommandsToLocalDevice(device, liveDps);
        saveHubState(uid, state);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không làm mới được trạng thái từ phiên QR.';
      res.status(502).json({ error: message });
      return;
    }
  } else if (device.source === 'tuya_cloud' && getTuyaConnectionStatus().configured) {
    try {
      const liveDps = await fetchTuyaDeviceStatus(device.id);
      state.devices[idx] = applyCommandsToLocalDevice(device, liveDps);
      saveHubState(uid, state);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không làm mới được trạng thái từ Tuya.';
      res.status(502).json({ error: message });
      return;
    }
  }
  res.json({ device: state.devices[idx], state });
});

app.post('/api/rooms', (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const name = cleanText(req.body?.name, 60);
  const floor = cleanText(req.body?.floor, 32) || 'Tầng 1';
  const description = cleanText(req.body?.description, 120) || 'Không gian trong nhà';
  if (!name) {
    res.status(400).json({ error: 'Vui lòng nhập tên phòng.' });
    return;
  }
  const state = loadHubState(uid);
  const room: Room = {
    id: `room-${Date.now().toString(36)}`,
    name,
    floor,
    description,
  };
  state.rooms.push(room);
  saveHubState(uid, state);
  res.status(201).json({ room, state });
});

app.delete('/api/rooms/:id', (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const id = String(req.params.id);
  const state = loadHubState(uid);
  state.rooms = state.rooms.filter((r) => r.id !== id);
  const fallbackRoomId = state.rooms[0]?.id ?? 'unassigned';
  state.devices = state.devices.map((d) =>
    d.roomId === id ? { ...d, roomId: fallbackRoomId } : d
  );
  saveHubState(uid, state);
  res.json({ state });
});

app.post('/api/scenes', (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const name = cleanText(req.body?.name, 80);
  const description = cleanText(req.body?.description, 160);
  const icon = req.body?.icon;
  const allowedIcons = ['sun', 'moon', 'film', 'briefcase', 'shield', 'coffee'];
  if (!name) {
    res.status(400).json({ error: 'Vui lòng nhập tên kịch bản.' });
    return;
  }
  const state = loadHubState(uid);
  const rawActions = Array.isArray(req.body?.actions) ? req.body.actions : [];
  const actions: SmartScene['actions'] = [];
  for (const act of rawActions.slice(0, 12)) {
    const deviceId = cleanText(act?.deviceId, 64);
    const cmds = validateCommands(act?.commands);
    if (deviceId && cmds && state.devices.some((d) => d.id === deviceId)) {
      actions.push({
        deviceId,
        commands: cmds,
        summary: cleanText(act?.summary, 80) || 'Điều khiển thiết bị',
      });
    }
  }
  const scene: SmartScene = {
    id: `scene-${Date.now().toString(36)}`,
    name,
    description: description || 'Kịch bản tùy chỉnh',
    icon: allowedIcons.includes(icon) ? icon : 'sun',
    actions,
  };
  state.scenes.push(scene);
  saveHubState(uid, state);
  res.status(201).json({ scene, state });
});

app.post('/api/scenes/:id/run', async (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const id = String(req.params.id);
  const result = await executeSceneById(uid, id);
  if (result.status === 404) {
    res.status(404).json({ error: result.message });
    return;
  }
  res.json({ scene: result.scene, state: result.state });
});

app.delete('/api/scenes/:id', (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const id = String(req.params.id);
  const state = loadHubState(uid);
  state.scenes = state.scenes.filter((s) => s.id !== id);
  saveHubState(uid, state);
  res.json({ state });
});

app.post('/api/automations', (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const name = cleanText(req.body?.name, 80);
  const time = cleanText(req.body?.time, 10) || '07:00';
  const sceneId = cleanText(req.body?.sceneId, 64);
  const days = Array.isArray(req.body?.days)
    ? req.body.days.filter((d: unknown): d is string => typeof d === 'string' && d.length <= 4).slice(0, 7)
    : ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

  if (!name) {
    res.status(400).json({ error: 'Vui lòng nhập tên quy tắc tự động.' });
    return;
  }
  const state = loadHubState(uid);
  const scene = state.scenes.find((s) => s.id === sceneId);
  const auto: AutomationRule = {
    id: `auto-${Date.now().toString(36)}`,
    name,
    enabled: true,
    triggerType: 'schedule',
    time,
    days,
    conditionText:
      days.length === 7 ? `Hàng ngày lúc ${time}` : `${time} · ${days.join(', ')}`,
    actionSummary: scene
      ? `Chạy kịch bản "${scene.name}"`
      : cleanText(req.body?.actionSummary, 100) || 'Thực thi lịch hẹn',
    sceneId: scene?.id,
  };
  state.automations.unshift(auto);
  saveHubState(uid, state);
  res.status(201).json({ automation: auto, state });
});

app.patch('/api/automations/:id', (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const id = String(req.params.id);
  const state = loadHubState(uid);
  const target = state.automations.find((a) => a.id === id);
  if (!target) {
    res.status(404).json({ error: 'Không tìm thấy quy tắc.' });
    return;
  }
  if (typeof req.body?.enabled === 'boolean') {
    target.enabled = req.body.enabled;
  }
  saveHubState(uid, state);
  res.json({ automation: target, state });
});

app.delete('/api/automations/:id', (req: Request, res: Response) => {
  const uid = getAuthUid(res);
  const id = String(req.params.id);
  const state = loadHubState(uid);
  state.automations = state.automations.filter((a) => a.id !== id);
  saveHubState(uid, state);
  res.json({ state });
});

app.get('/apk-auth', (_req: Request, res: Response) => {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  let firebaseCfgJson = '{}';
  try {
    firebaseCfgJson = fs.readFileSync(cfgPath, 'utf8');
  } catch {
    res.status(500).send('Missing firebase-applet-config.json');
    return;
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Đăng nhập Google - MÁY TÍNH MŨI NÉ</title>
    <style>
      body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0a0d12;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;padding:20px}
      .card{width:100%;max-width:400px;background:#12161d;border:1px solid rgba(255,255,255,.1);border-radius:24px;padding:28px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.5)}
      h1{font-size:18px;margin:0 0 6px}
      p{font-size:13px;color:#94a3b8;line-height:1.5;margin:0 0 22px}
      button,a.btn{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;box-sizing:border-box;border:0;border-radius:14px;padding:13px 16px;font-size:14px;font-weight:600;cursor:pointer;text-decoration:none}
      #loginBtn{background:#fff;color:#0f172a}
      #backBtn{display:none;background:#f59e0b;color:#0f172a;margin-top:12px}
      #status{margin-top:14px;font-size:12px;color:#cbd5e1;word-break:break-word}
      .err{color:#fda4af!important}
    </style>
  </head>
  <body>
    <div class="card">
      <h1>MÁY TÍNH MŨI NÉ</h1>
      <p>Xác thực tài khoản Google an toàn qua trình duyệt để quay lại ứng dụng Android.</p>
      <button id="loginBtn" type="button">Tiếp tục đăng nhập Google</button>
      <a id="backBtn" class="btn" href="#">Quay lại ứng dụng</a>
      <div id="status"></div>
    </div>
    <script type="module">
      import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
      import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';

      const firebaseConfig = ${firebaseCfgJson};
      const app = initializeApp(firebaseConfig);
      const auth = getAuth(app);
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });

      const statusEl = document.getElementById('status');
      const loginBtn = document.getElementById('loginBtn');
      const backBtn = document.getElementById('backBtn');

      function finishWithResult(result) {
        if (!result) return false;
        const cred = GoogleAuthProvider.credentialFromResult(result);
        const idToken = cred && cred.idToken;
        if (!idToken) {
          statusEl.className = 'err';
          statusEl.textContent = 'Không lấy được Google ID Token. Vui lòng thử lại.';
          return false;
        }
        const deepLink = 'com.maytinhmuine.smarthome://auth?id_token=' + encodeURIComponent(idToken);
        statusEl.className = '';
        statusEl.textContent = 'Đăng nhập thành công! Đang quay lại ứng dụng...';
        backBtn.href = deepLink;
        backBtn.style.display = 'flex';
        window.location.href = deepLink;
        return true;
      }

      getRedirectResult(auth).then(finishWithResult).catch((err) => {
        statusEl.className = 'err';
        statusEl.textContent = err?.message || 'Lỗi xác thực Google.';
      });

      loginBtn.addEventListener('click', async () => {
        statusEl.className = '';
        statusEl.textContent = 'Đang mở đăng nhập Google...';
        try {
          const res = await signInWithPopup(auth, provider);
          finishWithResult(res);
        } catch (err) {
          const code = err?.code || '';
          if (code === 'auth/popup-blocked') {
            await signInWithRedirect(auth, provider);
          } else {
            statusEl.className = 'err';
            statusEl.textContent = err?.message || 'Đăng nhập Google thất bại.';
          }
        }
      });
    </script>
  </body>
</html>`);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('App build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tuya Home server listening on http://localhost:${PORT}`);
    xiaozhiBridge.startFromEnv();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
