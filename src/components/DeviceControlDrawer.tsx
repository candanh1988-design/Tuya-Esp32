import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Minus,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { Room, SmartDevice, TuyaDpItem } from '../types/smartHome';
import {
  CATEGORY_LABELS,
  formatDeviceSummary,
  formatTimeRelative,
  getSwitchDpCode,
  kelvinToHex,
} from '../lib/deviceHelpers';
import { DeviceIcon } from './DeviceIcon';

interface DeviceControlDrawerProps {
  device: SmartDevice | null;
  rooms: Room[];
  busy: boolean;
  onClose: () => void;
  onSendCommands: (deviceId: string, commands: TuyaDpItem[]) => Promise<void>;
  onUpdateMeta: (deviceId: string, payload: { name?: string; roomId?: string }) => Promise<void>;
  onRefresh: (deviceId: string) => Promise<void>;
  onDelete: (deviceId: string) => Promise<void>;
}

export function DeviceControlDrawer({
  device,
  rooms,
  busy,
  onClose,
  onSendCommands,
  onUpdateMeta,
  onRefresh,
  onDelete,
}: DeviceControlDrawerProps) {
  const [nameInput, setNameInput] = useState('');
  const [roomInput, setRoomInput] = useState('');
  const [localBrightness, setLocalBrightness] = useState(80);
  const [localTempK, setLocalTempK] = useState(4000);
  const [localPosition, setLocalPosition] = useState(0);
  const [showDpPanel, setShowDpPanel] = useState(false);
  const [copiedDp, setCopiedDp] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!device) return;
    setNameInput(device.name);
    setRoomInput(device.roomId);
    setLocalBrightness(device.brightness ?? 80);
    setLocalTempK(device.colorTempK ?? 4000);
    setLocalPosition(device.position ?? 0);
    setConfirmDelete(false);
    setCopiedDp(false);
  }, [device]);

  if (!device) return null;

  const isSensor = device.category === 'sensor';
  const switchCode = getSwitchDpCode(device);

  const handleCopyDp = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify({ id: device.id, status: device.dps }, null, 2));
      setCopiedDp(true);
      setTimeout(() => setCopiedDp(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted iframe context
    }
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) return;
    await onUpdateMeta(device.id, { name: nameInput.trim(), roomId: roomInput });
  };

  const applyBrightness = async (pct: number) => {
    const clamped = Math.min(100, Math.max(10, Math.round(pct)));
    setLocalBrightness(clamped);
    await onSendCommands(device.id, [
      { code: 'switch_led', value: true },
      { code: 'bright_value_v2', value: clamped * 10 },
    ]);
  };

  const applyColorTemp = async (kelvin: number) => {
    const clamped = Math.min(6500, Math.max(2700, Math.round(kelvin)));
    setLocalTempK(clamped);
    const tuyaScale = Math.round(((clamped - 2700) / (6500 - 2700)) * 1000);
    await onSendCommands(device.id, [
      { code: 'switch_led', value: true },
      { code: 'temp_value_v2', value: tuyaScale },
    ]);
  };

  const applyClimateTemp = async (next: number) => {
    const clamped = Math.min(32, Math.max(16, Math.round(next)));
    await onSendCommands(device.id, [
      { code: 'switch', value: true },
      { code: 'temp_set', value: clamped },
    ]);
  };

  const applyCurtainPosition = async (pos: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(pos)));
    setLocalPosition(clamped);
    await onSendCommands(device.id, [
      { code: 'percent_control', value: clamped },
    ]);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Điều khiển ${device.name}`}
    >
      <div
        className="flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-[#E6E8E7] bg-white shadow-xl dark:border-[#262B33] dark:bg-[#14171B]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#EEF0EF] p-6 dark:border-[#232830]">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              style={
                device.category === 'light' && device.isOn
                  ? { backgroundColor: kelvinToHex(localTempK) }
                  : undefined
              }
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                device.category === 'light' && device.isOn
                  ? 'text-[#3A2E1F]'
                  : device.isOn
                    ? 'bg-[#0E6B6E] text-white dark:bg-[#2CA5A8] dark:text-[#0E1315]'
                    : 'bg-[#EFF1F0] text-[#5B646D] dark:bg-[#22272F] dark:text-[#8E98A4]'
              }`}
            >
              <DeviceIcon category={device.category} className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-[#171A1D] dark:text-[#EEF0F2] truncate">
                {device.name}
              </h2>
              <p className="mt-0.5 text-xs text-[#646E78] dark:text-[#8E98A4] truncate">
                {CATEGORY_LABELS[device.category]} · {device.productName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng điều khiển"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#646E78] hover:bg-[#F2F4F3] hover:text-[#171A1D] dark:text-[#8E98A4] dark:hover:bg-[#232830] dark:hover:text-[#EEF0F2]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 p-6">
          {/* Main power / status strip */}
          <div className="flex items-center justify-between gap-4 border-b border-[#EEF0EF] pb-5 dark:border-[#232830]">
            <div>
              <p className="text-xs text-[#646E78] dark:text-[#8E98A4]">Trạng thái hiện tại</p>
              <p className="mt-0.5 font-display text-xl font-semibold text-[#171A1D] dark:text-[#EEF0F2] tabular-nums">
                {formatDeviceSummary(device)}
              </p>
              <p className="mt-1 text-xs text-[#646E78] dark:text-[#8E98A4]">
                {device.source === 'tuya_cloud'
                  ? 'Liên kết Tuya Cloud'
                  : device.source === 'tuya_qr'
                    ? 'Liên kết phiên QR Tuya'
                    : 'Thiết bị cục bộ (mẫu)'}{' '}
                · {formatTimeRelative(device.updatedAt)}
              </p>
            </div>

            {!isSensor && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onSendCommands(device.id, [
                    {
                      code: switchCode,
                      value: device.category === 'lock' ? !device.locked : !device.isOn,
                    },
                  ])
                }
                className={`px-4 py-2.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                  device.isOn
                    ? 'bg-[#0E6B6E] text-white hover:bg-[#0A5558] dark:bg-[#2CA5A8] dark:text-[#0E1315]'
                    : 'bg-[#EFF1F0] text-[#171A1D] hover:bg-[#E3E7E5] dark:bg-[#22272F] dark:text-[#EEF0F2] dark:hover:bg-[#2C333C]'
                }`}
              >
                {device.category === 'lock'
                  ? device.locked
                    ? 'Mở khóa'
                    : 'Khóa lại'
                  : device.isOn
                    ? 'Đang bật'
                    : 'Đã tắt'}
              </button>
            )}
          </div>

          {/* Multi-channel quick toggles for 2..4-button switches */}
          {(() => {
            const multiChannels = (['switch_1', 'switch_2', 'switch_3', 'switch_4'] as const)
              .map((code, idx) => ({
                code,
                idx,
                dp: device.dps.find((d) => d.code === code),
              }))
              .filter((item) => Boolean(item.dp));
            if (multiChannels.length < 2) return null;
            return (
              <div className="grid grid-cols-2 gap-3">
                {multiChannels.map((ch) => {
                  const active = ch.dp?.value === true;
                  const tone = ch.idx % 2 === 0 ? 'cyan' : 'amber';
                  const label = device.channelNames?.[ch.code]?.trim() || `Nút ${ch.idx + 1}`;
                  const sub = device.source === 'local' ? `GPIO${ch.idx}` : `DP ${ch.idx + 1}`;
                  return (
                    <button
                      key={ch.code}
                      type="button"
                      disabled={busy || !device.online}
                      onClick={() =>
                        onSendCommands(device.id, [{ code: ch.code, value: !active }])
                      }
                      className={`rounded-2xl border p-4 text-left transition-all disabled:opacity-50 ${
                        active
                          ? tone === 'cyan'
                            ? 'border-[#0284C7]/45 bg-[#E0F4FD] text-[#0C4A6E] dark:border-[#38BDF8]/50 dark:bg-[#0B3B54] dark:text-[#E0F2FE]'
                            : 'border-[#D97706]/45 bg-[#FEF3D1] text-[#78350F] dark:border-[#FBBF24]/50 dark:bg-[#4A2E08] dark:text-[#FEF3C7]'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300'
                      }`}
                    >
                      <p className="font-display text-sm font-bold truncate">{label}</p>
                      <p className="mt-1 text-xs opacity-80">
                        {active ? 'Đang bật' : 'Đã tắt'} · {sub}
                      </p>
                    </button>
                  );
                })}
              </div>
            );
          })()}

          {/* Lighting controls */}
          {device.category === 'light' && (
            <div className="space-y-5">
              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-medium text-[#171A1D] dark:text-[#EEF0F2]">Độ sáng</span>
                  <span className="font-mono text-xs text-[#646E78] dark:text-[#8E98A4] tabular-nums">
                    {localBrightness}%
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={localBrightness}
                  aria-label="Độ sáng đèn"
                  onChange={(e) => setLocalBrightness(Number(e.target.value))}
                  onMouseUp={(e) => applyBrightness(Number((e.target as HTMLInputElement).value))}
                  onTouchEnd={(e) => applyBrightness(Number((e.target as HTMLInputElement).value))}
                  onKeyUp={(e) => applyBrightness(Number((e.target as HTMLInputElement).value))}
                  className="tuya-slider"
                  style={{
                    background: `linear-gradient(to right, #0E6B6E 0%, #0E6B6E ${((localBrightness - 10) / 90) * 100}%, #E2E6E5 ${((localBrightness - 10) / 90) * 100}%, #E2E6E5 100%)`,
                  }}
                />
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-medium text-[#171A1D] dark:text-[#EEF0F2]">Nhiệt độ màu</span>
                  <span className="font-mono text-xs text-[#646E78] dark:text-[#8E98A4] tabular-nums">
                    {localTempK.toLocaleString('vi-VN')}K
                  </span>
                </div>
                <input
                  type="range"
                  min={2700}
                  max={6500}
                  step={100}
                  value={localTempK}
                  aria-label="Nhiệt độ màu đèn"
                  onChange={(e) => setLocalTempK(Number(e.target.value))}
                  onMouseUp={(e) => applyColorTemp(Number((e.target as HTMLInputElement).value))}
                  onTouchEnd={(e) => applyColorTemp(Number((e.target as HTMLInputElement).value))}
                  onKeyUp={(e) => applyColorTemp(Number((e.target as HTMLInputElement).value))}
                  className="tuya-slider"
                  style={{
                    background:
                      'linear-gradient(to right, #FFB86B 0%, #FFF3DE 50%, #DCEBFF 100%)',
                  }}
                />
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {[
                    { label: 'Ấm áp', k: 2900, b: 45 },
                    { label: 'Tự nhiên', k: 4000, b: 80 },
                    { label: 'Tập trung', k: 5600, b: 95 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setLocalTempK(preset.k);
                        setLocalBrightness(preset.b);
                        const tuyaTemp = Math.round(((preset.k - 2700) / 3800) * 1000);
                        await onSendCommands(device.id, [
                          { code: 'switch_led', value: true },
                          { code: 'bright_value_v2', value: preset.b * 10 },
                          { code: 'temp_value_v2', value: tuyaTemp },
                        ]);
                      }}
                      className="rounded-lg border border-[#E4E7E6] px-3 py-2 text-xs font-medium text-[#171A1D] transition-colors hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:text-[#EEF0F2] dark:hover:bg-[#22272F]"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Climate controls */}
          {device.category === 'climate' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between rounded-xl bg-[#F6F7F6] p-4 dark:bg-[#1C2026]">
                <button
                  type="button"
                  disabled={busy}
                  aria-label="Giảm nhiệt độ"
                  onClick={() => applyClimateTemp((device.targetTemp ?? 24) - 1)}
                  className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#DDE2E0] bg-white text-[#171A1D] hover:bg-[#F2F4F3] dark:border-[#2E3540] dark:bg-[#14171B] dark:text-[#EEF0F2]"
                >
                  <Minus className="w-5 h-5" />
                </button>
                <div className="text-center">
                  <div className="font-display text-3xl font-semibold text-[#171A1D] dark:text-[#EEF0F2] tabular-nums">
                    {device.targetTemp ?? 24}°C
                  </div>
                  <div className="text-xs text-[#646E78] dark:text-[#8E98A4] tabular-nums">
                    Trong phòng {device.currentTemp ?? '--'}°C · Độ ẩm {device.humidity ?? '--'}%
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  aria-label="Tăng nhiệt độ"
                  onClick={() => applyClimateTemp((device.targetTemp ?? 24) + 1)}
                  className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#DDE2E0] bg-white text-[#171A1D] hover:bg-[#F2F4F3] dark:border-[#2E3540] dark:bg-[#14171B] dark:text-[#EEF0F2]"
                >
                  <Plus className="w-5 h-5" />
                </button>
              </div>

              <div>
                <p className="mb-2 text-sm font-medium text-[#171A1D] dark:text-[#EEF0F2]">Chế độ</p>
                <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#F1F3F2] p-1 dark:bg-[#1C2026]">
                  {[
                    { id: 'cool', label: 'Lạnh' },
                    { id: 'dry', label: 'Hút ẩm' },
                    { id: 'fan', label: 'Quạt' },
                    { id: 'auto', label: 'Tự động' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onSendCommands(device.id, [
                          { code: 'switch', value: true },
                          { code: 'mode', value: m.id },
                        ])
                      }
                      className={`rounded-md px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        device.climateMode === m.id
                          ? 'bg-white text-[#0E6B6E] shadow-sm dark:bg-[#2A313B] dark:text-[#38B2AC]'
                          : 'text-[#646E78] hover:text-[#171A1D] dark:text-[#8E98A4] dark:hover:text-[#EEF0F2]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Fan speed controls */}
          {device.category === 'fan' && (
            <div>
              <p className="mb-2 text-sm font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                Tốc độ quạt
              </p>
              <div className="grid grid-cols-4 gap-2">
                {[1, 2, 3, 4].map((level) => (
                  <button
                    key={level}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onSendCommands(device.id, [
                        { code: 'switch', value: true },
                        { code: 'fan_speed_enum', value: String(level) },
                      ])
                    }
                    className={`rounded-lg border py-2.5 text-sm font-semibold tabular-nums transition-colors ${
                      device.isOn && device.fanSpeed === level
                        ? 'border-[#0E6B6E] bg-[#0E6B6E] text-white dark:border-[#2CA5A8] dark:bg-[#2CA5A8] dark:text-[#0E1315]'
                        : 'border-[#E4E7E6] text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:text-[#EEF0F2] dark:hover:bg-[#22272F]'
                    }`}
                  >
                    Mức {level}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Curtain controls */}
          {device.category === 'curtain' && (
            <div className="space-y-4">
              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-medium text-[#171A1D] dark:text-[#EEF0F2]">Độ mở rèm</span>
                  <span className="font-mono text-xs text-[#646E78] dark:text-[#8E98A4] tabular-nums">
                    {localPosition}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={localPosition}
                  aria-label="Độ mở rèm"
                  onChange={(e) => setLocalPosition(Number(e.target.value))}
                  onMouseUp={(e) => applyCurtainPosition(Number((e.target as HTMLInputElement).value))}
                  onTouchEnd={(e) => applyCurtainPosition(Number((e.target as HTMLInputElement).value))}
                  onKeyUp={(e) => applyCurtainPosition(Number((e.target as HTMLInputElement).value))}
                  className="tuya-slider"
                  style={{
                    background: `linear-gradient(to right, #0E6B6E 0%, #0E6B6E ${localPosition}%, #E2E6E5 ${localPosition}%, #E2E6E5 100%)`,
                  }}
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => applyCurtainPosition(0)}
                  className="rounded-lg border border-[#E4E7E6] py-2 text-xs font-medium text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:text-[#EEF0F2] dark:hover:bg-[#22272F]"
                >
                  Đóng kín
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => applyCurtainPosition(50)}
                  className="rounded-lg border border-[#E4E7E6] py-2 text-xs font-medium text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:text-[#EEF0F2] dark:hover:bg-[#22272F]"
                >
                  Mở 50%
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => applyCurtainPosition(100)}
                  className="rounded-lg border border-[#E4E7E6] py-2 text-xs font-medium text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:text-[#EEF0F2] dark:hover:bg-[#22272F]"
                >
                  Mở hết
                </button>
              </div>
            </div>
          )}

          {/* Sensor readings */}
          {device.category === 'sensor' && (
            <div className="grid grid-cols-3 gap-3 border-b border-[#EEF0EF] pb-5 dark:border-[#232830]">
              <div>
                <p className="text-xs text-[#646E78] dark:text-[#8E98A4]">Nhiệt độ</p>
                <p className="mt-1 font-display text-2xl font-semibold text-[#171A1D] dark:text-[#EEF0F2] tabular-nums">
                  {device.currentTemp ?? '--'}°C
                </p>
              </div>
              <div>
                <p className="text-xs text-[#646E78] dark:text-[#8E98A4]">Độ ẩm</p>
                <p className="mt-1 font-display text-2xl font-semibold text-[#171A1D] dark:text-[#EEF0F2] tabular-nums">
                  {device.humidity ?? '--'}%
                </p>
              </div>
              <div>
                <p className="text-xs text-[#646E78] dark:text-[#8E98A4]">Dung lượng pin</p>
                <p className="mt-1 font-display text-2xl font-semibold text-[#171A1D] dark:text-[#EEF0F2] tabular-nums">
                  {device.battery ?? '--'}%
                </p>
              </div>
            </div>
          )}

          {/* Power readout when available */}
          {device.powerWatts !== undefined && device.category !== 'sensor' && (
            <div className="flex items-center justify-between border-t border-[#EEF0EF] pt-4 text-sm dark:border-[#232830]">
              <span className="text-[#646E78] dark:text-[#8E98A4]">Công suất ước tính</span>
              <span className="font-mono font-medium text-[#171A1D] dark:text-[#EEF0F2] tabular-nums">
                {device.powerWatts.toFixed(1)} W
              </span>
            </div>
          )}

          {/* Edit Name & Room */}
          <form
            onSubmit={handleSaveMeta}
            className="space-y-3 border-t border-[#EEF0EF] pt-5 dark:border-[#232830]"
          >
            <h3 className="text-sm font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
              Thông tin thiết bị
            </h3>
            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-xs text-[#646E78] dark:text-[#8E98A4]">
                  Tên hiển thị
                </label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#646E78] dark:text-[#8E98A4]">
                  Phòng lắp đặt
                </label>
                <select
                  value={roomInput}
                  onChange={(e) => setRoomInput(e.target.value)}
                  className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                >
                  {(rooms.length === 0 || !rooms.some((r) => r.id === roomInput)) && (
                    <option value={roomInput || 'unassigned'}>Chưa phân phòng</option>
                  )}
                  {rooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.name} ({room.floor})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#171A1D] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#2B3036] dark:bg-[#EEF0F2] dark:text-[#14171B] dark:hover:bg-white"
              >
                Lưu thay đổi
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onRefresh(device.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE1DF] px-3 py-2 text-xs font-medium text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:text-[#EEF0F2] dark:hover:bg-[#22272F]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Làm mới
              </button>
            </div>
          </form>

          {/* Collapsible Tuya DP Inspector */}
          <div className="border-t border-[#EEF0EF] pt-4 dark:border-[#232830]">
            <button
              type="button"
              onClick={() => setShowDpPanel((v) => !v)}
              className="flex w-full items-center justify-between py-1 text-sm font-medium text-[#171A1D] dark:text-[#EEF0F2]"
            >
              <span>Mã thiết bị &amp; Tuya DP</span>
              {showDpPanel ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showDpPanel && (
              <div className="mt-3 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-[#646E78] dark:text-[#8E98A4]">
                  <span className="font-mono truncate">ID: {device.id}</span>
                  <span className="font-mono shrink-0">cat: {device.tuyaCategory}</span>
                </div>
                <div className="relative rounded-lg bg-[#F5F6F5] p-3 dark:bg-[#1C2026]">
                  <button
                    type="button"
                    onClick={handleCopyDp}
                    aria-label="Sao chép JSON DP"
                    className="absolute right-2 top-2 inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#646E78] hover:bg-white dark:text-[#8E98A4] dark:hover:bg-[#262B33]"
                  >
                    {copiedDp ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedDp ? 'Đã chép' : 'Sao chép'}
                  </button>
                  <pre className="overflow-x-auto pr-16 font-mono text-[11px] leading-relaxed text-[#2C333C] dark:text-[#C5CCD4]">
                    {JSON.stringify(device.dps, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Delete Action */}
        <div className="border-t border-[#EEF0EF] p-5 dark:border-[#232830]">
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B42318] hover:underline dark:text-[#F97066]"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Gỡ thiết bị khỏi nhà
            </button>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[#646E78] dark:text-[#8E98A4]">
                Xác nhận gỡ {device.name}?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[#646E78] hover:bg-[#F2F4F3] dark:text-[#8E98A4] dark:hover:bg-[#22272F]"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    await onDelete(device.id);
                    onClose();
                  }}
                  className="rounded-md bg-[#B42318] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#912018]"
                >
                  Gỡ bỏ
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
