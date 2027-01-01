import type { DeviceCategory, SmartDevice, TuyaDpItem } from '../types/smartHome';

export const CATEGORY_LABELS: Record<DeviceCategory, string> = {
  light: 'Đèn chiếu sáng',
  switch: 'Công tắc',
  plug: 'Ổ cắm thông minh',
  climate: 'Điều hòa',
  fan: 'Quạt',
  curtain: 'Rèm cửa',
  sensor: 'Cảm biến',
  camera: 'Camera',
  lock: 'Khóa cửa',
};

export const CATEGORY_TUYA_CODES: Record<DeviceCategory, string> = {
  light: 'dj / dd',
  switch: 'kg / tdq',
  plug: 'cz / pc',
  climate: 'kt / wk',
  fan: 'fs / kj',
  curtain: 'cl',
  sensor: 'wsdcg / pir',
  camera: 'sp',
  lock: 'ms',
};

export const DAY_OPTIONS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export function getSwitchDpCode(device: SmartDevice): string {
  const candidates =
    device.category === 'light'
      ? ['switch_led', 'switch', 'switch_1']
      : device.category === 'lock'
        ? ['lock_motor_state', 'switch']
        : ['switch_1', 'switch', 'switch_led', 'Power'];

  for (const code of candidates) {
    if (device.dps.some((dp) => dp.code === code)) {
      return code;
    }
  }

  switch (device.category) {
    case 'light':
      return 'switch_led';
    case 'switch':
    case 'plug':
      return 'switch_1';
    case 'lock':
      return 'lock_motor_state';
    default:
      return 'switch';
  }
}

export function kelvinToHex(kelvin = 4000): string {
  const k = Math.min(6500, Math.max(2700, kelvin));
  const ratio = (k - 2700) / (6500 - 2700);
  // Warm amber (#FFB86B) -> neutral daylight (#FFF4E4) -> cool white (#DCEBFF)
  const stops = [
    { r: 255, g: 186, b: 112 },
    { r: 255, g: 242, b: 222 },
    { r: 218, g: 235, b: 255 },
  ];
  const segment = ratio < 0.5 ? 0 : 1;
  const localT = ratio < 0.5 ? ratio * 2 : (ratio - 0.5) * 2;
  const a = stops[segment];
  const b = stops[segment + 1];
  const r = Math.round(a.r + (b.r - a.r) * localT);
  const g = Math.round(a.g + (b.g - a.g) * localT);
  const bl = Math.round(a.b + (b.b - a.b) * localT);
  return `rgb(${r}, ${g}, ${bl})`;
}

export function formatTimeRelative(iso?: string): string {
  if (!iso) return 'Chưa có';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Chưa có';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Vừa xong';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;
  return date.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDeviceSummary(device: SmartDevice): string {
  if (!device.online) return 'Ngoại tuyến';
  switch (device.category) {
    case 'light':
      if (!device.isOn) return 'Đã tắt';
      return `${device.brightness ?? 80}% · ${(device.colorTempK ?? 4000).toLocaleString('vi-VN')}K`;
    case 'climate':
      if (!device.isOn) return 'Đã tắt';
      return `${device.targetTemp ?? 24}°C · ${
        device.climateMode === 'dry'
          ? 'Hút ẩm'
          : device.climateMode === 'fan'
            ? 'Quạt'
            : device.climateMode === 'auto'
              ? 'Tự động'
              : 'Làm lạnh'
      }`;
    case 'curtain':
      return (device.position ?? 0) === 0
        ? 'Đã đóng'
        : `Mở ${device.position ?? 0}%`;
    case 'fan':
      return device.isOn ? `Mức gió ${device.fanSpeed ?? 2}` : 'Đã tắt';
    case 'sensor':
      return `${device.currentTemp ?? '--'}°C · ${device.humidity ?? '--'}%`;
    case 'lock':
      return device.locked ? 'Đã khóa' : 'Đang mở khóa';
    case 'plug':
      if (!device.isOn) return 'Đã tắt';
      return device.powerWatts !== undefined ? `${device.powerWatts.toFixed(0)} W` : 'Đang bật';
    default:
      return device.isOn ? 'Đang bật' : 'Đã tắt';
  }
}

export function formatDpPayload(commands: TuyaDpItem[]): string {
  return JSON.stringify({ commands }, null, 2);
}
