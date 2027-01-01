import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Cpu,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Terminal,
} from 'lucide-react';
import type { DeviceCategory, Room } from '../types/smartHome';
import { Esp32WebFlasher } from './Esp32WebFlasher';

interface Esp32StudioViewProps {
  rooms: Room[];
  onRegisterDevice: (payload: {
    name: string;
    roomId: string;
    category: DeviceCategory;
    productName: string;
  }) => Promise<void>;
}

interface PinEntry {
  key: string;
  role: string;
  gpio: number;
  note: string;
}

interface Esp32Template {
  id: string;
  label: string;
  category: DeviceCategory;
  tuyaCat: string;
  productName: string;
  dpSummary: string;
  dpTable: { dpId: number; code: string; type: string; desc: string }[];
  defaultPins: PinEntry[];
}

const TEMPLATES: Esp32Template[] = [
  {
    id: 'touch-2ch-supermini',
    label: 'Máy Tính Mũi Né 2CH (ESP32-C3 SuperMini)',
    category: 'switch',
    tuyaCat: 'kg',
    productName: 'Máy Tính Mũi Né 2CH',
    dpSummary: 'switch_1, switch_2 (Boolean)',
    dpTable: [
      { dpId: 1, code: 'switch_1', type: 'bool', desc: 'Bật / tắt relay kênh 1 (GPIO0)' },
      { dpId: 2, code: 'switch_2', type: 'bool', desc: 'Bật / tắt relay kênh 2 (GPIO1)' },
    ],
    defaultPins: [
      { key: 'RELAY_1', role: 'Relay kênh 1 (SRD-05VDC)', gpio: 0, note: 'MMBT2222A, Active HIGH · lệch 80ms' },
      { key: 'RELAY_2', role: 'Relay kênh 2 (SRD-05VDC)', gpio: 1, note: 'MMBT2222A, Active HIGH · lệch 80ms' },
      { key: 'TOUCH_1', role: 'Cảm ứng TTP223 kênh 1', gpio: 3, note: 'Debounce 80ms · khóa nhiễu LED 260ms · giữ 5s reset' },
      { key: 'TOUCH_2', role: 'Cảm ứng TTP223 kênh 2', gpio: 4, note: 'Debounce 80ms · khóa nhiễu LED 260ms' },
      { key: 'LED_1', role: 'LED trạng thái kênh 1', gpio: 5, note: 'Tâm vòng cảm ứng (3V3)' },
      { key: 'LED_2', role: 'LED trạng thái kênh 2', gpio: 6, note: 'Tâm vòng cảm ứng (3V3)' },
      { key: 'LED_ONBOARD', role: 'LED onboard SuperMini', gpio: 8, note: 'Active LOW · báo mạng khi test bàn' },
      { key: 'BTN_RESET', role: 'Nút BOOT dự phòng', gpio: 9, note: 'Active LOW · giữ 5s reset' },
    ],
  },
  {
    id: 'relay-1ch',
    label: 'Công tắc / Relay 1 kênh',
    category: 'switch',
    tuyaCat: 'kg',
    productName: 'ESP32-C3 Relay 1CH',
    dpSummary: 'switch_1 (Boolean)',
    dpTable: [
      { dpId: 1, code: 'switch_1', type: 'bool', desc: 'Bật / tắt relay kênh 1' },
    ],
    defaultPins: [
      { key: 'RELAY_1', role: 'Ngõ ra Relay 1', gpio: 4, note: 'Active HIGH qua module opto' },
      { key: 'LED_STATUS', role: 'LED báo trạng thái Wi-Fi', gpio: 8, note: 'LED onboard trên nhiều mạch C3' },
      { key: 'BTN_RESET', role: 'Nút BOOT / Ghép nối', gpio: 9, note: 'Nhấn giữ 5s để reset mạng' },
    ],
  },
  {
    id: 'light-cw',
    label: 'Đèn LED dim / đổi màu CCT',
    category: 'light',
    tuyaCat: 'dj',
    productName: 'ESP32-C3 Smart LED',
    dpSummary: 'switch_led, bright_value_v2, temp_value_v2',
    dpTable: [
      { dpId: 20, code: 'switch_led', type: 'bool', desc: 'Bật / tắt đèn' },
      { dpId: 22, code: 'bright_value_v2', type: 'int (10..1000)', desc: 'Độ sáng' },
      { dpId: 23, code: 'temp_value_v2', type: 'int (0..1000)', desc: 'Nhiệt độ màu ấm - lạnh' },
    ],
    defaultPins: [
      { key: 'PWM_WARM', role: 'PWM LED vàng (Warm)', gpio: 3, note: 'Kênh LEDC PWM 1kHz' },
      { key: 'PWM_COLD', role: 'PWM LED trắng (Cold)', gpio: 4, note: 'Kênh LEDC PWM 1kHz' },
      { key: 'LED_STATUS', role: 'LED báo trạng thái', gpio: 8, note: 'LED onboard' },
      { key: 'BTN_RESET', role: 'Nút ghép nối', gpio: 9, note: 'Nhấn giữ 5s' },
    ],
  },
  {
    id: 'sensor-th',
    label: 'Cảm biến nhiệt độ & độ ẩm',
    category: 'sensor',
    tuyaCat: 'wsdcg',
    productName: 'ESP32-C3 Temp/Humidity',
    dpSummary: 'va_temperature, va_humidity',
    dpTable: [
      { dpId: 1, code: 'va_temperature', type: 'int (x10 °C)', desc: 'Nhiệt độ môi trường' },
      { dpId: 2, code: 'va_humidity', type: 'int (%)', desc: 'Độ ẩm không khí' },
    ],
    defaultPins: [
      { key: 'I2C_SDA', role: 'SHT30 / BME280 SDA', gpio: 6, note: 'Dùng điện trở kéo lên 4.7kΩ' },
      { key: 'I2C_SCL', role: 'SHT30 / BME280 SCL', gpio: 7, note: 'Bus I2C chuẩn 100kHz' },
      { key: 'LED_STATUS', role: 'LED báo trạng thái', gpio: 8, note: 'LED onboard' },
      { key: 'BTN_RESET', role: 'Nút ghép nối', gpio: 9, note: 'Nhấn giữ 5s' },
    ],
  },
  {
    id: 'plug-meter',
    label: 'Ổ cắm thông minh',
    category: 'plug',
    tuyaCat: 'cz',
    productName: 'ESP32-C3 Smart Plug',
    dpSummary: 'switch_1, cur_power',
    dpTable: [
      { dpId: 1, code: 'switch_1', type: 'bool', desc: 'Đóng / ngắt nguồn ổ cắm' },
      { dpId: 19, code: 'cur_power', type: 'int (x10 W)', desc: 'Công suất tức thời' },
    ],
    defaultPins: [
      { key: 'RELAY_1', role: 'Relay đóng ngắt tải', gpio: 4, note: 'Nên dùng transistor/opto đệm' },
      { key: 'ADC_POWER', role: 'Chân đọc dòng điện', gpio: 3, note: 'ADC1_CH3 (0 - 3.3V)' },
      { key: 'LED_STATUS', role: 'LED trạng thái', gpio: 8, note: 'LED onboard' },
      { key: 'BTN_RESET', role: 'Nút nhấn vật lý / Reset', gpio: 9, note: 'Bấm nhanh bật tắt, giữ 5s reset' },
    ],
  },
  {
    id: 'curtain-motor',
    label: 'Động cơ rèm cửa',
    category: 'curtain',
    tuyaCat: 'cl',
    productName: 'ESP32-C3 Curtain',
    dpSummary: 'control, percent_control',
    dpTable: [
      { dpId: 1, code: 'control', type: 'enum (open/stop/close)', desc: 'Điều khiển chiều rèm' },
      { dpId: 2, code: 'percent_control', type: 'int (0..100)', desc: 'Vị trí mở rèm (%)' },
    ],
    defaultPins: [
      { key: 'MOTOR_OPEN', role: 'Relay / PWM chiều mở', gpio: 4, note: 'Khóa chéo phần mềm với chiều đóng' },
      { key: 'MOTOR_CLOSE', role: 'Relay / PWM chiều đóng', gpio: 5, note: 'Không bật đồng thời với OPEN' },
      { key: 'LED_STATUS', role: 'LED trạng thái', gpio: 8, note: 'LED onboard' },
      { key: 'BTN_RESET', role: 'Nút ghép nối', gpio: 9, note: 'Nhấn giữ 5s' },
    ],
  },
];

const SAFE_GPIOS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 21];

type AuthMethod = 'cli' | 'tyutool' | 'header';
type CodeTab = 'config' | 'main' | 'commands';

export function Esp32StudioView({ rooms, onRegisterDevice }: Esp32StudioViewProps) {
  const [templateId, setTemplateId] = useState<string>(TEMPLATES[0].id);
  const [deviceName, setDeviceName] = useState<string>('Máy Tính Mũi Né 2CH');
  const [roomId, setRoomId] = useState<string>(rooms[0]?.id ?? 'unassigned');
  const [productId, setProductId] = useState<string>('42durix2zcw9dtu7');
  const [licenseUuid, setLicenseUuid] = useState<string>('');
  const [licenseAuthKey, setLicenseAuthKey] = useState<string>('');
  const [showAuthKey, setShowAuthKey] = useState<boolean>(false);
  const [serialPort, setSerialPort] = useState<string>('/dev/ttyUSB0');
  const [authMethod, setAuthMethod] = useState<AuthMethod>('cli');
  const [codeTab, setCodeTab] = useState<CodeTab>('commands');
  const [customPins, setCustomPins] = useState<Record<string, number>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);

  const template = useMemo(
    () => TEMPLATES.find((t) => t.id === templateId) ?? TEMPLATES[0],
    [templateId]
  );

  const activePins = useMemo(
    () =>
      template.defaultPins.map((pin) => ({
        ...pin,
        gpio: customPins[`${template.id}:${pin.key}`] ?? pin.gpio,
      })),
    [template, customPins]
  );

  const pinWarnings = useMemo(() => {
    const warnings: string[] = [];
    const seen = new Map<number, string>();
    for (const p of activePins) {
      if (seen.has(p.gpio)) {
        warnings.push(
          `GPIO${p.gpio} đang bị trùng giữa "${seen.get(p.gpio)}" và "${p.role}".`
        );
      }
      seen.set(p.gpio, p.role);
    }
    const usesUsbConflict = activePins.some((p) => p.gpio === 18 || p.gpio === 19);
    if (usesUsbConflict) {
      warnings.push('GPIO18/19 dùng cho USB Serial/JTAG tích hợp trên ESP32-C3.');
    }
    const usesStrappingRelay = activePins.some(
      (p) => (p.key.startsWith('RELAY') || p.key.startsWith('MOTOR')) && (p.gpio === 8 || p.gpio === 9)
    );
    if (usesStrappingRelay) {
      warnings.push('Không nên nối relay trực tiếp vào chân strapping GPIO8 hoặc GPIO9.');
    }
    return warnings;
  }, [activePins]);

  const sanitizedPid = productId.trim() || 'xxxxxxxxxxxxxxxx';
  const sanitizedUuid = licenseUuid.trim() || 'uuidxxxxxxxxxxxxxxxx';
  const sanitizedAuthKey = licenseAuthKey.trim() || 'keyxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
  const sanitizedPort = serialPort.trim() || '/dev/ttyUSB0';

  const tuyaConfigHeader = useMemo(() => {
    const pinDefs = activePins
      .map((p) => `#define PIN_${p.key.padEnd(14, ' ')} ${p.gpio}   /* ${p.role} */`)
      .join('\n');
    const dpDefs = template.dpTable
      .map(
        (dp) =>
          `#define DPID_${dp.code.toUpperCase().padEnd(16, ' ')} ${dp.dpId}   /* ${dp.type}: ${dp.desc} */`
      )
      .join('\n');

    return `/**
 * Cấu hình dự án TuyaOpen cho ESP32-C3
 * Thiết bị: ${deviceName || template.productName} (category: ${template.tuyaCat})
 * LƯU Ý: Chỉ điền UUID / AuthKey thật trên máy lập trình của bạn, không đẩy lên kho mã công khai.
 */
#ifndef _TUYA_CONFIG_H_
#define _TUYA_CONFIG_H_

#define TUYA_PRODUCT_ID        "${sanitizedPid}"

/* Cặp license dành riêng cho TuyaOpen (không dùng license TuyaOS thường) */
${
  authMethod === 'header'
    ? `#define TUYA_OPENSDK_UUID      "${sanitizedUuid}"\n#define TUYA_OPENSDK_AUTHKEY   "${sanitizedAuthKey}"`
    : `/* Bạn đang chọn cấp quyền bằng ${authMethod === 'cli' ? 'Serial CLI (tuya> auth)' : 'tyutool authorize'} sau khi nạp firmware */`
}

/* Sơ đồ chân GPIO ESP32-C3 */
${pinDefs}

/* Bảng ánh xạ Tuya Data Point (DP) */
${dpDefs}

#endif /* _TUYA_CONFIG_H_ */
`;
  }, [activePins, template, deviceName, sanitizedPid, sanitizedUuid, sanitizedAuthKey, authMethod]);

  const appMainCode = useMemo(() => {
    const relayPin = activePins.find((p) => p.key === 'RELAY_1')?.gpio ?? 4;
    const ledPin = activePins.find((p) => p.key === 'LED_STATUS')?.gpio ?? 8;
    const btnPin = activePins.find((p) => p.key === 'BTN_RESET')?.gpio ?? 9;

    const handlerSnippet =
      template.category === 'light'
        ? `    if (dp_id == DPID_SWITCH_LED) {
        bool is_on = dp->value.dp_bool;
        tal_gpio_write(PIN_PWM_WARM, is_on ? TUYA_GPIO_LEVEL_HIGH : TUYA_GPIO_LEVEL_LOW);
        PR_NOTICE("LED switch_led -> %s", is_on ? "ON" : "OFF");
    } else if (dp_id == DPID_BRIGHT_VALUE_V2) {
        int brightness = dp->value.dp_value; /* 10..1000 */
        PR_NOTICE("LED bright_value_v2 -> %d", brightness);
        /* Cập nhật duty cycle LEDC PWM theo độ sáng */
    } else if (dp_id == DPID_TEMP_VALUE_V2) {
        int kelvin_scale = dp->value.dp_value; /* 0..1000 */
        PR_NOTICE("LED temp_value_v2 -> %d", kelvin_scale);
    }`
        : template.category === 'sensor'
          ? `    /* Cảm biến gửi dữ liệu định kỳ lên Tuya Cloud */
    /* Ví dụ: báo cáo nhiệt độ (25.4°C -> 254) và độ ẩm (60%) */
    /* tuya_iot_dp_obj_report(&client, NULL, &temp_dp, 1, 0); */
    (void)dp_id;
    (void)dp;`
          : template.category === 'curtain'
            ? `    if (dp_id == DPID_PERCENT_CONTROL) {
        int percent = dp->value.dp_value; /* 0..100 */
        PR_NOTICE("Curtain percent_control -> %d%%", percent);
    } else if (dp_id == DPID_CONTROL) {
        PR_NOTICE("Curtain control enum -> %d", dp->value.dp_enum);
    }`
            : `    if (dp_id == DPID_SWITCH_1) {
        bool is_on = dp->value.dp_bool;
        tal_gpio_write(PIN_RELAY_1, is_on ? TUYA_GPIO_LEVEL_HIGH : TUYA_GPIO_LEVEL_LOW);
        PR_NOTICE("Relay 1 -> %s", is_on ? "ON" : "OFF");
    }`;

    return `/**
 * Mã khởi tạo mẫu TuyaOpen cho ESP32-C3
 * Thiết bị: ${deviceName || template.productName}
 * Chân tham khảo: Output GPIO${relayPin} · LED GPIO${ledPin} · Nút reset GPIO${btnPin}
 */
#include "tuya_config.h"
#include "tuya_iot.h"
#include "tal_api.h"
#include "tal_gpio.h"
#include "tal_log.h"

static tuya_iot_client_t g_client;

static void user_event_handler_on(tuya_iot_client_t *client, tuya_event_msg_t *event)
{
    switch (event->id) {
    case TUYA_EVENT_BIND_START:
        PR_INFO("Sẵn sàng ghép nối qua app Tuya Smart (BLE/Wi-Fi)");
        break;
    case TUYA_EVENT_MQTT_CONNECTED:
        PR_INFO("Đã kết nối Tuya Cloud thành công");
        break;
    case TUYA_EVENT_DP_RECEIVE_OBJ: {
        dp_obj_recv_t *dpobj = event->value.dpobj;
        for (uint32_t i = 0; i < dpobj->dpscnt; i++) {
            dp_obj_t *dp = &dpobj->dps[i];
            uint8_t dp_id = dp->id;
${handlerSnippet}
        }
        /* Phản hồi lại trạng thái DP mới nhất lên Tuya Cloud */
        tuya_iot_dp_obj_report(client, dpobj->devid, dpobj->dps, dpobj->dpscnt, 0);
        break;
    }
    default:
        break;
    }
}

void app_init_hardware(void)
{
    TUYA_GPIO_BASE_CFG_T out_cfg = {
        .mode = TUYA_GPIO_PUSH_PULL,
        .direct = TUYA_GPIO_OUTPUT,
        .level = TUYA_GPIO_LEVEL_LOW,
    };
${activePins
  .filter((p) => p.key !== 'BTN_RESET' && !p.key.startsWith('I2C') && !p.key.startsWith('ADC'))
  .map((p) => `    tal_gpio_init(PIN_${p.key}, &out_cfg);`)
  .join('\n')}
}
`;
  }, [activePins, template, deviceName]);

  const flashCommands = useMemo(() => {
    const authStep =
      authMethod === 'cli'
        ? `# Bước 5: Ghi license TuyaOpen qua Serial Monitor
tos.py monitor -p ${sanitizedPort} -b 115200
# Khi thấy dấu nhắc tuya> gõ lệnh sau:
tuya> auth ${sanitizedUuid} ${sanitizedAuthKey}
tuya> auth-read`
        : authMethod === 'tyutool'
          ? `# Bước 5: Ghi license TuyaOpen bằng công cụ tyutool
tyutool authorize -p ${sanitizedPort} --uuid ${sanitizedUuid} --authkey ${sanitizedAuthKey}`
          : `# Bước 5: License đã được nhúng trong include/tuya_config.h
# Sau khi nạp xong chỉ cần mở Serial Monitor để theo dõi ghép nối:
tos.py monitor -p ${sanitizedPort} -b 115200`;

    return `# Bước 1: Kích hoạt môi trường TuyaOpen (chạy trong thư mục TuyaOpen)
. ./export.sh

# Bước 2: Chọn cấu hình board ESP32-C3 (chọn ESP32-C3.config)
tos.py config choice

# Bước 3: Biên dịch firmware
tos.py build

# Bước 4: Nạp firmware xuống ESP32-C3 (giữ nút BOOT/GPIO9 nếu không tự vào chế độ nạp)
tos.py flash -p ${sanitizedPort}

${authStep}`;
  }, [authMethod, sanitizedPort, sanitizedUuid, sanitizedAuthKey]);

  const activeCodeContent =
    codeTab === 'config'
      ? tuyaConfigHeader
      : codeTab === 'main'
        ? appMainCode
        : flashCommands;

  const activeFilename =
    codeTab === 'config'
      ? 'tuya_config.h'
      : codeTab === 'main'
        ? 'app_main.c'
        : 'flash_esp32c3.sh';

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleDownload = () => {
    const blob = new Blob([activeCodeContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleRegister = async () => {
    setRegistering(true);
    try {
      await onRegisterDevice({
        name: deviceName.trim() || template.productName,
        roomId: roomId || rooms[0]?.id || 'unassigned',
        category: template.category,
        productName: `${template.productName} (TuyaOpen)`,
      });
    } finally {
      setRegistering(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Intro Hero Surface */}
      <section className="rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0E6B6E] text-white dark:bg-[#2CA5A8] dark:text-[#0E1315]">
              <Cpu className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                Tạo thiết bị Tuya từ bo mạch ESP32-C3
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-[#646E78] dark:text-[#8E98A4]">
                Chọn loại thiết bị muốn tự làm, chỉnh chân GPIO phù hợp bo mạch ESP32-C3 của bạn, tải mã cấu hình{' '}
                <code className="font-mono text-xs">TuyaOpen</code> và lệnh nạp{' '}
                <code className="font-mono text-xs">tos.py</code> để ghép nối trực tiếp vào app Tuya Smart.
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#646E78] dark:text-[#8E98A4]">
                <span>Framework: TuyaOpen (ESP32-C3)</span>
                <span aria-hidden="true">·</span>
                <span>Flash khuyên dùng: 4MB trở lên</span>
                <span aria-hidden="true">·</span>
                <span>Kết nối: Wi-Fi 2.4GHz + BLE ghép nối</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={registering}
            onClick={handleRegister}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0E6B6E] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0A5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            {registering ? 'Đang thêm...' : 'Thêm mẫu này vào Tuya Home'}
          </button>
        </div>
      </section>

      {/* Main Builder Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Template & Hardware Config */}
        <section className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
            <h3 className="font-display text-base font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
              1. Cấu hình thiết bị &amp; nạp
            </h3>

            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                  Loại thiết bị tự làm
                </label>
                <select
                  value={templateId}
                  onChange={(e) => {
                    const next = TEMPLATES.find((t) => t.id === e.target.value);
                    setTemplateId(e.target.value);
                    if (next) setDeviceName(next.productName);
                  }}
                  className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                >
                  {TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} ({t.tuyaCat})
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-[#646E78] dark:text-[#8E98A4]">
                  DP chính: <span className="font-mono">{template.dpSummary}</span>
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                    Tên thiết bị
                  </label>
                  <input
                    type="text"
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                    Phòng lắp đặt
                  </label>
                  <select
                    value={roomId}
                    onChange={(e) => setRoomId(e.target.value)}
                    className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                  >
                    {rooms.length === 0 && <option value="unassigned">Chưa phân phòng</option>}
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                    Product ID (PID) từ Tuya
                  </label>
                  <input
                    type="text"
                    value={productId}
                    onChange={(e) => setProductId(e.target.value)}
                    placeholder="xxxxxxxxxxxxxxxx"
                    className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 font-mono text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                    Cổng USB-Serial
                  </label>
                  <input
                    type="text"
                    value={serialPort}
                    onChange={(e) => setSerialPort(e.target.value)}
                    placeholder="COM3 hoặc /dev/ttyUSB0"
                    className="w-full rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 font-mono text-sm text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                  />
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                  Cách ghi License (UUID + AuthKey)
                </p>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#F1F3F2] p-1 dark:bg-[#1C2026]">
                  {[
                    { id: 'cli', label: 'Serial CLI' },
                    { id: 'tyutool', label: 'tyutool' },
                    { id: 'header', label: 'Trong code' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAuthMethod(opt.id as AuthMethod)}
                      className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                        authMethod === opt.id
                          ? 'bg-white text-[#0E6B6E] shadow-sm dark:bg-[#2A313B] dark:text-[#38B2AC]'
                          : 'text-[#646E78] hover:text-[#171A1D] dark:text-[#8E98A4] dark:hover:text-[#EEF0F2]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3 rounded-lg border border-[#E6E8E7] bg-[#F9FAFA] p-3.5 dark:border-[#262B33] dark:bg-[#14171C]">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                    <KeyRound className="w-3.5 h-3.5 text-[#0E6B6E] dark:text-[#38B2AC]" />
                    Khóa License TuyaOpen (UUID &amp; AuthKey)
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAuthKey((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0E6B6E] hover:underline dark:text-[#38B2AC]"
                  >
                    {showAuthKey ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    {showAuthKey ? 'Ẩn key' : 'Hiện key'}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#646E78] dark:text-[#8E98A4]">
                      TuyaOpen UUID
                    </label>
                    <input
                      type="text"
                      value={licenseUuid}
                      onChange={(e) => setLicenseUuid(e.target.value)}
                      placeholder="uuidxxxxxxxxxxxxxxxx"
                      className="w-full rounded-lg border border-[#DCE1DF] bg-white px-2.5 py-1.5 font-mono text-xs text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#646E78] dark:text-[#8E98A4]">
                      TuyaOpen AuthKey
                    </label>
                    <input
                      type={showAuthKey ? 'text' : 'password'}
                      value={licenseAuthKey}
                      onChange={(e) => setLicenseAuthKey(e.target.value)}
                      placeholder="keyxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                      className="w-full rounded-lg border border-[#DCE1DF] bg-white px-2.5 py-1.5 font-mono text-xs text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                    />
                  </div>
                </div>
                <p className="text-[11px] leading-relaxed text-[#646E78] dark:text-[#8E98A4]">
                  Nhập cặp <strong>TuyaOpen UUID + AuthKey</strong> lấy từ{' '}
                  <code className="font-mono">iot.tuya.com</code> (mục Product → Hardware Development → TuyaOpen License) để tự động điền vào lệnh nạp / <code className="font-mono">tuya_config.h</code>. Hệ thống không tự sinh được khóa này vì khóa phải do máy chủ Tuya cấp phát.
                </p>
              </div>
            </div>
          </div>

          {/* GPIO Mapping Table */}
          <div className="rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
            <h3 className="font-display text-base font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
              2. Bảng nối chân GPIO ESP32-C3
            </h3>
            <p className="mt-1 text-xs text-[#646E78] dark:text-[#8E98A4]">
              Tùy chỉnh chân phù hợp sơ đồ mạch của bạn. Code C sẽ tự động cập nhật theo.
            </p>

            <div className="mt-4 divide-y divide-[#F0F2F1] dark:divide-[#232830]">
              {activePins.map((pin) => (
                <div
                  key={pin.key}
                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                      {pin.role}
                    </p>
                    <p className="text-xs text-[#646E78] dark:text-[#8E98A4]">
                      <span className="font-mono">{pin.key}</span> · {pin.note}
                    </p>
                  </div>
                  <select
                    value={pin.gpio}
                    aria-label={`Chọn chân GPIO cho ${pin.role}`}
                    onChange={(e) =>
                      setCustomPins((prev) => ({
                        ...prev,
                        [`${template.id}:${pin.key}`]: Number(e.target.value),
                      }))
                    }
                    className="shrink-0 rounded-lg border border-[#DCE1DF] bg-white px-2.5 py-1.5 font-mono text-xs font-medium text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2] tabular-nums"
                  >
                    {SAFE_GPIOS.map((g) => (
                      <option key={g} value={g}>
                        GPIO{g}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            {pinWarnings.length > 0 && (
              <div className="mt-4 space-y-1.5 rounded-lg bg-[#FFF8EB] p-3 text-xs text-[#9A4B00] dark:bg-[#2B2012] dark:text-[#FDBA74]">
                {pinWarnings.map((warn) => (
                  <div key={warn} className="flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{warn}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: Direct USB Web Serial Flasher + Code / Command Generator */}
        <section className="lg:col-span-7 flex flex-col gap-6">
          <Esp32WebFlasher
            licenseUuid={licenseUuid}
            licenseAuthKey={licenseAuthKey}
            deviceName={deviceName || template.productName}
          />

          <div className="flex flex-1 flex-col rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-lg bg-[#F1F3F2] p-1 dark:bg-[#1C2026]">
                {[
                  { id: 'commands', label: 'Lệnh nạp' },
                  { id: 'config', label: 'tuya_config.h' },
                  { id: 'main', label: 'app_main.c' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCodeTab(tab.id as CodeTab)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      codeTab === tab.id
                        ? 'bg-white text-[#171A1D] shadow-sm dark:bg-[#2A313B] dark:text-[#EEF0F2]'
                        : 'text-[#646E78] hover:text-[#171A1D] dark:text-[#8E98A4] dark:hover:text-[#EEF0F2]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(activeCodeContent, codeTab)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE1DF] px-3 py-1.5 text-xs font-medium text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:text-[#EEF0F2] dark:hover:bg-[#22272F]"
                >
                  {copiedId === codeTab ? (
                    <Check className="w-3.5 h-3.5 text-[#0E6B6E] dark:text-[#38B2AC]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedId === codeTab ? 'Đã sao chép' : 'Sao chép'}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE1DF] px-3 py-1.5 text-xs font-medium text-[#171A1D] hover:bg-[#F4F6F5] dark:border-[#2C333C] dark:text-[#EEF0F2] dark:hover:bg-[#22272F]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Tải {activeFilename}
                </button>
              </div>
            </div>

            <div className="mt-4 flex-1 overflow-hidden rounded-xl border border-[#232830] bg-[#14171C]">
              <div className="flex items-center justify-between border-b border-[#252B34] px-4 py-2 text-[11px] font-mono text-[#9AA4B0]">
                <span className="inline-flex items-center gap-2">
                  <Terminal className="w-3.5 h-3.5" />
                  {activeFilename}
                </span>
                <span>ESP32-C3 · TuyaOpen</span>
              </div>
              <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-[#E4E9EE]">
                <code>{activeCodeContent}</code>
              </pre>
            </div>
          </div>

          {/* 5-Step Hardware Workflow */}
          <div className="rounded-xl border border-[#E6E8E7] bg-white p-6 dark:border-[#262B33] dark:bg-[#181B20]">
            <h3 className="font-display text-base font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
              3. Các bước hoàn chỉnh để tạo thiết bị ESP32-C3 chạy Tuya
            </h3>
            <ol className="mt-4 space-y-4 divide-y divide-[#F0F2F1] text-sm dark:divide-[#232830]">
              {[
                {
                  num: '01',
                  title: 'Tạo Product trên Tuya IoT Platform để lấy PID',
                  desc: 'Vào iot.tuya.com → Product → Create → chọn đúng danh mục (ví dụ Công tắc / Đèn / Cảm biến) và các mã DP trùng với bảng cấu hình.',
                },
                {
                  num: '02',
                  title: 'Nhận cặp License riêng cho TuyaOpen (UUID + AuthKey)',
                  desc: 'Mỗi bo mạch ESP32-C3 cần 1 cặp UUID và AuthKey thuộc loại TuyaOpen. Lưu ý: license TuyaOS thông thường sẽ không kích hoạt được trên firmware TuyaOpen.',
                },
                {
                  num: '03',
                  title: 'Cài đặt TuyaOpen trên máy tính và chọn ESP32-C3',
                  desc: 'Tải kho mã TuyaOpen về máy, chạy lệnh . ./export.sh rồi chép 2 file tuya_config.h và app_main.c ở trên vào dự án ứng dụng của bạn.',
                },
                {
                  num: '04',
                  title: 'Biên dịch, nạp firmware và cấp quyền license trực tiếp',
                  desc: 'Nạp file .bin trực tiếp ngay tại mục "Nạp trực tiếp vào bo ESP32-C3 qua USB" phía trên (hoặc chạy tos.py build / flash), sau đó bấm "Ghi UUID & AuthKey vào board" ở tab Ghi License & Serial.',
                },
                {
                  num: '05',
                  title: 'Ghép nối bằng app Tuya Smart và đồng bộ về đây',
                  desc: 'Cấp nguồn lại cho ESP32-C3 (nhấn giữ nút BOOT/GPIO9 khoảng 5 giây nếu cần), mở app Tuya Smart để thêm thiết bị qua Bluetooth/Wi-Fi 2.4GHz.',
                },
              ].map((s, idx) => (
                <li key={s.num} className={`flex gap-3.5 ${idx > 0 ? 'pt-4' : ''}`}>
                  <span className="font-mono text-xs font-medium text-[#0E6B6E] dark:text-[#38B2AC] tabular-nums shrink-0 pt-0.5">
                    {s.num}.
                  </span>
                  <div>
                    <h4 className="font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                      {s.title}
                    </h4>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#646E78] dark:text-[#8E98A4]">
                      {s.desc}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </div>
    </div>
  );
}
