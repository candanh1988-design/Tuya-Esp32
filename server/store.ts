import fs from 'node:fs';
import path from 'node:path';
import type { HubState } from '../src/types/smartHome.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'hub-state.json');

function assertConfinedPath(targetPath: string, baseDir: string) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Đường dẫn lưu trữ không hợp lệ.');
  }
}

export function createInitialHubState(): HubState {
  const now = new Date().toISOString();
  return {
    homeName: 'MTMN SMART',
    rooms: [
      {
        id: 'room-living',
        name: 'Phòng khách',
        imageUrl: '/src/assets/images/room_living_modern_1798571189296.jpg',
        description: 'Không gian sinh hoạt chung và tiếp khách',
        floor: 'Tầng 1',
      },
      {
        id: 'room-bedroom',
        name: 'Phòng ngủ',
        imageUrl: '/src/assets/images/room_bedroom_calm_1798571191046.jpg',
        description: 'Ánh sáng dịu nhẹ và kiểm soát nhiệt độ nghỉ ngơi',
        floor: 'Tầng 1',
      },
      {
        id: 'room-kitchen',
        name: 'Nhà bếp',
        imageUrl: '/src/assets/images/room_kitchen_clean_1798571189185.jpg',
        description: 'Khu vực nấu nướng và ổ cắm thiết bị công suất',
        floor: 'Tầng 1',
      },
      {
        id: 'room-workspace',
        name: 'Phòng làm việc',
        imageUrl: '/src/assets/images/room_workspace_studio_1798571192022.jpg',
        description: 'Góc tập trung với đèn bàn và điều hòa riêng',
        floor: 'Tầng 2',
      },
    ],
    devices: [
      {
        id: 'mtmn-2ch-living',
        name: 'MTMN 2CH · Phòng khách',
        roomId: 'room-living',
        category: 'switch',
        tuyaCategory: 'kg',
        productName: 'Máy Tính Mũi Né 2CH',
        online: true,
        isOn: true,
        source: 'local',
        powerWatts: 25,
        dps: [
          { code: 'switch_1', value: true },
          { code: 'switch_2', value: true },
        ],
        updatedAt: now,
      },
      {
        id: 'bf81a4living01lamp',
        name: 'Đèn trần phòng khách',
        roomId: 'room-living',
        category: 'light',
        tuyaCategory: 'dj',
        productName: 'Đèn LED RGBCW Tuya',
        online: true,
        isOn: true,
        source: 'local',
        brightness: 78,
        colorTempK: 3400,
        colorHex: '#FFE2BA',
        powerWatts: 18.4,
        dps: [
          { code: 'switch_led', value: true },
          { code: 'bright_value_v2', value: 780 },
          { code: 'temp_value_v2', value: 184 },
        ],
        updatedAt: now,
      },
      {
        id: 'bf81a4living02ac',
        name: 'Điều hòa phòng khách',
        roomId: 'room-living',
        category: 'climate',
        tuyaCategory: 'kt',
        productName: 'Bộ điều khiển IR/Wi-Fi',
        online: true,
        isOn: true,
        source: 'local',
        targetTemp: 24,
        currentTemp: 25.5,
        humidity: 58,
        climateMode: 'cool',
        powerWatts: 620,
        dps: [
          { code: 'switch', value: true },
          { code: 'temp_set', value: 24 },
          { code: 'mode', value: 'cool' },
        ],
        updatedAt: now,
      },
      {
        id: 'bf81a4living03curt',
        name: 'Rèm cửa ban công',
        roomId: 'room-living',
        category: 'curtain',
        tuyaCategory: 'cl',
        productName: 'Động cơ rèm Zigbee Tuya',
        online: true,
        isOn: true,
        source: 'local',
        position: 65,
        dps: [
          { code: 'control', value: 'open' },
          { code: 'percent_control', value: 65 },
        ],
        updatedAt: now,
      },
      {
        id: 'bf81a4living04sens',
        name: 'Cảm biến nhiệt ẩm',
        roomId: 'room-living',
        category: 'sensor',
        tuyaCategory: 'wsdcg',
        productName: 'Cảm biến Zigbee 3.0',
        online: true,
        isOn: true,
        source: 'local',
        currentTemp: 25.2,
        humidity: 56,
        battery: 88,
        triggered: false,
        dps: [
          { code: 'va_temperature', value: 252 },
          { code: 'va_humidity', value: 56 },
          { code: 'battery_percentage', value: 88 },
        ],
        updatedAt: now,
      },
      {
        id: 'bf81a4bed01lamp',
        name: 'Đèn ngủ đầu giường',
        roomId: 'room-bedroom',
        category: 'light',
        tuyaCategory: 'dj',
        productName: 'Đèn thả thông minh',
        online: true,
        isOn: true,
        source: 'local',
        brightness: 42,
        colorTempK: 2800,
        colorHex: '#FFC98B',
        powerWatts: 5.2,
        dps: [
          { code: 'switch_led', value: true },
          { code: 'bright_value_v2', value: 420 },
          { code: 'temp_value_v2', value: 26 },
        ],
        updatedAt: now,
      },
      {
        id: 'bf81a4bed02fan',
        name: 'Quạt trần phòng ngủ',
        roomId: 'room-bedroom',
        category: 'fan',
        tuyaCategory: 'fs',
        productName: 'Quạt trần DC Wi-Fi',
        online: true,
        isOn: false,
        source: 'local',
        fanSpeed: 2,
        powerWatts: 0,
        dps: [
          { code: 'switch', value: false },
          { code: 'fan_speed_enum', value: '2' },
        ],
        updatedAt: now,
      },
      {
        id: 'bf81a4bed03curt',
        name: 'Rèm chắn sáng',
        roomId: 'room-bedroom',
        category: 'curtain',
        tuyaCategory: 'cl',
        productName: 'Rèm cuốn tự động Tuya',
        online: true,
        isOn: false,
        source: 'local',
        position: 15,
        dps: [
          { code: 'control', value: 'close' },
          { code: 'percent_control', value: 15 },
        ],
        updatedAt: now,
      },
      {
        id: 'bf81a4kit01led',
        name: 'Đèn hắt tủ bếp',
        roomId: 'room-kitchen',
        category: 'light',
        tuyaCategory: 'dd',
        productName: 'LED dây COB 24V Tuya',
        online: true,
        isOn: true,
        source: 'local',
        brightness: 90,
        colorTempK: 3900,
        colorHex: '#FFF0D6',
        powerWatts: 14.0,
        dps: [
          { code: 'switch_led', value: true },
          { code: 'bright_value_v2', value: 900 },
          { code: 'temp_value_v2', value: 315 },
        ],
        updatedAt: now,
      },
      {
        id: 'bf81a4kit02plug',
        name: 'Ổ cắm máy pha cà phê',
        roomId: 'room-kitchen',
        category: 'plug',
        tuyaCategory: 'cz',
        productName: 'Ổ cắm đo điện năng 16A',
        online: true,
        isOn: false,
        source: 'local',
        powerWatts: 0,
        dps: [
          { code: 'switch_1', value: false },
          { code: 'cur_power', value: 0 },
        ],
        updatedAt: now,
      },
      {
        id: 'bf81a4work01lamp',
        name: 'Đèn bàn làm việc',
        roomId: 'room-workspace',
        category: 'light',
        tuyaCategory: 'dj',
        productName: 'Đèn bàn chống cận Wi-Fi',
        online: true,
        isOn: true,
        source: 'local',
        brightness: 85,
        colorTempK: 4800,
        colorHex: '#F3F7FF',
        powerWatts: 11.2,
        dps: [
          { code: 'switch_led', value: true },
          { code: 'bright_value_v2', value: 850 },
          { code: 'temp_value_v2', value: 552 },
        ],
        updatedAt: now,
      },
      {
        id: 'bf81a4work02switch',
        name: 'Công tắc ổ điện bàn',
        roomId: 'room-workspace',
        category: 'plug',
        tuyaCategory: 'cz',
        productName: 'Ổ cắm thông minh bàn làm việc',
        online: true,
        isOn: true,
        source: 'local',
        powerWatts: 46.5,
        dps: [{ code: 'switch_1', value: true }],
        updatedAt: now,
      },
    ],
    scenes: [
      {
        id: 'scene-morning',
        name: 'Buổi sáng tràn năng lượng',
        description: 'Mở rèm phòng khách, bật nhẹ đèn bếp và tắt đèn ngủ.',
        icon: 'sun',
        actions: [
          {
            deviceId: 'bf81a4living03curt',
            commands: [{ code: 'percent_control', value: 100 }],
            summary: 'Mở rèm ban công 100%',
          },
          {
            deviceId: 'bf81a4bed01lamp',
            commands: [{ code: 'switch_led', value: false }],
            summary: 'Tắt đèn ngủ',
          },
          {
            deviceId: 'bf81a4kit01led',
            commands: [
              { code: 'switch_led', value: true },
              { code: 'bright_value_v2', value: 950 },
            ],
            summary: 'Bật đèn hắt tủ bếp 95%',
          },
        ],
      },
      {
        id: 'scene-focus',
        name: 'Tập trung làm việc',
        description: 'Đặt ánh sáng trắng trung tính cho phòng làm việc và bật nguồn bàn.',
        icon: 'briefcase',
        actions: [
          {
            deviceId: 'bf81a4work01lamp',
            commands: [
              { code: 'switch_led', value: true },
              { code: 'bright_value_v2', value: 950 },
              { code: 'temp_value_v2', value: 650 },
            ],
            summary: 'Đèn bàn 95% · 5200K',
          },
          {
            deviceId: 'bf81a4work02switch',
            commands: [{ code: 'switch_1', value: true }],
            summary: 'Bật công tắc bàn làm việc',
          },
        ],
      },
      {
        id: 'scene-cinema',
        name: 'Thư giãn buổi tối',
        description: 'Hạ rèm, giảm độ sáng đèn trần xuống 25% ánh vàng ấm.',
        icon: 'film',
        actions: [
          {
            deviceId: 'bf81a4living03curt',
            commands: [{ code: 'percent_control', value: 0 }],
            summary: 'Đóng rèm ban công 0%',
          },
          {
            deviceId: 'bf81a4living01lamp',
            commands: [
              { code: 'switch_led', value: true },
              { code: 'bright_value_v2', value: 250 },
              { code: 'temp_value_v2', value: 60 },
            ],
            summary: 'Đèn trần 25% · 2900K',
          },
        ],
      },
      {
        id: 'scene-sleep',
        name: 'Đi ngủ an tâm',
        description: 'Tắt toàn bộ đèn sinh hoạt, giữ đèn ngủ dịu và điều hòa 26°C.',
        icon: 'moon',
        actions: [
          {
            deviceId: 'bf81a4living01lamp',
            commands: [{ code: 'switch_led', value: false }],
            summary: 'Tắt đèn phòng khách',
          },
          {
            deviceId: 'bf81a4kit01led',
            commands: [{ code: 'switch_led', value: false }],
            summary: 'Tắt đèn bếp',
          },
          {
            deviceId: 'bf81a4bed01lamp',
            commands: [
              { code: 'switch_led', value: true },
              { code: 'bright_value_v2', value: 150 },
            ],
            summary: 'Đèn ngủ dịu 15%',
          },
          {
            deviceId: 'bf81a4living02ac',
            commands: [{ code: 'temp_set', value: 26 }],
            summary: 'Điều hòa phòng khách 26°C',
          },
        ],
      },
    ],
    automations: [
      {
        id: 'auto-morning-curtain',
        name: 'Tự mở rèm đón nắng',
        enabled: true,
        triggerType: 'schedule',
        time: '06:30',
        days: ['T2', 'T3', 'T4', 'T5', 'T6'],
        conditionText: 'Vào 06:30 · Thứ 2 đến Thứ 6',
        actionSummary: 'Chạy kịch bản "Buổi sáng tràn năng lượng"',
        sceneId: 'scene-morning',
      },
      {
        id: 'auto-coffee-morning',
        name: 'Khởi động máy pha cà phê',
        enabled: false,
        triggerType: 'schedule',
        time: '07:00',
        days: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
        conditionText: 'Hàng ngày lúc 07:00',
        actionSummary: 'Bật ổ cắm máy pha cà phê',
        targetDeviceId: 'bf81a4kit02plug',
        targetCommands: [{ code: 'switch_1', value: true }],
      },
      {
        id: 'auto-night-off',
        name: 'Chuyển chế độ ngủ đêm',
        enabled: true,
        triggerType: 'schedule',
        time: '23:00',
        days: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
        conditionText: 'Hàng ngày lúc 23:00',
        actionSummary: 'Chạy kịch bản "Đi ngủ an tâm"',
        sceneId: 'scene-sleep',
      },
    ],
    recentCommands: [],
  };
}

export function loadHubState(): HubState {
  try {
    assertConfinedPath(STORE_PATH, DATA_DIR);
    if (!fs.existsSync(STORE_PATH)) {
      const initial = createInitialHubState();
      saveHubState(initial);
      return initial;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as HubState;
    if (!parsed || !Array.isArray(parsed.rooms) || !Array.isArray(parsed.devices)) {
      throw new Error('Dữ liệu lưu trữ không hợp lệ.');
    }
    return parsed;
  } catch {
    const initial = createInitialHubState();
    saveHubState(initial);
    return initial;
  }
}

export function saveHubState(state: HubState): void {
  assertConfinedPath(STORE_PATH, DATA_DIR);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = path.resolve(DATA_DIR, `hub-state.${process.pid}.tmp`);
  assertConfinedPath(tmpPath, DATA_DIR);
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}
