export type DeviceCategory =
  | 'light'
  | 'switch'
  | 'plug'
  | 'climate'
  | 'fan'
  | 'curtain'
  | 'sensor'
  | 'camera'
  | 'lock';

export type DeviceSource = 'tuya_cloud' | 'tuya_qr' | 'local';

export interface TuyaDpItem {
  code: string;
  value: boolean | number | string | Record<string, unknown>;
}

export interface SmartDevice {
  id: string;
  name: string;
  roomId: string;
  category: DeviceCategory;
  tuyaCategory: string;
  productName: string;
  online: boolean;
  isOn: boolean;
  source: DeviceSource;
  /** Brightness 10..100 for lighting */
  brightness?: number;
  /** Color temperature 2700..6500K for lighting */
  colorTempK?: number;
  /** Hex color for RGB lighting */
  colorHex?: string;
  /** Target temperature °C for climate */
  targetTemp?: number;
  /** Current measured temperature °C */
  currentTemp?: number;
  /** Current humidity % */
  humidity?: number;
  /** AC mode */
  climateMode?: 'cool' | 'dry' | 'fan' | 'auto';
  /** Fan speed level 1..4 */
  fanSpeed?: number;
  /** Curtain openness 0..100 */
  position?: number;
  /** Measured power draw in Watts (optional) */
  powerWatts?: number;
  /** Lock state */
  locked?: boolean;
  /** Motion detected / contact open for sensors */
  triggered?: boolean;
  /** Battery level % for sensors/locks */
  battery?: number;
  /** Per-channel custom names synced from Tuya (e.g. switch_1, switch_2) */
  channelNames?: Record<string, string>;
  /** Raw Tuya DP array */
  dps: TuyaDpItem[];
  updatedAt: string;
}

export interface Room {
  id: string;
  name: string;
  imageUrl?: string;
  description: string;
  floor: string;
}

export interface SceneAction {
  deviceId: string;
  commands: TuyaDpItem[];
  summary: string;
}

export interface SmartScene {
  id: string;
  name: string;
  description: string;
  icon: 'sun' | 'moon' | 'film' | 'briefcase' | 'shield' | 'coffee';
  tuyaSceneId?: string;
  tuyaHomeId?: string;
  actions: SceneAction[];
  lastRunAt?: string;
}

export type AutomationTriggerType = 'schedule' | 'sensor' | 'power';

export interface AutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  triggerType: AutomationTriggerType;
  /** e.g. "06:30" for schedule */
  time?: string;
  days?: string[];
  /** e.g. device id for sensor trigger */
  triggerDeviceId?: string;
  conditionText: string;
  actionSummary: string;
  sceneId?: string;
  targetDeviceId?: string;
  targetCommands?: TuyaDpItem[];
}

export interface CommandLogEntry {
  id: string;
  deviceId: string;
  deviceName: string;
  commands: TuyaDpItem[];
  transport: 'tuya_cloud' | 'tuya_qr' | 'local';
  timestamp: string;
  ok: boolean;
  message: string;
}

export interface HubState {
  homeName: string;
  rooms: Room[];
  devices: SmartDevice[];
  scenes: SmartScene[];
  automations: AutomationRule[];
  recentCommands: CommandLogEntry[];
  lastSyncedAt?: string;
}

export interface TuyaQrSessionStatus {
  connected: boolean;
  username: string | null;
  endpointHost: string | null;
  connectedAt: string | null;
  expiresAtMs: number | null;
}

export interface TuyaConnectionStatus {
  configured: boolean;
  region: string;
  regionLabel: string;
  hasUid: boolean;
  endpointHost: string;
  accessIdMasked: string | null;
  qrSession: TuyaQrSessionStatus;
}

export interface TuyaRegionOption {
  code: string;
  label: string;
  host: string;
}

export interface XiaozhiStatus {
  configured: boolean;
  source: 'env' | 'manual' | null;
  state: 'disconnected' | 'connecting' | 'connected' | 'error';
  host: string | null;
  tokenTail: string | null;
  connectedAt: string | null;
  lastError: string | null;
  lastToolCall: {
    name: string;
    summary: string;
    at: string;
    ok: boolean;
  } | null;
  tools: { name: string; description: string }[];
}

