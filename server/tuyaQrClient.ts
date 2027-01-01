import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import type { SmartDevice, TuyaDpItem, TuyaQrSessionStatus } from '../src/types/smartHome.ts';
import { mapRawTuyaDevice } from './tuyaClient.ts';

const APIGW_BASE = 'https://apigw.iotbing.com';
const HA_CLIENT_ID = 'HA_3y9q4ak7g4ephrvke';
const HA_SCHEMA = 'haauthorize';
const NONCE_ALPHABET = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678';
const QR_SESSIONS_DIR = path.resolve(process.cwd(), 'data', 'qr-sessions');
const SAFE_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const ALLOWED_HOST_SUFFIXES = [
  '.iotbing.com',
  '.tuyaus.com',
  '.tuyaeu.com',
  '.tuyacn.com',
  '.tuyain.com',
  '.tuya.com',
];

interface PendingQrAuth {
  ownerUid: string;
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
const sessionsByUid = new Map<string, ActiveQrSession>();

function getSessionFilePath(ownerUid: string): string {
  if (!SAFE_UID_REGEX.test(ownerUid)) {
    throw new Error('Mã người dùng không hợp lệ.');
  }
  const resolvedBase = path.resolve(QR_SESSIONS_DIR);
  const target = path.resolve(resolvedBase, `${ownerUid}.json`);
  if (!target.startsWith(resolvedBase + path.sep)) {
    throw new Error('Đường dẫn phiên QR không hợp lệ.');
  }
  return target;
}

function getActiveSession(ownerUid: string): ActiveQrSession | null {
  const cached = sessionsByUid.get(ownerUid);
  if (cached) return cached;
  try {
    const filePath = getSessionFilePath(ownerUid);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as ActiveQrSession;
    if (parsed && typeof parsed.accessToken === 'string' && typeof parsed.endpointBase === 'string') {
      sessionsByUid.set(ownerUid, parsed);
      return parsed;
    }
  } catch {
    // ignore corrupt/unreadable session cache
  }
  return null;
}

function setActiveSession(ownerUid: string, session: ActiveQrSession | null): void {
  const filePath = getSessionFilePath(ownerUid);
  if (!session) {
    sessionsByUid.delete(ownerUid);
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
    return;
  }
  sessionsByUid.set(ownerUid, session);
  try {
    if (!fs.existsSync(QR_SESSIONS_DIR)) {
      fs.mkdirSync(QR_SESSIONS_DIR, { recursive: true });
    }
    const tmp = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(session, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch {
    // keep in-memory session even if disk write fails
  }
}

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

export function getQrSessionStatus(ownerUid: string): TuyaQrSessionStatus {
  const session = getActiveSession(ownerUid);
  if (!session) {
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
    username: session.username || 'Tài khoản Tuya',
    endpointHost: session.endpointBase,
    connectedAt: session.connectedAt,
    expiresAtMs: session.expiresAtMs,
  };
}

export function clearQrSession(ownerUid: string) {
  setActiveSession(ownerUid, null);
}

function isValidUserCode(code: string): boolean {
  return /^[A-Za-z0-9]{4,32}$/.test(code);
}

interface QrApiResponse<T> {
  success?: boolean;
  result?: T;
  code?: number | string;
  msg?: string;
  t?: number;
}

// --- Crypto helpers matching tuya-device-sharing-sdk (CustomerApi) ---

function randomNonce(length = 12): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += NONCE_ALPHABET[crypto.randomInt(0, NONCE_ALPHABET.length)];
  }
  return out;
}

function md5Hex(input: string): string {
  return crypto.createHash('md5').update(input, 'utf8').digest('hex');
}

function deriveSecret(rid: string, sid: string, hashKey: string): string {
  let message = hashKey;
  const mod = 16;
  if (sid) {
    const len = Math.min(sid.length, mod);
    let ecode = '';
    for (let i = 0; i < len; i += 1) {
      const idx = sid.charCodeAt(i) % mod;
      ecode += sid[idx] ?? '';
    }
    message += `_${ecode}`;
  }
  const digestHex = crypto
    .createHmac('sha256', Buffer.from(rid, 'utf8'))
    .update(Buffer.from(message, 'utf8'))
    .digest('hex');
  return digestHex.slice(0, 16);
}

function aesGcmEncrypt(rawData: string, secret: string): string {
  const nonceStr = randomNonce(12);
  const nonceBuf = Buffer.from(nonceStr, 'utf8');
  const keyBuf = Buffer.from(secret, 'utf8');
  const cipher = crypto.createCipheriv('aes-128-gcm', keyBuf, nonceBuf);
  const encrypted = Buffer.concat([cipher.update(rawData, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const cipherWithTag = Buffer.concat([encrypted, authTag]);
  return nonceBuf.toString('base64') + cipherWithTag.toString('base64');
}

function aesGcmDecrypt(cipherData: string, secret: string): string {
  const raw = Buffer.from(cipherData, 'base64');
  if (raw.length < 28) {
    throw new Error('Dữ liệu mã hóa từ Tuya không hợp lệ.');
  }
  const nonceBuf = raw.subarray(0, 12);
  const tagBuf = raw.subarray(raw.length - 16);
  const ciphertextBuf = raw.subarray(12, raw.length - 16);
  const keyBuf = Buffer.from(secret, 'utf8');
  const decipher = crypto.createDecipheriv('aes-128-gcm', keyBuf, nonceBuf);
  decipher.setAuthTag(tagBuf);
  const decrypted = Buffer.concat([decipher.update(ciphertextBuf), decipher.final()]);
  return decrypted.toString('utf8');
}

function computeRestfulSign(
  hashKey: string,
  queryEncdata: string,
  bodyEncdata: string,
  headers: Record<string, string>
): string {
  const orderedKeys = ['X-appKey', 'X-requestId', 'X-sid', 'X-time', 'X-token'];
  const headerParts: string[] = [];
  for (const key of orderedKeys) {
    const val = headers[key];
    if (val) {
      headerParts.push(`${key}=${val}`);
    }
  }
  let signStr = headerParts.join('||');
  if (queryEncdata) signStr += queryEncdata;
  if (bodyEncdata) signStr += bodyEncdata;
  return crypto
    .createHmac('sha256', Buffer.from(hashKey, 'utf8'))
    .update(Buffer.from(signStr, 'utf8'))
    .digest('hex');
}

// --- QR Login Flow ---

export async function startQrLogin(
  ownerUid: string,
  rawUserCode: string
): Promise<{
  token: string;
  qrUri: string;
  qrImageDataUrl: string;
  expiresInSec: number;
}> {
  purgeExpiredPending();
  const userCode = rawUserCode.trim();
  if (!isValidUserCode(userCode)) {
    throw new Error(
      'User Code không hợp lệ (chỉ gồm 4–32 chữ và số trong app Smart Life / Tuya Smart).'
    );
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
    ownerUid,
    token,
    userCode,
    createdAtMs: now,
    expiresAtMs: now + expiresInSec * 1000,
  });

  return { token, qrUri, qrImageDataUrl, expiresInSec };
}

export async function pollQrLogin(
  ownerUid: string,
  token: string
): Promise<
  | { status: 'pending' }
  | { status: 'expired'; message: string }
  | { status: 'connected'; qrSession: TuyaQrSessionStatus }
> {
  purgeExpiredPending();
  const pending = pendingQrs.get(token);
  if (!pending || pending.ownerUid !== ownerUid) {
    return { status: 'expired', message: 'Mã QR đã hết hạn. Vui lòng tạo mã mới.' };
  }

  const qs = new URLSearchParams({
    clientid: HA_CLIENT_ID,
    usercode: pending.userCode,
  });
  const url = `${APIGW_BASE}/v1.0/m/life/home-assistant/qrcode/tokens/${encodeURIComponent(token)}?${qs.toString()}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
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
    return { status: 'pending' };
  }

  const res = data.result;
  const endpointBase = sanitizeEndpointBase(res.endpoint);
  const serverTimeMs = typeof data.t === 'number' && Number.isFinite(data.t) ? data.t : Date.now();
  const expireSec = Math.max(60, Number(res.expire_time) || 7200);

  setActiveSession(ownerUid, {
    accessToken,
    refreshToken: res.refresh_token || '',
    terminalId: res.terminal_id || '',
    uid: res.uid || '',
    username: res.username || pending.userCode,
    endpointBase,
    connectedAt: new Date().toISOString(),
    expiresAtMs: serverTimeMs + (expireSec - 60) * 1000,
  });
  pendingQrs.delete(token);

  return {
    status: 'connected',
    qrSession: getQrSessionStatus(ownerUid),
  };
}

// --- Authenticated & Encrypted CustomerApi Requests ---

async function ensureValidQrToken(ownerUid: string): Promise<ActiveQrSession> {
  const session = getActiveSession(ownerUid);
  if (!session) {
    throw new Error('Chưa đăng nhập Tuya bằng User Code / QR.');
  }
  if (Date.now() < session.expiresAtMs || !session.refreshToken) {
    return session;
  }

  const refreshed = await qrApiRequest<{
    expireTime?: number;
    expire_time?: number;
    uid?: string;
    accessToken?: string;
    access_token?: string;
    refreshToken?: string;
    refresh_token?: string;
  }>(ownerUid, 'GET', `/v1.0/m/token/${encodeURIComponent(session.refreshToken)}`, {
    skipRefresh: true,
  });

  const nextAccess = refreshed?.accessToken ?? refreshed?.access_token;
  if (!nextAccess) {
    setActiveSession(ownerUid, null);
    throw new Error('Phiên QR Tuya đã hết hạn. Vui lòng quét lại mã QR.');
  }

  const nextRefresh = refreshed.refreshToken ?? refreshed.refresh_token ?? session.refreshToken;
  const expireSec = Math.max(60, Number(refreshed.expireTime ?? refreshed.expire_time) || 7200);

  const updated: ActiveQrSession = {
    ...session,
    uid: refreshed.uid || session.uid,
    accessToken: nextAccess,
    refreshToken: nextRefresh,
    expiresAtMs: Date.now() + (expireSec - 60) * 1000,
  };
  setActiveSession(ownerUid, updated);
  return updated;
}

async function qrApiRequest<T>(
  ownerUid: string,
  method: 'GET' | 'POST',
  apiPath: string,
  options?: {
    params?: Record<string, string | number | boolean>;
    body?: Record<string, unknown>;
    skipRefresh?: boolean;
  }
): Promise<T> {
  const session = options?.skipRefresh
    ? getActiveSession(ownerUid)
    : await ensureValidQrToken(ownerUid);
  if (!session) {
    throw new Error('Chưa đăng nhập Tuya bằng User Code / QR.');
  }

  const rid = crypto.randomUUID();
  const sid = '';
  const hashKey = md5Hex(rid + session.refreshToken);
  const secret = deriveSecret(rid, sid, hashKey);

  let queryEncdata = '';
  let requestUrl = `${session.endpointBase}${apiPath}`;
  if (options?.params && Object.keys(options.params).length > 0) {
    queryEncdata = aesGcmEncrypt(JSON.stringify(options.params), secret);
    requestUrl += `?encdata=${encodeURIComponent(queryEncdata)}`;
  }

  let bodyEncdata = '';
  let requestBody: string | undefined;
  if (options?.body && Object.keys(options.body).length > 0) {
    bodyEncdata = aesGcmEncrypt(JSON.stringify(options.body), secret);
    requestBody = JSON.stringify({ encdata: bodyEncdata });
  }

  const headers: Record<string, string> = {
    'X-appKey': HA_CLIENT_ID,
    'X-requestId': rid,
    'X-sid': sid,
    'X-time': String(Date.now()),
    Accept: 'application/json',
  };
  if (session.accessToken) {
    headers['X-token'] = session.accessToken;
  }
  headers['X-sign'] = computeRestfulSign(hashKey, queryEncdata, bodyEncdata, headers);
  if (requestBody) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(requestUrl, {
    method,
    headers,
    body: requestBody,
  });

  if (!response.ok) {
    throw new Error(`Tuya QR API lỗi HTTP ${response.status}`);
  }

  const data = (await response.json()) as QrApiResponse<unknown>;
  if (!data.success) {
    throw new Error(data.msg || `Yêu cầu Tuya QR thất bại (mã ${data.code ?? 'unknown'}).`);
  }

  if (typeof data.result === 'string' && data.result.length > 0) {
    const decrypted = aesGcmDecrypt(data.result, secret);
    try {
      return JSON.parse(decrypted) as T;
    } catch {
      return decrypted as unknown as T;
    }
  }

  return data.result as T;
}

interface RawQrHome {
  ownerId?: string | number;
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
  status?: TuyaDpItem[] | Record<string, TuyaDpItem['value']>;
  dpName?: Record<string, unknown>;
  dp_name?: Record<string, unknown>;
}

async function fetchQrMultipleNames(
  ownerUid: string,
  deviceId: string
): Promise<Record<string, string>> {
  const paths = [
    `/v1.0/m/life/devices/${encodeURIComponent(deviceId)}/multiple-names`,
    `/v1.0/m/thing/${encodeURIComponent(deviceId)}/multiple-names`,
  ];
  for (const apiPath of paths) {
    try {
      const res = await qrApiRequest<
        Array<{ identifier?: string; code?: string; name?: string }> | Record<string, unknown>
      >(ownerUid, 'GET', apiPath);
      if (Array.isArray(res)) {
        const names: Record<string, string> = {};
        for (const item of res) {
          const code = (item?.identifier || item?.code || '').trim();
          const label = (item?.name || '').trim();
          if (code && label) names[code] = label.slice(0, 48);
        }
        if (Object.keys(names).length > 0) return names;
      }
    } catch {
      // Endpoint may not exist on sharing gateway for this device; ignore quietly
    }
  }
  return {};
}

export async function fetchQrDevices(
  ownerUid: string,
  defaultRoomId: string
): Promise<SmartDevice[]> {
  const homes = await qrApiRequest<RawQrHome[]>(ownerUid, 'GET', '/v1.0/m/life/users/homes');
  const homeList = Array.isArray(homes) ? homes : [];
  const allDevices: SmartDevice[] = [];
  const seen = new Set<string>();
  let lastError: Error | null = null;

  for (const h of homeList) {
    const candidateIds = Array.from(
      new Set(
        [h.ownerId, h.homeId, h.id]
          .filter((val) => val !== undefined && val !== null && String(val).trim() !== '')
          .map((val) => String(val))
      )
    );
    if (candidateIds.length === 0) continue;

    for (const homeId of candidateIds) {
      let haOk = false;
      try {
        const res = await qrApiRequest<RawQrDevice[]>(
          ownerUid,
          'GET',
          '/v1.0/m/life/ha/home/devices',
          { params: { homeId } }
        );
        if (Array.isArray(res)) {
          haOk = true;
          for (const raw of res) {
            const devId = raw?.id ? String(raw.id) : '';
            if (!devId || seen.has(devId)) continue;
            seen.add(devId);
            const mapped = mapRawTuyaDevice({ ...raw, id: devId }, defaultRoomId);
            allDevices.push({ ...mapped, source: 'tuya_qr' });
          }
        }
      } catch (err) {
        lastError =
          err instanceof Error ? err : new Error('Không tải được danh sách thiết bị từ nhà Tuya.');
      }

      // Also check the general home/devices endpoint in case a device isn't flagged for HA sharing
      try {
        const fallback = await qrApiRequest<RawQrDevice[]>(
          ownerUid,
          'GET',
          '/v1.0/m/life/home/devices',
          { params: { homeId } }
        );
        if (Array.isArray(fallback)) {
          for (const raw of fallback) {
            const devId = raw?.id ? String(raw.id) : '';
            if (!devId || seen.has(devId)) continue;
            seen.add(devId);
            const mapped = mapRawTuyaDevice({ ...raw, id: devId }, defaultRoomId);
            allDevices.push({ ...mapped, source: 'tuya_qr' });
          }
        }
      } catch (fallbackErr) {
        if (!haOk && !lastError) {
          lastError =
            fallbackErr instanceof Error
              ? fallbackErr
              : new Error('Không tải được danh sách thiết bị từ nhà Tuya.');
        }
      }

      if (haOk) break;
    }
  }

  if (allDevices.length === 0 && lastError) {
    throw lastError;
  }

  await Promise.all(
    allDevices.map(async (dev) => {
      if (dev.category === 'switch' || dev.category === 'plug') {
        const names = await fetchQrMultipleNames(ownerUid, dev.id);
        if (Object.keys(names).length > 0) {
          dev.channelNames = { ...dev.channelNames, ...names };
        }
      }
    })
  );

  return allDevices;
}

export async function sendQrDeviceCommands(
  ownerUid: string,
  deviceId: string,
  commands: TuyaDpItem[]
): Promise<boolean> {
  try {
    const res = await qrApiRequest<boolean>(
      ownerUid,
      'POST',
      `/v1.1/m/thing/${encodeURIComponent(deviceId)}/commands`,
      { body: { commands } }
    );
    return Boolean(res ?? true);
  } catch {
    const res = await qrApiRequest<boolean>(
      ownerUid,
      'POST',
      `/v1.0/m/thing/${encodeURIComponent(deviceId)}/commands`,
      { body: { commands } }
    );
    return Boolean(res ?? true);
  }
}

export async function fetchQrDeviceStatus(
  ownerUid: string,
  deviceId: string
): Promise<TuyaDpItem[]> {
  try {
    const res = await qrApiRequest<RawQrDevice[]>(
      ownerUid,
      'GET',
      '/v1.0/m/life/ha/devices/detail',
      { params: { devIds: deviceId } }
    );
    const rawStatus = Array.isArray(res) ? res[0]?.status : undefined;
    if (Array.isArray(rawStatus)) {
      return rawStatus;
    }
    if (rawStatus && typeof rawStatus === 'object') {
      return Object.entries(rawStatus).map(([code, value]) => ({ code, value }));
    }
    return [];
  } catch {
    return [];
  }
}
