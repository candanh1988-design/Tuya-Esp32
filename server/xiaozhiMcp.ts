import WebSocket from 'ws';
import type { HubState, SmartDevice, SmartScene, TuyaDpItem, XiaozhiStatus } from '../src/types/smartHome.ts';

export interface XiaozhiBridgeDeps {
  getState: () => HubState;
  executeDeviceCommands: (
    deviceId: string,
    commands: TuyaDpItem[]
  ) => Promise<{ ok: boolean; device?: SmartDevice; message: string; transport: string }>;
  executeScene: (
    sceneId: string
  ) => Promise<{ ok: boolean; scene?: SmartScene; message: string }>;
  onStateMutated?: () => void;
}

const ALLOWED_HOST_SUFFIX = '.xiaozhi.me';
const ALLOWED_EXACT_HOST = 'api.xiaozhi.me';
const MAX_PAYLOAD_BYTES = 64 * 1024;
const PING_INTERVAL_MS = 30_000;
const RECONNECT_BASE_MS = 3_000;
const RECONNECT_MAX_MS = 30_000;

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

const MCP_TOOLS = [
  {
    name: 'list_devices',
    description:
      'Liệt kê toàn bộ phòng, công tắc 2 kênh và thiết bị nhà thông minh cùng trạng thái bật/tắt hiện tại.',
    inputSchema: {
      type: 'object',
      properties: {
        room: {
          type: 'string',
          description: 'Tùy chọn: lọc theo tên phòng (ví dụ: Phòng khách, Phòng ngủ).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'control_switch',
    description:
      'Bật, tắt hoặc đảo trạng thái một công tắc hoặc thiết bị. Hỗ trợ công tắc 2 kênh (kênh 1, kênh 2, hoặc cả 2 kênh).',
    inputSchema: {
      type: 'object',
      properties: {
        device_id: {
          type: 'string',
          description: 'Mã thiết bị (lấy từ list_devices). Có thể bỏ trống nếu cung cấp device_name.',
        },
        device_name: {
          type: 'string',
          description: 'Tên gần đúng của thiết bị hoặc phòng (ví dụ: "phòng khách", "đèn trần").',
        },
        channel: {
          type: 'string',
          enum: ['1', '2', 'all'],
          description: 'Với công tắc 2 kênh: "1", "2", hoặc "all". Mặc định: "all".',
        },
        action: {
          type: 'string',
          enum: ['on', 'off', 'toggle'],
          description: 'Hành động cần thực hiện: bật (on), tắt (off), hoặc đảo trạng thái (toggle).',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_scenes',
    description: 'Liệt kê các kịch bản nhà thông minh hiện có (ví dụ: Đi ngủ an tâm, Buổi sáng).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'run_scene',
    description: 'Chạy một kịch bản nhà thông minh theo mã hoặc tên kịch bản.',
    inputSchema: {
      type: 'object',
      properties: {
        scene_id: {
          type: 'string',
          description: 'Mã kịch bản (lấy từ list_scenes).',
        },
        scene_name: {
          type: 'string',
          description: 'Tên gần đúng của kịch bản (ví dụ: "đi ngủ", "buổi sáng").',
        },
      },
      additionalProperties: false,
    },
  },
];

function validateXiaozhiEndpoint(rawUrl: string): { validUrl: URL; host: string; tokenTail: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024) {
    throw new Error('URL MCP Endpoint Xiaozhi không hợp lệ.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Định dạng URL không hợp lệ. Ví dụ: wss://api.xiaozhi.me/mcp/?token=...');
  }

  if (parsed.protocol !== 'wss:') {
    throw new Error('Chỉ chấp nhận kết nối bảo mật wss:// cho Xiaozhi MCP.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URL Xiaozhi MCP không được chứa thông tin đăng nhập trực tiếp.');
  }

  const host = parsed.hostname.toLowerCase();
  const isAllowedHost = host === ALLOWED_EXACT_HOST || host.endsWith(ALLOWED_HOST_SUFFIX);
  if (!isAllowedHost) {
    throw new Error('Tên miền không hợp lệ. Chỉ hỗ trợ máy chủ chính thức *.xiaozhi.me.');
  }

  if (parsed.port && parsed.port !== '443') {
    throw new Error('Cổng kết nối Xiaozhi MCP không hợp lệ.');
  }

  if (!parsed.pathname.startsWith('/mcp')) {
    throw new Error('Đường dẫn MCP phải bắt đầu bằng /mcp.');
  }

  const token = parsed.searchParams.get('token')?.trim() ?? '';
  if (token.length < 8 || token.length > 512) {
    throw new Error('Thiếu hoặc sai định dạng tham số token trong URL Xiaozhi MCP.');
  }

  const tokenTail = token.slice(-4);
  return { validUrl: parsed, host, tokenTail };
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function getChannelBool(device: SmartDevice, code: string): boolean {
  const dp = device.dps.find((item) => item.code === code);
  return dp?.value === true;
}

function buildCommandsForDevice(
  device: SmartDevice,
  channel: '1' | '2' | 'all',
  action: 'on' | 'off' | 'toggle'
): TuyaDpItem[] {
  const hasSw1 = device.dps.some((d) => d.code === 'switch_1');
  const hasSw2 = device.dps.some((d) => d.code === 'switch_2');
  const resolveNext = (curr: boolean) => (action === 'toggle' ? !curr : action === 'on');

  if (hasSw1 && hasSw2) {
    if (channel === '1') {
      return [{ code: 'switch_1', value: resolveNext(getChannelBool(device, 'switch_1')) }];
    }
    if (channel === '2') {
      return [{ code: 'switch_2', value: resolveNext(getChannelBool(device, 'switch_2')) }];
    }
    const next1 = resolveNext(getChannelBool(device, 'switch_1'));
    const next2 = resolveNext(getChannelBool(device, 'switch_2'));
    return [
      { code: 'switch_1', value: next1 },
      { code: 'switch_2', value: next2 },
    ];
  }

  const primaryCode =
    device.category === 'light' && device.dps.some((d) => d.code === 'switch_led')
      ? 'switch_led'
      : hasSw1
        ? 'switch_1'
        : device.dps.some((d) => d.code === 'switch')
          ? 'switch'
          : 'switch_1';

  return [{ code: primaryCode, value: resolveNext(device.isOn) }];
}

export class XiaozhiMcpBridge {
  private deps: XiaozhiBridgeDeps;
  private ws: WebSocket | null = null;
  private endpointUrl: string | null = null;
  private host: string | null = null;
  private tokenTail: string | null = null;
  private source: 'env' | 'manual' | null = null;
  private state: XiaozhiStatus['state'] = 'disconnected';
  private connectedAt: string | null = null;
  private lastError: string | null = null;
  private lastToolCall: XiaozhiStatus['lastToolCall'] = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private intentionallyClosed = true;

  constructor(deps: XiaozhiBridgeDeps) {
    this.deps = deps;
  }

  getStatus(): XiaozhiStatus {
    return {
      configured: Boolean(this.endpointUrl),
      source: this.source,
      state: this.state,
      host: this.host,
      tokenTail: this.tokenTail,
      connectedAt: this.connectedAt,
      lastError: this.lastError,
      lastToolCall: this.lastToolCall,
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    };
  }

  startFromEnv(): void {
    const envUrl = process.env.XIAOZHI_MCP_ENDPOINT?.trim();
    if (!envUrl) return;
    try {
      this.connect(envUrl, 'env');
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'XIAOZHI_MCP_ENDPOINT không hợp lệ.';
      this.state = 'error';
      console.warn('[Xiaozhi MCP] Biến môi trường XIAOZHI_MCP_ENDPOINT không hợp lệ.');
    }
  }

  connect(rawUrl: string, source: 'env' | 'manual' = 'manual'): XiaozhiStatus {
    const { validUrl, host, tokenTail } = validateXiaozhiEndpoint(rawUrl);
    this.disconnect();

    this.endpointUrl = validUrl.toString();
    this.host = host;
    this.tokenTail = tokenTail;
    this.source = source;
    this.intentionallyClosed = false;
    this.reconnectAttempts = 0;
    this.lastError = null;

    this.openSocket();
    return this.getStatus();
  }

  disconnect(): XiaozhiStatus {
    this.intentionallyClosed = true;
    this.clearTimers();

    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.close(1000, 'Disconnected by user');
      } catch {
        // ignore socket close error
      }
      this.ws = null;
    }

    this.endpointUrl = null;
    this.host = null;
    this.tokenTail = null;
    this.source = null;
    this.connectedAt = null;
    this.state = 'disconnected';
    this.reconnectAttempts = 0;
    return this.getStatus();
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private openSocket(): void {
    if (!this.endpointUrl || this.intentionallyClosed) return;
    this.clearTimers();
    this.state = 'connecting';

    const socket = new WebSocket(this.endpointUrl, {
      handshakeTimeout: 12_000,
      maxPayload: MAX_PAYLOAD_BYTES,
    });
    this.ws = socket;

    socket.on('open', () => {
      if (this.ws !== socket) return;
      this.state = 'connected';
      this.connectedAt = new Date().toISOString();
      this.lastError = null;
      this.reconnectAttempts = 0;
      console.log(`[Xiaozhi MCP] Đã kết nối tới ${this.host} (token ****${this.tokenTail})`);

      this.pingTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.ping();
        }
      }, PING_INTERVAL_MS);
    });

    socket.on('message', (data) => {
      if (this.ws !== socket) return;
      void this.handleMessage(socket, data.toString('utf8'));
    });

    socket.on('error', (err) => {
      if (this.ws !== socket) return;
      this.lastError = err.message || 'Lỗi kết nối WebSocket tới Xiaozhi MCP.';
      console.warn('[Xiaozhi MCP] Lỗi kết nối:', this.lastError);
    });

    socket.on('close', (code) => {
      if (this.ws !== socket) return;
      this.clearTimers();
      this.ws = null;
      this.connectedAt = null;

      if (this.intentionallyClosed) {
        this.state = 'disconnected';
        return;
      }

      // Do not loop aggressively on policy/auth rejection
      if (code === 1008 || code === 4001 || code === 4003) {
        this.state = 'error';
        this.lastError = 'Token Xiaozhi MCP bị từ chối hoặc đã hết hạn. Vui lòng kiểm tra lại.';
        return;
      }

      this.state = 'connecting';
      this.reconnectAttempts += 1;
      const delay = Math.min(
        RECONNECT_MAX_MS,
        RECONNECT_BASE_MS * Math.pow(2, Math.min(4, this.reconnectAttempts - 1))
      );
      this.reconnectTimer = setTimeout(() => this.openSocket(), delay);
    });
  }

  private sendJson(socket: WebSocket, payload: Record<string, unknown>): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  }

  private async handleMessage(socket: WebSocket, raw: string): Promise<void> {
    let msg: JsonRpcRequest;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      msg = parsed as JsonRpcRequest;
    } catch {
      return;
    }

    const id = msg.id;
    const method = typeof msg.method === 'string' ? msg.method : '';
    const params = msg.params && typeof msg.params === 'object' ? msg.params : {};

    if (!method) return;
    if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
      return;
    }

    if (id === undefined || id === null) return;

    if (method === 'initialize') {
      this.sendJson(socket, {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: {
            name: 'may-tinh-mui-ne-smart-home',
            version: '1.0.0',
          },
        },
      });
      return;
    }

    if (method === 'ping') {
      this.sendJson(socket, { jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      this.sendJson(socket, {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      });
      return;
    }

    if (method === 'tools/call') {
      const toolName = typeof params.name === 'string' ? params.name : '';
      const args =
        params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
          ? (params.arguments as Record<string, unknown>)
          : {};
      try {
        const resultText = await this.executeTool(toolName, args);
        this.lastToolCall = {
          name: toolName,
          summary: resultText.slice(0, 140),
          at: new Date().toISOString(),
          ok: true,
        };
        this.sendJson(socket, {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: resultText }],
            isError: false,
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Lỗi thực thi lệnh từ Xiaozhi.';
        this.lastToolCall = {
          name: toolName,
          summary: message.slice(0, 140),
          at: new Date().toISOString(),
          ok: false,
        };
        this.sendJson(socket, {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: message }],
            isError: true,
          },
        });
      }
      return;
    }

    this.sendJson(socket, {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  }

  private async executeTool(name: string, args: Record<string, unknown>): Promise<string> {
    const hub = this.deps.getState();

    if (name === 'list_devices') {
      const roomFilter = typeof args.room === 'string' ? normalizeText(args.room) : '';
      const roomMap = new Map(hub.rooms.map((r) => [r.id, r.name]));
      const list = hub.devices
        .filter((d) => {
          if (!roomFilter) return true;
          const roomName = normalizeText(roomMap.get(d.roomId) ?? '');
          return roomName.includes(roomFilter);
        })
        .map((d) => ({
          id: d.id,
          name: d.name,
          room: roomMap.get(d.roomId) ?? d.roomId,
          category: d.category,
          online: d.online,
          isOn: d.isOn,
          source: d.source,
          channels:
            d.dps.some((dp) => dp.code === 'switch_1') && d.dps.some((dp) => dp.code === 'switch_2')
              ? {
                  switch_1: getChannelBool(d, 'switch_1'),
                  switch_2: getChannelBool(d, 'switch_2'),
                }
              : undefined,
        }));
      return JSON.stringify({ count: list.length, devices: list });
    }

    if (name === 'list_scenes') {
      return JSON.stringify({
        count: hub.scenes.length,
        scenes: hub.scenes.map((s) => ({
          id: s.id,
          name: s.name,
          description: s.description,
        })),
      });
    }

    if (name === 'control_switch') {
      const actionRaw = typeof args.action === 'string' ? args.action : '';
      if (actionRaw !== 'on' && actionRaw !== 'off' && actionRaw !== 'toggle') {
        throw new Error('Hành động không hợp lệ. Chỉ nhận: on, off, toggle.');
      }
      const chRaw = typeof args.channel === 'string' ? args.channel : 'all';
      const channel: '1' | '2' | 'all' = chRaw === '1' || chRaw === '2' ? chRaw : 'all';

      const deviceIdArg = typeof args.device_id === 'string' ? args.device_id.trim() : '';
      const deviceNameArg = typeof args.device_name === 'string' ? normalizeText(args.device_name) : '';
      const roomMap = new Map(hub.rooms.map((r) => [r.id, r.name]));

      let target = deviceIdArg ? hub.devices.find((d) => d.id === deviceIdArg) : undefined;
      if (!target && deviceNameArg) {
        target =
          hub.devices.find((d) => normalizeText(d.name) === deviceNameArg) ??
          hub.devices.find((d) => normalizeText(d.name).includes(deviceNameArg)) ??
          hub.devices.find((d) => normalizeText(roomMap.get(d.roomId) ?? '').includes(deviceNameArg));
      }
      if (!target && !deviceIdArg && !deviceNameArg) {
        target = hub.devices.find((d) => d.category === 'switch') ?? hub.devices[0];
      }
      if (!target) {
        throw new Error('Không tìm thấy thiết bị phù hợp. Hãy gọi list_devices trước.');
      }

      const commands = buildCommandsForDevice(target, channel, actionRaw);
      const result = await this.deps.executeDeviceCommands(target.id, commands);
      if (!result.ok) {
        throw new Error(result.message);
      }
      this.deps.onStateMutated?.();
      const chLabel = channel === 'all' ? 'tất cả kênh' : `kênh ${channel}`;
      const actionLabel = actionRaw === 'on' ? 'bật' : actionRaw === 'off' ? 'tắt' : 'đảo trạng thái';
      return `Đã ${actionLabel} "${target.name}" (${chLabel}) qua ${result.transport}.`;
    }

    if (name === 'run_scene') {
      const sceneIdArg = typeof args.scene_id === 'string' ? args.scene_id.trim() : '';
      const sceneNameArg = typeof args.scene_name === 'string' ? normalizeText(args.scene_name) : '';
      const target =
        (sceneIdArg ? hub.scenes.find((s) => s.id === sceneIdArg) : undefined) ??
        (sceneNameArg
          ? hub.scenes.find((s) => normalizeText(s.name).includes(sceneNameArg))
          : undefined);
      if (!target) {
        throw new Error('Không tìm thấy kịch bản phù hợp. Hãy gọi list_scenes trước.');
      }
      const result = await this.deps.executeScene(target.id);
      if (!result.ok) {
        throw new Error(result.message);
      }
      this.deps.onStateMutated?.();
      return `Đã chạy kịch bản "${target.name}".`;
    }

    throw new Error(`Công cụ không được hỗ trợ: ${name}`);
  }
}
