import crypto from 'node:crypto';
import type { DeviceCategory, SmartDevice, TuyaDpItem } from '../src/types/smartHome.ts';

export interface TuyaRegionInfo {
  code: string;
  label: string;
  host: string;
}

export const TUYA_REGIONS: Record<string, TuyaRegionInfo> = {
  sg: { code: 'sg', label: 'Đông Nam Á (Singapore)', host: 'https://openapi-sg.iotbing.com' },
  us: { code: 'us', label: 'Châu Mỹ (Western America)', host: 'https://openapi.tuyaus.com' },
  eu: { code: 'eu', label: 'Châu Âu (Central Europe)', host: 'https://openapi.tuyaeu.com' },
  cn: { code: 'cn', label: 'Trung Quốc (China)', host: 'https://openapi.tuyacn.com' },
  in: { code: 'in', label: 'Ấn Độ (India)', host: 'https://openapi.tuyain.com' },
  we: { code: 'we', label: 'Tây Âu (Western Europe)', host: 'https://openapi-weaz.tuyaus.com' },
};

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
}

let cachedToken: CachedToken | null = null;

function getConfig() {
  const accessId = (process.env.TUYA_ACCESS_ID ?? '').trim();
  const accessSecret = (process.env.TUYA_ACCESS_SECRET ?? '').trim();
  const regionCode = (process.env.TUYA_REGION ?? 'sg').trim().toLowerCase();
  const uid = (process.env.TUYA_UID ?? '').trim();
  const region = TUYA_REGIONS[regionCode] ?? TUYA_REGIONS.sg;
  return {
    accessId,
    accessSecret,
    uid,
    region,
    configured: Boolean(accessId && accessSecret),
  };
}

export function getTuyaConnectionStatus() {
  const cfg = getConfig();
  const masked =
    cfg.accessId.length > 6
      ? `${cfg.accessId.slice(0, 4)}••••${cfg.accessId.slice(-2)}`
      : cfg.accessId
        ? '••••••'
        : null;
  return {
    configured: cfg.configured,
    region: cfg.region.code,
    regionLabel: cfg.region.label,
    hasUid: Boolean(cfg.uid),
    endpointHost: cfg.region.host,
    accessIdMasked: masked,
  };
}

function sha256Hex(payload: string): string {
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

function hmacSha256HexUpper(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex').toUpperCase();
}

function buildCanonicalPath(rawPath: string, query?: Record<string, string | number | undefined>): string {
  if (!query) return rawPath;
  const entries = Object.entries(query)
    .filter(([, value]) => value !== undefined && value !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return rawPath;
  const qs = entries
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
  return `${rawPath}?${qs}`;
}

interface TuyaEnvelope<T> {
  success: boolean;
  result: T;
  code?: number;
  msg?: string;
  t?: number;
}

async function getAccessToken(): Promise<string> {
  const cfg = getConfig();
  if (!cfg.configured) {
    throw new Error('Chưa cấu hình TUYA_ACCESS_ID và TUYA_ACCESS_SECRET trên máy chủ.');
  }

  if (cachedToken && Date.now() < cachedToken.expiresAtMs) {
    return cachedToken.accessToken;
  }

  const path = '/v1.0/token?grant_type=1';
  const t = String(Date.now());
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const contentHash = sha256Hex('');
  const stringToSign = ['GET', contentHash, '', path].join('\n');
  const signStr = `${cfg.accessId}${t}${nonce}${stringToSign}`;
  const sign = hmacSha256HexUpper(signStr, cfg.accessSecret);

  const response = await fetch(`${cfg.region.host}${path}`, {
    method: 'GET',
    headers: {
      client_id: cfg.accessId,
      sign,
      t,
      nonce,
      sign_method: 'HMAC-SHA256',
    },
  });

  if (!response.ok) {
    throw new Error(`Không thể kết nối Tuya Cloud (HTTP ${response.status}).`);
  }

  const data = (await response.json()) as TuyaEnvelope<{
    access_token: string;
    expire_time: number;
  }>;

  if (!data.success || !data.result?.access_token) {
    throw new Error(data.msg || `Xác thực Tuya thất bại (mã ${data.code ?? 'unknown'}).`);
  }

  const expireSeconds = Math.max(60, Number(data.result.expire_time) || 7200);
  cachedToken = {
    accessToken: data.result.access_token,
    expiresAtMs: Date.now() + (expireSeconds - 60) * 1000,
  };
  return cachedToken.accessToken;
}

export async function tuyaRequest<T>(
  method: 'GET' | 'POST',
  rawPath: string,
  options?: {
    query?: Record<string, string | number | undefined>;
    body?: Record<string, unknown>;
  }
): Promise<T> {
  const cfg = getConfig();
  if (!cfg.configured) {
    throw new Error('Chưa cấu hình TUYA_ACCESS_ID và TUYA_ACCESS_SECRET trên máy chủ.');
  }

  const token = await getAccessToken();
  const canonicalPath = buildCanonicalPath(rawPath, options?.query);
  const bodyStr = options?.body ? JSON.stringify(options.body) : '';
  const contentHash = sha256Hex(bodyStr);
  const stringToSign = [method, contentHash, '', canonicalPath].join('\n');
  const t = String(Date.now());
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const signStr = `${cfg.accessId}${token}${t}${nonce}${stringToSign}`;
  const sign = hmacSha256HexUpper(signStr, cfg.accessSecret);

  const headers: Record<string, string> = {
    client_id: cfg.accessId,
    access_token: token,
    sign,
    t,
    nonce,
    sign_method: 'HMAC-SHA256',
  };
  if (bodyStr) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${cfg.region.host}${canonicalPath}`, {
    method,
    headers,
    body: bodyStr || undefined,
  });

  if (!response.ok) {
    throw new Error(`Tuya API lỗi HTTP ${response.status}`);
  }

  const data = (await response.json()) as TuyaEnvelope<T>;
  if (!data.success) {
    if (data.code === 1010) {
      cachedToken = null;
    }
    throw new Error(data.msg || `Yêu cầu Tuya API thất bại (mã ${data.code ?? 'unknown'}).`);
  }

  return data.result;
}

interface RawTuyaDevice {
  id: string;
  name?: string;
  customName?: string;
  category?: string;
  product_name?: string;
  productName?: string;
  online?: boolean;
  isOnline?: boolean;
  status?: TuyaDpItem[] | Record<string, TuyaDpItem['value']>;
  dpName?: Record<string, unknown>;
  dp_name?: Record<string, unknown>;
  channelNames?: Record<string, string>;
}

export function mapTuyaCategory(tuyaCategory: string): DeviceCategory {
  const code = tuyaCategory.toLowerCase();
  if (['dj', 'dd', 'fwd', 'dc', 'xdd', 'fsd', 'tgq', 'ykq'].includes(code)) return 'light';
  if (['kg', 'tdq', 'cjkg', 'wkg'].includes(code)) return 'switch';
  if (['cz', 'pc'].includes(code)) return 'plug';
  if (['kt', 'wk', 'wkf'].includes(code)) return 'climate';
  if (['fs', 'kj'].includes(code)) return 'fan';
  if (['cl', 'clkg', 'jdcljqr'].includes(code)) return 'curtain';
  if (['wsdcg', 'pir', 'mcs', 'rqbj', 'ywbj', 'sj', 'ldcg'].includes(code)) return 'sensor';
  if (['sp'].includes(code)) return 'camera';
  if (['ms', 'jtmspro', 'ckmkzq'].includes(code)) return 'lock';
  return 'switch';
}

function getDpValue(dps: TuyaDpItem[], ...codes: string[]): TuyaDpItem['value'] | undefined {
  for (const code of codes) {
    const found = dps.find((dp) => dp.code === code);
    if (found !== undefined) return found.value;
  }
  return undefined;
}

function normalizeChannelNames(
  rawMap: Record<string, unknown> | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawMap || typeof rawMap !== 'object') return out;
  const dpIdFallback: Record<string, string> = {
    '1': 'switch_1',
    '2': 'switch_2',
    '3': 'switch_3',
    '4': 'switch_4',
  };
  for (const [key, val] of Object.entries(rawMap)) {
    if (typeof val !== 'string') continue;
    const trimmed = val.trim();
    if (!trimmed) continue;
    const mappedCode = dpIdFallback[key] ?? key;
    if (/^(switch(_[1-8]|_led|_usb[1-4])?|Power)$/.test(mappedCode)) {
      out[mappedCode] = trimmed.slice(0, 48);
    }
  }
  return out;
}

export function mapRawTuyaDevice(raw: RawTuyaDevice, defaultRoomId: string): SmartDevice {
  const tuyaCategory = raw.category || 'kg';
  const category = mapTuyaCategory(tuyaCategory);
  const dps: TuyaDpItem[] = Array.isArray(raw.status)
    ? raw.status
    : raw.status && typeof raw.status === 'object'
      ? Object.entries(raw.status as Record<string, TuyaDpItem['value']>).map(([code, value]) => ({
          code,
          value,
        }))
      : [];

  const switch1Val = getDpValue(dps, 'switch_led', 'switch', 'switch_1', 'Power', 'lock_motor_state');
  const switch2Val = getDpValue(dps, 'switch_2');
  const switch3Val = getDpValue(dps, 'switch_3');
  const switch4Val = getDpValue(dps, 'switch_4');
  const isOn =
    (typeof switch1Val === 'boolean' && switch1Val) ||
    (typeof switch2Val === 'boolean' && switch2Val) ||
    (typeof switch3Val === 'boolean' && switch3Val) ||
    (typeof switch4Val === 'boolean' && switch4Val);

  const brightRaw = getDpValue(dps, 'bright_value_v2', 'bright_value');
  const brightness =
    typeof brightRaw === 'number'
      ? brightRaw > 100
        ? Math.round((brightRaw / 1000) * 100)
        : Math.round(brightRaw)
      : category === 'light'
        ? 80
        : undefined;

  const tempRaw = getDpValue(dps, 'temp_value_v2', 'temp_value');
  const colorTempK =
    typeof tempRaw === 'number'
      ? Math.round(2700 + (Math.min(1000, Math.max(0, tempRaw)) / 1000) * 3800)
      : category === 'light'
        ? 4000
        : undefined;

  const setTempRaw = getDpValue(dps, 'temp_set', 'temp_set_f');
  const targetTemp =
    typeof setTempRaw === 'number'
      ? setTempRaw > 60
        ? Number((setTempRaw / 10).toFixed(1))
        : setTempRaw
      : category === 'climate'
        ? 24
        : undefined;

  const curTempRaw = getDpValue(dps, 'temp_current', 'va_temperature');
  const currentTemp =
    typeof curTempRaw === 'number'
      ? curTempRaw > 60
        ? Number((curTempRaw / 10).toFixed(1))
        : curTempRaw
      : undefined;

  const humRaw = getDpValue(dps, 'humidity_value', 'va_humidity');
  const humidity = typeof humRaw === 'number' ? Math.round(humRaw) : undefined;

  const powerRaw = getDpValue(dps, 'cur_power');
  const powerWatts =
    typeof powerRaw === 'number' ? Number((powerRaw / 10).toFixed(1)) : undefined;

  const percentRaw = getDpValue(dps, 'percent_control', 'percent_state');
  const position =
    typeof percentRaw === 'number'
      ? Math.min(100, Math.max(0, Math.round(percentRaw)))
      : category === 'curtain'
        ? 50
        : undefined;

  const batteryRaw = getDpValue(dps, 'battery_percentage', 'residual_electricity');
  const battery = typeof batteryRaw === 'number' ? Math.round(batteryRaw) : undefined;

  const motionRaw = getDpValue(dps, 'pir', 'doorcontact_state');
  const triggered =
    motionRaw === 'pir' || motionRaw === true
      ? true
      : motionRaw === 'none' || motionRaw === false
        ? false
        : undefined;

  const channelNames = {
    ...normalizeChannelNames(raw.dp_name),
    ...normalizeChannelNames(raw.dpName),
    ...normalizeChannelNames(raw.channelNames),
  };

  return {
    id: raw.id,
    name: raw.customName || raw.name || 'Thiết bị Tuya',
    roomId: defaultRoomId,
    category,
    tuyaCategory,
    productName: raw.productName || raw.product_name || 'Thiết bị Tuya Smart',
    online: Boolean(raw.online ?? raw.isOnline ?? true),
    isOn,
    source: 'tuya_cloud',
    brightness,
    colorTempK,
    targetTemp,
    currentTemp,
    humidity,
    powerWatts,
    position,
    battery,
    triggered,
    locked: category === 'lock' ? !isOn : undefined,
    fanSpeed: category === 'fan' ? 2 : undefined,
    climateMode: category === 'climate' ? 'cool' : undefined,
    ...(Object.keys(channelNames).length > 0 ? { channelNames } : {}),
    dps,
    updatedAt: new Date().toISOString(),
  };
}

async function fetchTuyaDeviceMultipleNames(deviceId: string): Promise<Record<string, string>> {
  try {
    const list = await tuyaRequest<Array<{ identifier?: string; code?: string; name?: string }>>(
      'GET',
      `/v1.0/devices/${encodeURIComponent(deviceId)}/multiple-names`
    );
    if (!Array.isArray(list)) return {};
    const names: Record<string, string> = {};
    for (const item of list) {
      const code = (item?.identifier || item?.code || '').trim();
      const label = (item?.name || '').trim();
      if (code && label) {
        names[code] = label.slice(0, 48);
      }
    }
    return names;
  } catch {
    return {};
  }
}

export async function fetchTuyaDevices(defaultRoomId: string): Promise<SmartDevice[]> {
  const cfg = getConfig();
  if (!cfg.configured) {
    throw new Error('Chưa cấu hình TUYA_ACCESS_ID và TUYA_ACCESS_SECRET.');
  }

  let rawDevices: RawTuyaDevice[] = [];

  if (cfg.uid) {
    const result = await tuyaRequest<RawTuyaDevice[]>('GET', `/v1.0/users/${encodeURIComponent(cfg.uid)}/devices`);
    rawDevices = Array.isArray(result) ? result : [];
  } else {
    try {
      const result = await tuyaRequest<{ list?: RawTuyaDevice[] } | RawTuyaDevice[]>(
        'GET',
        '/v1.0/iot-01/associated-users/devices',
        { query: { size: 50 } }
      );
      if (Array.isArray(result)) {
        rawDevices = result;
      } else if (Array.isArray(result?.list)) {
        rawDevices = result.list;
      }
    } catch {
      const fallback = await tuyaRequest<RawTuyaDevice[]>(
        'GET',
        '/v2.0/cloud/thing/device',
        { query: { page_size: 20 } }
      );
      rawDevices = Array.isArray(fallback) ? fallback : [];
    }
  }

  const mapped = rawDevices.map((item) => mapRawTuyaDevice(item, defaultRoomId));
  await Promise.all(
    mapped.map(async (dev) => {
      if (dev.category === 'switch' || dev.category === 'plug') {
        const names = await fetchTuyaDeviceMultipleNames(dev.id);
        if (Object.keys(names).length > 0) {
          dev.channelNames = { ...dev.channelNames, ...names };
        }
      }
    })
  );
  return mapped;
}

export async function fetchTuyaDeviceById(deviceId: string, defaultRoomId: string): Promise<SmartDevice> {
  const detail = await tuyaRequest<RawTuyaDevice>('GET', `/v1.0/iot-03/devices/${encodeURIComponent(deviceId)}`);
  let statusList: TuyaDpItem[] = Array.isArray(detail.status) ? detail.status : [];
  try {
    const liveStatus = await tuyaRequest<TuyaDpItem[]>(
      'GET',
      `/v1.0/iot-03/devices/${encodeURIComponent(deviceId)}/status`
    );
    if (Array.isArray(liveStatus)) {
      statusList = liveStatus;
    }
  } catch {
    // Use status bundled with detail response if status call is restricted
  }
  const channelNames = await fetchTuyaDeviceMultipleNames(detail.id || deviceId);
  return mapRawTuyaDevice(
    { ...detail, id: detail.id || deviceId, status: statusList, channelNames },
    defaultRoomId
  );
}

export async function sendTuyaDeviceCommands(deviceId: string, commands: TuyaDpItem[]): Promise<boolean> {
  const result = await tuyaRequest<boolean>(
    'POST',
    `/v1.0/iot-03/devices/${encodeURIComponent(deviceId)}/commands`,
    { body: { commands } }
  );
  return Boolean(result);
}

export async function fetchTuyaDeviceStatus(deviceId: string): Promise<TuyaDpItem[]> {
  const result = await tuyaRequest<TuyaDpItem[]>(
    'GET',
    `/v1.0/iot-03/devices/${encodeURIComponent(deviceId)}/status`
  );
  return Array.isArray(result) ? result : [];
}
