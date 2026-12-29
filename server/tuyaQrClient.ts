import crypto from 'node:crypto';
import QRCode from 'qrcode';
import type { SmartDevice, TuyaDpItem, TuyaQrSessionStatus } from '../src/types/smartHome.ts';
import { mapRawTuyaDevice } from './tuyaClient.ts';

const APIGW_BASE = 'https://apigw.iotbing.com';
const HA_CLIENT_ID = 'HA_3y9q4ak7g4ephrvke';
const HA_SCHEMA = 'haauthorize';

const ALLOWED_HOST_SUFFIXES = [
  '.iotbing.com',
  '.tuyaus.com',
  '.tuyaeu.com',
  '.tuyacn.com',
  '.tuyain.com',
  '.tuya.com',
];

interface PendingQrAuth {
  token: string;
  userCode: string;
  createdAtMs: number;
  expiresAtMs: number;
}

interface ActiveQrSession {
  accessToken: string;
  refreshToken: string;
  terminalId: string;
  uid: string;
  username: string;
  endpointBase: string;
  connectedAt: string;
  expiresAtMs: number;
}

const pendingQrs = new Map<string, PendingQrAuth>();
let activeSession: ActiveQrSession | null = null;

function sanitizeEndpointBase(rawEndpoint?: string): string {
  if (!rawEndpoint) return APIGW_BASE;
  const candidate = rawEndpoint.startsWith('http') ? rawEndpoint : `https://${rawEndpoint}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return APIGW_BASE;
  }
  if (parsed.protocol !== 'https:') return APIGW_BASE;
  const host = parsed.hostname.toLowerCase();
  const allowed =
    host === 'apigw.iotbing.com' ||
    ALLOWED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  if (!allowed) {
    throw new Error('Máy chủ Tuya trả về không nằm trong danh sách cho phép.');
  }
  return `https://${parsed.hostname}`;
}

function purgeExpiredPending() {
  const now = Date.now();
  for (const [k, v] of pendingQrs.entries()) {
    if (now > v.expiresAtMs) pendingQrs.delete(k);
  }
}

export function getQrSessionStatus(): TuyaQrSessionStatus {
  if (!activeSession) {
    return {
      connected: false,
      username: null,
      endpointHost: null,
      connectedAt: null,
      expiresAtMs: null,
    };
  }
  return {
    connected: true,
    username: activeSession.username || 'Tài khoản Tuya',
    endpointHost: activeSession.endpointBase,
    connectedAt: activeSession.connectedAt,
    expiresAtMs: activeSession.expiresAtMs,
  };
}

export function clearQrSession() {
  activeSession = null;
}

function isValidUserCode(code: string): boolean {
  return /^[A-Za-z0-9]{4,32}$/.test(code);
}

interface QrApiResponse<T> {
  success?: boolean;
  result?: T;
  code?: number | string;
  msg?: string;
}

export async function startQrLogin(rawUserCode: string): Promise<{
  token: string;
  qrUri: string;
  qrImageDataUrl: string;
  expiresInSec: number;
}> {
  purgeExpiredPending();
  const userCode = rawUserCode.trim();
  if (!isValidUserCode(userCode)) {
    throw new Error('User Code không hợp lệ (chỉ gồm 4–32 chữ và số trong app Smart Life / Tuya Smart).');
  }

  const qs = new URLSearchParams({
    clientid: HA_CLIENT_ID,
    usercode: userCode,
    schema: HA_SCHEMA,
  });

  const url = `${APIGW_BASE}/v1.0/m/life/home-assistant/qrcode/tokens?${qs.toString()}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Không thể yêu cầu mã QR từ Tuya (HTTP ${response.status}).`);
  }

  const data = (await response.json()) as QrApiResponse<{ qrcode?: string }>;
  const token = data.result?.qrcode;
  if (!data.success || !token) {
    throw new Error(
      data.msg ||
        'Không tạo được mã QR từ Tuya. Vui lòng kiểm tra lại User Code hoặc thử lại sau ít phút.'
    );
  }

  const qrUri = `tuyaSmart--qrLogin?token=${encodeURIComponent(token)}`;
  const qrImageDataUrl = await QRCode.toDataURL(qrUri, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 240,
    color: {
      dark: '#14171B',
      light: '#FFFFFF',
    },
  });

  const now = Date.now();
  const expiresInSec = 180;
  pendingQrs.set(token, {
    token,
    userCode,
    createdAtMs: now,
    expiresAtMs: now + expiresInSec * 1000,
  });

  return { token, qrUri, qrImageDataUrl, expiresInSec };
}

export async function pollQrLogin(token: string): Promise<
  | { status: 'pending' }
  | { status: 'expired'; message: string }
  | { status: 'connected'; qrSession: TuyaQrSessionStatus }
> {
  purgeExpiredPending();
  const pending = pendingQrs.get(token);
  if (!pending) {
    return { status: 'expired', message: 'Mã QR đã hết hạn. Vui lòng tạo mã mới.' };
  }

  const qs = new URLSearchParams({
    clientid: HA_CLIENT_ID,
    usercode: pending.userCode,
    schema: HA_SCHEMA,
  });
  const url = `${APIGW_BASE}/v1.0/m/life/home-assistant/qrcode/tokens/${encodeURIComponent(token)}?${qs.toString()}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    return { status: 'pending' };
  }

  const data = (await response.json()) as QrApiResponse<{
    access_token?: string;
    refresh_token?: string;
    expire_time?: number;
    terminal_id?: string;
    endpoint?: string;
    uid?: string;
    username?: string;
  }>;

  const accessToken = data.result?.access_token;
  if (!data.success || !data.result || !accessToken) {
    // Tuya returns success=false while waiting for mobile user confirmation
    return { status: 'pending' };
  }

  const res = data.result;
  const endpointBase = sanitizeEndpointBase(res.endpoint);
  const expireSec = Math.max(60, Number(res.expire_time) || 7200);

  activeSession = {
    accessToken,
    refreshToken: res.refresh_token || '',
    terminalId: res.terminal_id || '',
    uid: res.uid || '',
    username: res.username || pending.userCode,
    endpointBase,
    connectedAt: new Date().toISOString(),
    expiresAtMs: Date.now() + (expireSec - 60) * 1000,
  };
  pendingQrs.delete(token);

  return {
    status: 'connected',
    qrSession: getQrSessionStatus(),
  };
}

function buildQrRestHeaders(accessToken: string): Record<string, string> {
  return {
    'X-appKey': HA_CLIENT_ID,
    'X-requestId': crypto.randomUUID(),
    'X-sid': accessToken,
    'X-time': String(Date.now()),
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

async function ensureValidQrToken(): Promise<ActiveQrSession> {
  if (!activeSession) {
    throw new Error('Chưa đăng nhập Tuya bằng User Code / QR.');
  }
  if (Date.now() < activeSession.expiresAtMs || !activeSession.refreshToken) {
    return activeSession;
  }

  const url = `${activeSession.endpointBase}/v1.0/m/token/${encodeURIComponent(activeSession.refreshToken)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: buildQrRestHeaders(''),
  });
  if (!res.ok) {
    throw new Error('Phiên QR Tuya đã hết hạn. Vui lòng quét lại mã QR.');
  }
  const data = (await res.json()) as QrApiResponse<{
    access_token?: string;
    refresh_token?: string;
    expire_time?: number;
  }>;
  if (!data.success || !data.result?.access_token) {
    activeSession = null;
    throw new Error(data.msg || 'Không làm mới được phiên QR Tuya. Vui lòng quét lại mã QR.');
  }
  const expireSec = Math.max(60, Number(data.result.expire_time) || 7200);
  activeSession = {
    ...activeSession,
    accessToken: data.result.access_token,
    refreshToken: data.result.refresh_token || activeSession.refreshToken,
    expiresAtMs: Date.now() + (expireSec - 60) * 1000,
  };
  return activeSession;
}

async function qrApiRequest<T>(
  method: 'GET' | 'POST',
  apiPath: string,
  body?: Record<string, unknown>
): Promise<T> {
  const session = await ensureValidQrToken();
  const url = `${session.endpointBase}${apiPath}`;
  const response = await fetch(url, {
    method,
    headers: buildQrRestHeaders(session.accessToken),
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    throw new Error(`Tuya QR API lỗi HTTP ${response.status}`);
  }
  const data = (await response.json()) as QrApiResponse<T>;
  if (!data.success) {
    throw new Error(data.msg || `Yêu cầu Tuya QR thất bại (mã ${data.code ?? 'unknown'}).`);
  }
  return data.result as T;
}

interface RawQrHome {
  ownerId?: string;
  id?: string | number;
  homeId?: string | number;
  name?: string;
}

interface RawQrDevice {
  id: string;
  name?: string;
  customName?: string;
  category?: string;
  productName?: string;
  product_name?: string;
  online?: boolean;
  isOnline?: boolean;
  status?: TuyaDpItem[];
}

export async function fetchQrDevices(defaultRoomId: string): Promise<SmartDevice[]> {
  const homes = await qrApiRequest<RawQrHome[]>('GET', '/v1.0/m/life/users/homes');
  const homeList = Array.isArray(homes) ? homes : [];
  const allDevices: SmartDevice[] = [];
  const seen = new Set<string>();

  for (const h of homeList) {
    const homeId = h.ownerId ?? h.homeId ?? h.id;
    if (!homeId) continue;
    let rawList: RawQrDevice[] = [];
    try {
      const res = await qrApiRequest<RawQrDevice[]>(
        'GET',
        `/v1.0/m/life/ha/home/devices?homeId=${encodeURIComponent(String(homeId))}`
      );
      rawList = Array.isArray(res) ? res : [];
    } catch {
      const fallback = await qrApiRequest<RawQrDevice[]>(
        'GET',
        `/v1.0/m/life/home/devices?homeId=${encodeURIComponent(String(homeId))}`
      );
      rawList = Array.isArray(fallback) ? fallback : [];
    }

    for (const raw of rawList) {
      if (!raw?.id || seen.has(raw.id)) continue;
      seen.add(raw.id);
      const mapped = mapRawTuyaDevice(raw, defaultRoomId);
      allDevices.push({ ...mapped, source: 'tuya_qr' });
    }
  }

  return allDevices;
}

export async function sendQrDeviceCommands(
  deviceId: string,
  commands: TuyaDpItem[]
): Promise<boolean> {
  try {
    const res = await qrApiRequest<boolean>(
      'POST',
      `/v1.0/m/thing/${encodeURIComponent(deviceId)}/commands`,
      { commands }
    );
    return Boolean(res ?? true);
  } catch {
    const res = await qrApiRequest<boolean>(
      'POST',
      `/v1.0/m/life/devices/${encodeURIComponent(deviceId)}/commands`,
      { commands }
    );
    return Boolean(res ?? true);
  }
}

export async function fetchQrDeviceStatus(deviceId: string): Promise<TuyaDpItem[]> {
  try {
    const res = await qrApiRequest<{ status?: TuyaDpItem[] } | TuyaDpItem[]>(
      'GET',
      `/v1.0/m/thing/${encodeURIComponent(deviceId)}/state`
    );
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.status)) return res.status;
    return [];
  } catch {
    return [];
  }
}
