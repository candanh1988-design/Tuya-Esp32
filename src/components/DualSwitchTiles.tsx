import { useState } from 'react';
import { Check, Fan, Lightbulb, Pencil, Power, SlidersHorizontal, X } from 'lucide-react';
import type { SmartDevice, TuyaDpItem } from '../types/smartHome';

export interface SwitchChannelTileData {
  key: string;
  device: SmartDevice;
  dpCode: string;
  channelIndex: 0 | 1;
  gpioHint?: string;
  defaultLabel: string;
  isOn: boolean;
}

/**
 * Extract 1 to 4 tactile button channels from any switch/plug/light device.
 * Any multi-channel board (switch_1..switch_4) expands into independent buttons.
 */
export function extractSwitchChannels(
  device: SmartDevice,
  isMtmn2ChHint = false
): SwitchChannelTileData[] {
  const switchCodes = ['switch_1', 'switch_2', 'switch_3', 'switch_4'] as const;
  const presentMultiDps = switchCodes
    .map((code, idx) => ({
      code,
      idx,
      dp: device.dps.find((d) => d.code === code),
    }))
    .filter((entry) => Boolean(entry.dp));

  if (presentMultiDps.length >= 2) {
    return presentMultiDps.map(({ code, idx, dp }) => ({
      key: `${device.id}:${code}`,
      device,
      dpCode: code,
      channelIndex: (idx % 2 === 0 ? 0 : 1) as 0 | 1,
      gpioHint: device.source === 'local' ? `G${idx}` : `DP${idx + 1}`,
      defaultLabel: device.channelNames?.[code]?.trim() || `Nút ${idx + 1}`,
      isOn: dp?.value === true,
    }));
  }

  const dp1 = device.dps.find((d) => d.code === 'switch_1');
  const dp2 = device.dps.find((d) => d.code === 'switch_2');
  const hasTwoChannelsHint =
    device.category === 'switch' &&
    (isMtmn2ChHint ||
      device.productName.toLowerCase().includes('2ch') ||
      device.productName.toLowerCase().includes('2 nút') ||
      device.name.toLowerCase().includes('2ch') ||
      device.name.toLowerCase().includes('2 nút'));

  if (hasTwoChannelsHint) {
    return [
      {
        key: `${device.id}:switch_1`,
        device,
        dpCode: 'switch_1',
        channelIndex: 0,
        gpioHint: device.source === 'local' ? 'G0' : 'DP1',
        defaultLabel: device.channelNames?.switch_1?.trim() || 'Nút 1',
        isOn: dp1 ? dp1.value === true : device.isOn,
      },
      {
        key: `${device.id}:switch_2`,
        device,
        dpCode: 'switch_2',
        channelIndex: 1,
        gpioHint: device.source === 'local' ? 'G1' : 'DP2',
        defaultLabel: device.channelNames?.switch_2?.trim() || 'Nút 2',
        isOn: dp2 ? dp2.value === true : false,
      },
    ];
  }

  const singleDpCode =
    device.category === 'light'
      ? device.dps.find((d) => d.code === 'switch_led')
        ? 'switch_led'
        : device.dps.find((d) => d.code === 'switch')
          ? 'switch'
          : 'switch_led'
      : device.dps.find((d) => d.code === 'switch_1')
        ? 'switch_1'
        : device.dps.find((d) => d.code === 'switch')
          ? 'switch'
          : device.category === 'plug'
            ? 'switch_1'
            : 'switch';

  const singleDp = device.dps.find((d) => d.code === singleDpCode);

  return [
    {
      key: `${device.id}:${singleDpCode}`,
      device,
      dpCode: singleDpCode,
      channelIndex: device.category === 'light' ? 1 : 0,
      gpioHint: device.category === 'light' && device.brightness ? `${device.brightness}%` : undefined,
      defaultLabel: device.channelNames?.[singleDpCode]?.trim() || device.name,
      isOn: singleDp ? singleDp.value === true : device.isOn,
    },
  ];
}

interface TactileSwitchTileProps {
  channel: SwitchChannelTileData;
  customLabel?: string;
  boardBadge?: string;
  busy?: boolean;
  onToggle: (device: SmartDevice, commands: TuyaDpItem[]) => void;
  onRenameChannel: (channelKey: string, nextLabel: string) => void;
  onOpenDetail: (device: SmartDevice) => void;
}

export function TactileSwitchTile({
  channel,
  customLabel,
  boardBadge,
  busy = false,
  onToggle,
  onRenameChannel,
  onOpenDetail,
}: TactileSwitchTileProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const displayName = customLabel?.trim() || channel.defaultLabel;
  const isCyan = channel.channelIndex === 0;
  const isOn = channel.isOn;
  const offline = !channel.device.online;

  const Icon =
    channel.device.category === 'fan'
      ? Fan
      : channel.channelIndex === 1 || channel.device.category === 'light'
        ? Lightbulb
        : Power;

  const cardClasses = isOn
    ? isCyan
      ? 'border-[#0284C7]/40 bg-gradient-to-br from-[#E0F4FD]/95 via-[#CBEAF9]/92 to-[#F0F9FF]/95 shadow-[0_12px_30px_rgba(2,132,199,0.14)] dark:border-[#38BDF8]/55 dark:from-[#0E7499]/80 dark:via-[#0A4E6E]/78 dark:to-[#0A2B3D]/84 dark:shadow-[0_14px_34px_rgba(14,165,233,0.18)]'
      : 'border-[#D97706]/40 bg-gradient-to-br from-[#FEF3D1]/95 via-[#FDE6A8]/92 to-[#FFFBEB]/95 shadow-[0_12px_30px_rgba(217,119,6,0.14)] dark:border-[#FBBF24]/55 dark:from-[#A8650A]/80 dark:via-[#75460B]/80 dark:to-[#3A2408]/84 dark:shadow-[0_14px_34px_rgba(245,158,11,0.18)]'
    : 'border-slate-200/90 bg-white/82 shadow-sm hover:border-slate-300 dark:border-white/12 dark:bg-[#131820]/74 dark:hover:border-white/22';

  const iconBoxClasses = isOn
    ? isCyan
      ? 'bg-[#0284C7]/14 text-[#0369A1] dark:bg-[#0B2B3C]/65 dark:text-[#7DD3FC]'
      : 'bg-[#D97706]/16 text-[#B45309] dark:bg-[#3A2508]/65 dark:text-[#FCD34D]'
    : 'bg-slate-100/90 text-slate-500 dark:bg-white/[0.08] dark:text-slate-300';

  const bottomBarClasses = isOn
    ? isCyan
      ? 'bg-[#0284C7] dark:bg-[#38BDF8] shadow-[0_0_12px_rgba(56,189,248,0.65)]'
      : 'bg-[#D97706] dark:bg-[#FBBF24] shadow-[0_0_12px_rgba(251,191,36,0.65)]'
    : 'bg-slate-300/80 dark:bg-white/20';

  const statusText = offline
    ? 'Ngoại tuyến'
    : isOn
      ? 'Đang bật'
      : 'Đã tắt';

  const commitRename = () => {
    const trimmed = draft.trim();
    if (trimmed) onRenameChannel(channel.key, trimmed);
    setEditing(false);
  };

  return (
    <div
      className={`group relative flex min-h-[178px] sm:min-h-[192px] flex-col justify-between overflow-hidden rounded-[20px] border p-4 backdrop-blur-md transition-all duration-200 select-none ${cardClasses} ${
        offline ? 'opacity-65' : ''
      }`}
    >
      {/* Top Row: Icon + Compact Tactile Switch */}
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          disabled={busy || offline}
          onClick={() => onToggle(channel.device, [{ code: channel.dpCode, value: !isOn }])}
          aria-label={isOn ? `Tắt ${displayName}` : `Bật ${displayName}`}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-transform duration-150 active:scale-95 ${iconBoxClasses}`}
        >
          <Icon className="h-4 w-4" />
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          aria-label={isOn ? `Tắt ${displayName}` : `Bật ${displayName}`}
          disabled={busy || offline}
          onClick={() => onToggle(channel.device, [{ code: channel.dpCode, value: !isOn }])}
          className={`relative inline-flex h-6 w-10.5 shrink-0 cursor-pointer items-center rounded-full border p-0.5 transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 disabled:cursor-not-allowed disabled:opacity-50 ${
            isOn
              ? isCyan
                ? 'border-[#0284C7]/45 bg-[#0284C7]/20 dark:border-[#38BDF8]/50 dark:bg-[#082536]/75'
                : 'border-[#D97706]/45 bg-[#D97706]/20 dark:border-[#FBBF24]/50 dark:bg-[#2F1D06]/75'
              : 'border-slate-300/90 bg-slate-200/80 dark:border-white/18 dark:bg-black/35'
          }`}
        >
          <span
            className={`flex h-4.5 w-4.5 items-center justify-center rounded-full shadow-sm transition-transform duration-200 ${
              isOn
                ? isCyan
                  ? 'translate-x-4.5 bg-[#0284C7] dark:bg-[#0C4A6E]'
                  : 'translate-x-4.5 bg-[#D97706] dark:bg-[#78350F]'
                : 'translate-x-0 bg-white dark:bg-slate-600'
            }`}
          >
            <span
              className={`h-1.5 w-0.5 rounded-full ${
                isOn
                  ? isCyan
                    ? 'bg-white dark:bg-[#7DD3FC]'
                    : 'bg-white dark:bg-[#FDE68A]'
                  : 'bg-slate-400 dark:bg-slate-300'
              }`}
            />
          </span>
        </button>
      </div>

      {/* Middle: Button Name (tap body to toggle!) */}
      <div className="mt-3">
        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              commitRename();
            }}
            className="flex items-center gap-1"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              autoFocus
              maxLength={28}
              className="w-full rounded-lg border border-slate-300 bg-white/95 px-2 py-0.5 text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none dark:border-white/25 dark:bg-[#0E1319] dark:text-white"
            />
            <button
              type="submit"
              aria-label="Lưu tên nút"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-amber-500 text-slate-950 hover:bg-amber-400"
            >
              <Check className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-label="Hủy đổi tên"
              onClick={() => setEditing(false)}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-200/80 text-slate-700 hover:bg-slate-300 dark:bg-white/10 dark:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            disabled={busy || offline}
            onClick={() => onToggle(channel.device, [{ code: channel.dpCode, value: !isOn }])}
            className="w-full text-left focus-visible:outline-none disabled:cursor-not-allowed"
          >
            <p className="font-display text-[15px] font-bold tracking-tight text-slate-900 dark:text-white truncate">
              {displayName}
            </p>
            {boardBadge && (
              <p className="mt-0.5 text-[10px] font-medium text-slate-600/90 dark:text-white/60 truncate">
                {boardBadge}
              </p>
            )}
          </button>
        )}
      </div>

      {/* Bottom hairline status + edit controls */}
      <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-slate-900/10 pt-2 dark:border-white/12">
        <div className="flex min-w-0 items-center gap-1 text-[11px] font-medium text-slate-700 dark:text-white/80">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              offline
                ? 'bg-rose-500'
                : isOn
                  ? isCyan
                    ? 'bg-[#0284C7] dark:bg-[#38BDF8]'
                    : 'bg-[#D97706] dark:bg-[#FBBF24]'
                  : 'bg-slate-400 dark:bg-white/40'
            }`}
          />
          <span className="truncate">{statusText}</span>
          {channel.gpioHint && (
            <>
              <span aria-hidden="true" className="opacity-50">
                ·
              </span>
              <span className="font-mono text-[10px] opacity-80">{channel.gpioHint}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            aria-label={`Đổi tên ${displayName}`}
            title="Đổi tên nút"
            onClick={() => {
              setDraft(displayName);
              setEditing(true);
            }}
            className="inline-flex h-7 w-7 sm:h-6 sm:w-6 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-900/8 hover:text-slate-900 active:scale-95 dark:text-white/65 dark:hover:bg-white/12 dark:hover:text-white"
          >
            <Pencil className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
          </button>
          <button
            type="button"
            aria-label={`Cài đặt ${channel.device.name}`}
            title="Chi tiết thiết bị"
            onClick={() => onOpenDetail(channel.device)}
            className="inline-flex h-7 w-7 sm:h-6 sm:w-6 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-900/8 hover:text-slate-900 active:scale-95 dark:text-white/65 dark:hover:bg-white/12 dark:hover:text-white"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
          </button>
        </div>
      </div>

      {/* Tactile active indicator bar at bottom center */}
      <span
        aria-hidden="true"
        className={`pointer-events-none mx-auto mt-2 h-0.5 w-7 rounded-full transition-all duration-200 ${bottomBarClasses}`}
      />
    </div>
  );
}
