import { SlidersHorizontal } from 'lucide-react';
import type { SmartDevice } from '../types/smartHome';
import { formatDeviceSummary, kelvinToHex } from '../lib/deviceHelpers';
import { DeviceIcon } from './DeviceIcon';

interface DeviceCardProps {
  device: SmartDevice;
  roomName: string;
  busy?: boolean;
  onToggle: (device: SmartDevice) => void;
  onOpenDetail: (device: SmartDevice) => void;
}

export function DeviceCard({
  device,
  roomName,
  busy = false,
  onToggle,
  onOpenDetail,
}: DeviceCardProps) {
  const isSensor = device.category === 'sensor';
  const isLightActive = device.category === 'light' && device.isOn;
  const isActive = isSensor ? device.online : device.isOn;

  const iconBgStyle = isLightActive
    ? { backgroundColor: kelvinToHex(device.colorTempK ?? 3800) }
    : undefined;

  return (
    <div
      className={`group relative flex flex-col justify-between rounded-xl border p-5 transition-colors duration-150 ${
        isActive
          ? 'bg-white border-[#DCE1DF] dark:bg-[#181B20] dark:border-[#2C333C]'
          : 'bg-[#FBFBFA] border-[#E8EAE9] dark:bg-[#14171B] dark:border-[#22272F]'
      }`}
    >
      {/* Top Row: Icon + Toggle */}
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => onOpenDetail(device)}
          aria-label={`Mở điều khiển chi tiết ${device.name}`}
          style={iconBgStyle}
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0E6B6E] ${
            isLightActive
              ? 'text-[#3A2E1F]'
              : isActive
                ? 'bg-[#0E6B6E] text-white dark:bg-[#2CA5A8] dark:text-[#0E1315]'
                : 'bg-[#EFF1F0] text-[#5B646D] dark:bg-[#22272F] dark:text-[#8E98A4]'
          }`}
        >
          <DeviceIcon category={device.category} className="w-5 h-5" />
        </button>

        {!isSensor ? (
          <button
            type="button"
            role="switch"
            aria-checked={device.isOn}
            aria-label={device.isOn ? `Tắt ${device.name}` : `Bật ${device.name}`}
            disabled={busy || !device.online}
            onClick={() => onToggle(device)}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0E6B6E] disabled:cursor-not-allowed disabled:opacity-50 ${
              device.isOn
                ? 'bg-[#0E6B6E] dark:bg-[#2CA5A8]'
                : 'bg-[#D6DADC] dark:bg-[#2E3540]'
            }`}
          >
            <span
              className={`inline-block h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                device.isOn ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        ) : (
          <span className="text-xs font-medium text-[#0E6B6E] dark:text-[#38B2AC] whitespace-nowrap">
            {device.battery !== undefined ? `Pin ${device.battery}%` : 'Đang đo'}
          </span>
        )}
      </div>

      {/* Middle Row: Device Name & Live Value */}
      <button
        type="button"
        onClick={() => onOpenDetail(device)}
        className="mt-5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0E6B6E] rounded-md"
      >
        <h3 className="font-display text-[15px] font-semibold leading-snug text-[#171A1D] dark:text-[#EEF0F2] truncate">
          {device.name}
        </h3>
        <p className="mt-1 text-sm font-medium text-[#0E6B6E] dark:text-[#38B2AC] tabular-nums truncate">
          {formatDeviceSummary(device)}
        </p>
      </button>

      {/* Bottom Row: Unboxed Metadata + Detail Affordance */}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#F0F2F1] pt-3 dark:border-[#232830]">
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-[#646E78] dark:text-[#8E98A4]">
          <span className="truncate">{roomName}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">
            {device.source === 'tuya_cloud'
              ? 'Tuya Cloud'
              : device.source === 'tuya_qr'
                ? 'Tuya QR'
                : 'Mẫu'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onOpenDetail(device)}
          aria-label={`Tùy chỉnh ${device.name}`}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#646E78] transition-colors hover:bg-[#F2F4F3] hover:text-[#171A1D] dark:text-[#8E98A4] dark:hover:bg-[#232830] dark:hover:text-[#EEF0F2]"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
