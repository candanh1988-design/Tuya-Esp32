import { useState } from 'react';
import { X } from 'lucide-react';
import type {
  DeviceCategory,
  Room,
  SmartDevice,
  SmartScene,
  TuyaDpItem,
} from '../types/smartHome';
import {
  CATEGORY_LABELS,
  CATEGORY_TUYA_CODES,
  DAY_OPTIONS,
  getSwitchDpCode,
} from '../lib/deviceHelpers';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

function ModalShell({ title, subtitle, onClose, children }: ModalShellProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E4E7E6] bg-white p-6 shadow-xl dark:border-[#2C333C] dark:bg-[#14171B]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#EEF0EF] pb-4 dark:border-[#232830]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-1 text-xs text-[#646E78] dark:text-[#8E98A4]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#646E78] hover:bg-[#F2F4F3] dark:text-[#8E98A4] dark:hover:bg-[#232830]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}

interface AddDeviceModalProps {
  rooms: Room[];
  defaultRoomId?: string;
  cloudConfigured: boolean;
  initialMode?: 'local' | 'cloud';
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    roomId: string;
    category: DeviceCategory;
    tuyaDeviceId?: string;
    productName?: string;
    connectCloud?: boolean;
  }) => Promise<void>;
}

export function AddDeviceModal({
  rooms,
  defaultRoomId,
  cloudConfigured,
  initialMode = 'local',
  onClose,
  onSubmit,
}: AddDeviceModalProps) {
  const [mode, setMode] = useState<'local' | 'cloud'>(initialMode);
  const [name, setName] = useState('');
  const [roomId, setRoomId] = useState(defaultRoomId || rooms[0]?.id || '');
  const [category, setCategory] = useState<DeviceCategory>('light');
  const [tuyaDeviceId, setTuyaDeviceId] = useState('');
  const [productName, setProductName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'cloud' && !tuyaDeviceId.trim()) {
      setError('Vui lòng nhập Tuya Device ID cần liên kết.');
      return;
    }
    if (mode === 'local' && !name.trim()) {
      setError('Vui lòng nhập tên thiết bị.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        roomId,
        category,
        tuyaDeviceId: tuyaDeviceId.trim() || undefined,
        productName: productName.trim() || undefined,
        connectCloud: mode === 'cloud',
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể thêm thiết bị.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title="Thêm thiết bị Tuya"
      subtitle="Thêm thiết bị mẫu để bố trí phòng hoặc liên kết trực tiếp bằng Device ID trên Tuya Cloud."
      onClose={onClose}
    >
      <div className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-[#F1F3F2] p-1 dark:bg-[#1C2026]">
        <button
          type="button"
          onClick={() => {
            setMode('local');
            setError(null);
          }}
          className={`rounded-md py-2 text-xs font-medium transition-colors ${
            mode === 'local'
              ? 'bg-white text-[#171A1D] shadow-sm dark:bg-[#2A313B] dark:text-[#EEF0F2]'
              : 'text-[#646E78] dark:text-[#8E98A4]'
          }`}
        >
          Thiết bị cục bộ / mẫu
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('cloud');
            setError(null);
          }}
          className={`rounded-md py-2 text-xs font-medium transition-colors ${
            mode === 'cloud'
              ? 'bg-white text-[#171A1D] shadow-sm dark:bg-[#2A313B] dark:text-[#EEF0F2]'
              : 'text-[#646E78] dark:text-[#8E98A4]'
          }`}
        >
          Liên kết Tuya Device ID
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === 'cloud' && !cloudConfigured && (
          <p className="rounded-lg bg-[#F4F7F6] p-3 text-xs text-[#4C5660] dark:bg-[#1E2329] dark:text-[#A4B0BC]">
            Máy chủ chưa cấu hình <code className="font-mono">TUYA_ACCESS_ID</code> và{' '}
            <code className="font-mono">TUYA_ACCESS_SECRET</code>. Bạn có thể chuyển sang tab{' '}
            <strong>Kết nối Tuya</strong> để xem hướng dẫn thiết lập trong Settings → Secrets.
          </p>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
            {mode === 'cloud' ? 'Tuya Device ID *' : 'Device ID (tùy chọn)'}
          </label>
          <input
            type="text"
            value={tuyaDeviceId}
            onChange={(e) => setTuyaDeviceId(e.target.value)}
            placeholder="Ví dụ: bf81a4e92d34..."
            className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 font-mono text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
            Tên hiển thị {mode === 'local' ? '*' : '(để trống sẽ lấy tên từ Tuya)'}
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ví dụ: Đèn trần bàn ăn"
            className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
              Phòng lắp đặt
            </label>
            <select
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          {mode === 'local' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                Loại thiết bị (mã Tuya)
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as DeviceCategory)}
                className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
              >
                {(Object.keys(CATEGORY_LABELS) as DeviceCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]} ({CATEGORY_TUYA_CODES[cat]})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {mode === 'local' && (
          <div>
            <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
              Dòng sản phẩm (tùy chọn)
            </label>
            <input
              type="text"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="Ví dụ: Công tắc Zigbee 3 nút"
              className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
            />
          </div>
        )}

        {error && (
          <p className="text-xs font-medium text-[#B42318] dark:text-[#F97066]">{error}</p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-[#646E78] hover:bg-[#F2F4F3] dark:text-[#8E98A4] dark:hover:bg-[#232830]"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting || (mode === 'cloud' && !cloudConfigured)}
            className="rounded-lg bg-[#0E6B6E] px-4 py-2 text-sm font-medium text-white hover:bg-[#0A5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315]"
          >
            {submitting ? 'Đang xử lý...' : mode === 'cloud' ? 'Liên kết thiết bị' : 'Thêm thiết bị'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface AddRoomModalProps {
  onClose: () => void;
  onSubmit: (payload: { name: string; floor: string; description: string }) => Promise<void>;
}

export function AddRoomModal({ onClose, onSubmit }: AddRoomModalProps) {
  const [name, setName] = useState('');
  const [floor, setFloor] = useState('Tầng 1');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Vui lòng nhập tên phòng.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({ name: name.trim(), floor: floor.trim() || 'Tầng 1', description: description.trim() });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo phòng.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell title="Thêm phòng mới" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
            Tên phòng *
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ví dụ: Ban công, Phòng tắm..."
            className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
            Tầng / Khu vực
          </label>
          <input
            type="text"
            value={floor}
            onChange={(e) => setFloor(e.target.value)}
            className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
            Mô tả ngắn
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ví dụ: Đèn sân vườn và cảm biến cửa"
            className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
          />
        </div>
        {error && (
          <p className="text-xs font-medium text-[#B42318] dark:text-[#F97066]">{error}</p>
        )}
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-[#646E78] hover:bg-[#F2F4F3] dark:text-[#8E98A4] dark:hover:bg-[#232830]"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-[#0E6B6E] px-4 py-2 text-sm font-medium text-white hover:bg-[#0A5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315]"
          >
            Tạo phòng
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface AddSceneModalProps {
  devices: SmartDevice[];
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    description: string;
    icon: string;
    actions: { deviceId: string; commands: TuyaDpItem[]; summary: string }[];
  }) => Promise<void>;
}

export function AddSceneModal({ devices, onClose, onSubmit }: AddSceneModalProps) {
  const controllable = devices.filter((d) => d.category !== 'sensor');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState<SmartScene['icon']>('sun');
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Vui lòng nhập tên kịch bản.');
      return;
    }
    const actions = Object.entries(selected).map(([deviceId, turnOn]) => {
      const dev = devices.find((d) => d.id === deviceId)!;
      const code = getSwitchDpCode(dev);
      return {
        deviceId,
        commands: [{ code, value: turnOn }],
        summary: `${turnOn ? 'Bật' : 'Tắt'} ${dev.name}`,
      };
    });
    if (actions.length === 0) {
      setError('Hãy chọn ít nhất một thiết bị cho kịch bản.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({ name: name.trim(), description: description.trim(), icon, actions });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo kịch bản.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell title="Tạo kịch bản một chạm" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
            Tên kịch bản *
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ví dụ: Ra khỏi nhà"
            className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
              Biểu tượng
            </label>
            <select
              value={icon}
              onChange={(e) => setIcon(e.target.value as SmartScene['icon'])}
              className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
            >
              <option value="sun">Ánh sáng / Sáng</option>
              <option value="moon">Nghỉ ngơi / Đêm</option>
              <option value="briefcase">Làm việc</option>
              <option value="film">Giải trí</option>
              <option value="coffee">Cà phê / Bếp</option>
              <option value="shield">An ninh / Rời nhà</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
              Mô tả
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ghi chú ngắn"
              className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
            />
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
            Chọn hành động cho thiết bị
          </p>
          <div className="max-h-56 divide-y divide-[#F0F2F1] overflow-y-auto rounded-lg border border-[#E4E7E6] dark:divide-[#232830] dark:border-[#2C333C]">
            {controllable.map((dev) => {
              const active = Object.prototype.hasOwnProperty.call(selected, dev.id);
              const val = selected[dev.id];
              return (
                <div key={dev.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                  <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={(e) => {
                        setSelected((prev) => {
                          const next = { ...prev };
                          if (e.target.checked) next[dev.id] = false;
                          else delete next[dev.id];
                          return next;
                        });
                      }}
                      className="h-4 w-4 accent-[#0E6B6E]"
                    />
                    <span className="truncate text-[#171A1D] dark:text-[#EEF0F2]">{dev.name}</span>
                  </label>
                  {active && (
                    <select
                      value={val ? 'on' : 'off'}
                      onChange={(e) =>
                        setSelected((prev) => ({ ...prev, [dev.id]: e.target.value === 'on' }))
                      }
                      className="rounded border border-[#DCE1DF] bg-white px-2 py-1 text-xs dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                    >
                      <option value="on">Bật</option>
                      <option value="off">Tắt</option>
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {error && (
          <p className="text-xs font-medium text-[#B42318] dark:text-[#F97066]">{error}</p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-[#646E78] hover:bg-[#F2F4F3] dark:text-[#8E98A4] dark:hover:bg-[#232830]"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-[#0E6B6E] px-4 py-2 text-sm font-medium text-white hover:bg-[#0A5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315]"
          >
            Lưu kịch bản
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface AddAutomationModalProps {
  scenes: SmartScene[];
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    time: string;
    days: string[];
    sceneId?: string;
    actionSummary?: string;
  }) => Promise<void>;
}

export function AddAutomationModal({ scenes, onClose, onSubmit }: AddAutomationModalProps) {
  const [name, setName] = useState('');
  const [time, setTime] = useState('07:30');
  const [days, setDays] = useState<string[]>(['T2', 'T3', 'T4', 'T5', 'T6']);
  const [sceneId, setSceneId] = useState(scenes[0]?.id ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleDay = (d: string) => {
    setDays((prev) =>
      prev.includes(d) ? prev.filter((item) => item !== d) : [...prev, d]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Vui lòng nhập tên lịch hẹn.');
      return;
    }
    if (days.length === 0) {
      setError('Hãy chọn ít nhất một ngày trong tuần.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({ name: name.trim(), time, days, sceneId: sceneId || undefined });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo lịch tự động.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell title="Thêm lịch tự động" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
            Tên quy tắc *
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ví dụ: Tắt đèn phòng khách buổi trưa"
            className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
              Giờ thực thi
            </label>
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 font-mono text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
              Kịch bản kích hoạt
            </label>
            <select
              value={sceneId}
              onChange={(e) => setSceneId(e.target.value)}
              className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
            >
              {scenes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
            Lặp lại vào các ngày
          </p>
          <div className="grid grid-cols-7 gap-1.5">
            {DAY_OPTIONS.map((d) => {
              const active = days.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDay(d)}
                  className={`rounded-lg border py-2 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[#0E6B6E] bg-[#0E6B6E] text-white dark:border-[#2CA5A8] dark:bg-[#2CA5A8] dark:text-[#0E1315]'
                      : 'border-[#DCE1DF] text-[#646E78] hover:bg-[#F2F4F3] dark:border-[#2C333C] dark:text-[#8E98A4]'
                  }`}
                >
                  {d}
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <p className="text-xs font-medium text-[#B42318] dark:text-[#F97066]">{error}</p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-[#646E78] hover:bg-[#F2F4F3] dark:text-[#8E98A4] dark:hover:bg-[#232830]"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-[#0E6B6E] px-4 py-2 text-sm font-medium text-white hover:bg-[#0A5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315]"
          >
            Lưu lịch hẹn
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
