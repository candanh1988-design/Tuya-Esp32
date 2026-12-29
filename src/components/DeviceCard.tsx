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
      className={`group relative flex flex-col justify-between rounded-[20px] border p-4.5 transition-all duration-150 ${
        isActive
          ? 'bg-white border-amber-500/35 shadow-[0_6px_20px_rgba(15,23,42,0.05)] dark:bg-[#141922] dark:border-amber-400/35'
          : 'bg-white/75 border-slate-200/85 hover:border-slate-300 dark:bg-[#10141B] dark:border-white/10 dark:hover:border-white/20'
      }`}
    >
      {/* Top Row: Icon + Toggle */}
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => onOpenDetail(device)}
          aria-label={`Mở điều khiển chi tiết ${device.name}`}
          style={iconBgStyle}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${
            isLightActive
              ? 'text-[#3A2E1F]'
              : isActive
                ? 'bg-amber-500/15 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300'
                : 'bg-slate-100 text-slate-500 dark:bg-white/[0.06] dark:text-slate-400'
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
            className={`relative inline-flex h-6.5 w-11.5 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 disabled:cursor-not-allowed disabled:opacity-50 ${
              device.isOn
                ? 'bg-amber-500 dark:bg-amber-400'
                : 'bg-slate-300/90 dark:bg-white/15'
            }`}
          >
            <span
              className={`inline-block h-5.5 w-5.5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                device.isOn ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        ) : (
          <span className="text-xs font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap tabular-nums">
            {device.battery !== undefined ? `Pin ${device.battery}%` : 'Đang đo'}
          </span>
        )}
      </div>

      {/* Middle Row: Device Name & Live Value */}
      <button
        type="button"
        onClick={() => onOpenDetail(device)}
        className="mt-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 rounded-md"
      >
        <h3 className="font-display text-[14px] font-semibold leading-snug text-slate-900 dark:text-slate-100 truncate">
          {device.name}
        </h3>
        <p className="mt-0.5 text-xs font-medium text-slate-600 dark:text-slate-400 tabular-nums truncate">
          {formatDeviceSummary(device)}
        </p>
      </button>

      {/* Bottom Row: Unboxed Metadata + Detail Affordance */}
      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-white/[0.07]">
        <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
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
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
