import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ESPLoader, Transport } from 'esptool-js';
import type { IEspLoaderTerminal } from 'esptool-js';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileCode2,
  KeyRound,
  Plug,
  PlugZap,
  RotateCcw,
  Send,
  ShieldAlert,
  Terminal,
  Trash2,
  Upload,
  Usb,
} from 'lucide-react';

interface Esp32WebFlasherProps {
  licenseUuid: string;
  licenseAuthKey: string;
  deviceName: string;
}

interface BinarySegment {
  id: string;
  name: string;
  size: number;
  addressHex: string;
  data: Uint8Array;
}

type FlasherMode = 'flash' | 'serial';

function guessOffsetHex(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.includes('qio') || lower.includes('merged') || lower.includes('factory')) {
    return '0x0';
  }
  if (lower.includes('bootloader')) {
    return '0x0';
  }
  if (lower.includes('partition')) {
    return '0x8000';
  }
  if (lower.includes('ota_data') || lower.includes('otadata')) {
    return '0xe000';
  }
  if (lower.includes('app') && !lower.includes('qio')) {
    return '0x10000';
  }
  return '0x0';
}

function parseHexAddress(value: string): number | null {
  const cleaned = value.trim().toLowerCase();
  if (!cleaned) return null;
  const parsed = cleaned.startsWith('0x')
    ? Number.parseInt(cleaned.slice(2), 16)
    : Number.parseInt(cleaned, 16);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUsbError(err: unknown): { message: string; isPolicyBlock: boolean } {
  const raw = err instanceof Error ? err.message : String(err ?? 'Lỗi không xác định');
  const lower = raw.toLowerCase();

  if (err instanceof DOMException && err.name === 'NotFoundError') {
    return { message: 'Bạn đã hủy hộp thoại chọn cổng USB.', isPolicyBlock: false };
  }
  if (
    lower.includes('permissions policy') ||
    lower.includes('disallowed') ||
    (err instanceof DOMException && err.name === 'SecurityError')
  ) {
    return {
      message:
        'Khung xem trước bị trình duyệt chặn quyền USB Web Serial. Hãy bấm "Mở tab mới" để cấp quyền nạp trực tiếp vào mạch.',
      isPolicyBlock: true,
    };
  }
  if (lower.includes('failed to open serial port') || lower.includes('networkerror')) {
    return {
      message:
        'Không mở được cổng USB Serial (cổng đang bị phần mềm khác mở, hoặc vừa rút/cắm lại mạch). Hãy đóng Arduino/Terminal khác rồi thử lại.',
      isPolicyBlock: false,
    };
  }
  if (
    lower.includes('no serial data received') ||
    lower.includes('failed to connect') ||
    lower.includes('timed out')
  ) {
    return {
      message:
        'ESP32-C3 chưa phản hồi chế độ nạp ROM Bootloader. Hãy giữ nút BOOT (GPIO9), bấm nhả RST (hoặc giữ BOOT lúc cắm USB), rồi bấm nạp lại.',
      isPolicyBlock: false,
    };
  }
  return { message: raw, isPolicyBlock: false };
}

export function Esp32WebFlasher({
  licenseUuid,
  licenseAuthKey,
  deviceName,
}: Esp32WebFlasherProps) {
  const [mode, setMode] = useState<FlasherMode>('flash');
  const [segments, setSegments] = useState<BinarySegment[]>([]);
  const [flashBaud, setFlashBaud] = useState<number>(460800);
  const [eraseAll, setEraseAll] = useState<boolean>(false);

  const [flashing, setFlashing] = useState<boolean>(false);
  const [erasing, setErasing] = useState<boolean>(false);
  const [progress, setProgress] = useState<{
    fileIndex: number;
    totalFiles: number;
    written: number;
    total: number;
    percent: number;
  } | null>(null);

  const [serialConnected, setSerialConnected] = useState<boolean>(false);
  const [serialInput, setSerialInput] = useState<string>('');
  const [detectedChip, setDetectedChip] = useState<string | null>(null);
  const [portLabel, setPortLabel] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    tone: 'info' | 'success' | 'error';
  } | null>(null);
  const [iframeBlocked, setIframeBlocked] = useState<boolean>(false);
  const [logs, setLogs] = useState<string[]>([
    '[Web Serial] Sẵn sàng nạp .bin hoặc ghi License trực tiếp vào ESP32-C3 qua cổng USB.',
  ]);

  const portRef = useRef<SerialPort | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const readingActiveRef = useRef<boolean>(false);
  const readLoopPromiseRef = useRef<Promise<void> | null>(null);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const webSerialSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serial' in navigator &&
    Boolean(navigator.serial);

  const inIframe = useMemo(() => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  }, []);

  const appendLog = useCallback((line: string) => {
    const clean = line.replace(/\r/g, '');
    if (!clean) return;
    setLogs((prev) => {
      const next = [...prev, clean];
      return next.length > 250 ? next.slice(-250) : next;
    });
  }, []);

  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs]);

  const describePort = (port: SerialPort): string => {
    try {
      const info = port.getInfo();
      if (info.usbVendorId !== undefined && info.usbProductId !== undefined) {
        const vid = info.usbVendorId.toString(16).padStart(4, '0').toUpperCase();
        const pid = info.usbProductId.toString(16).padStart(4, '0').toUpperCase();
        return `USB ${vid}:${pid}`;
      }
    } catch {
      // ignore
    }
    return 'Cổng USB Serial';
  };

  const stopSerialMonitor = useCallback(async () => {
    readingActiveRef.current = false;
    if (readerRef.current) {
      try {
        await readerRef.current.cancel();
      } catch {
        // ignore cancel error
      }
    }
    if (readLoopPromiseRef.current) {
      try {
        await readLoopPromiseRef.current;
      } catch {
        // ignore
      }
      readLoopPromiseRef.current = null;
    }
    readerRef.current = null;

    if (portRef.current) {
      try {
        if (portRef.current.readable || portRef.current.writable) {
          await portRef.current.close();
        }
      } catch {
        // ignore already closed port
      }
    }
    setSerialConnected(false);
  }, []);

  useEffect(() => {
    return () => {
      void stopSerialMonitor();
    };
  }, [stopSerialMonitor]);

  const acquirePort = useCallback(
    async (forceNewSelection = false): Promise<SerialPort> => {
      if (!navigator.serial) {
        throw new Error('Trình duyệt hiện tại chưa hỗ trợ Web Serial API.');
      }
      if (!forceNewSelection && portRef.current) {
        return portRef.current;
      }
      const port = await navigator.serial.requestPort();
      portRef.current = port;
      setPortLabel(describePort(port));
      return port;
    },
    []
  );

  const handleSelectFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    const loaded: BinarySegment[] = [];
    for (const file of files) {
      const buf = await file.arrayBuffer();
      loaded.push({
        id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        size: file.size,
        addressHex: guessOffsetHex(file.name),
        data: new Uint8Array(buf),
      });
    }

    setSegments((prev) => [...prev, ...loaded]);
    setStatusMessage({
      text: `Đã nạp ${loaded.length} file .bin vào hàng đợi (${loaded.map((f) => f.name).join(', ')}).`,
      tone: 'info',
    });
    e.target.value = '';
  };

  const makeTerminal = useCallback((): IEspLoaderTerminal => {
    let buffer = '';
    return {
      clean() {
        setLogs([]);
      },
      writeLine(data: string) {
        appendLog(data);
      },
      write(data: string) {
        buffer += data;
        const parts = buffer.split('\n');
        buffer = parts.pop() ?? '';
        for (const p of parts) {
          if (p.trim()) appendLog(p);
        }
      },
    };
  }, [appendLog]);

  const handleFlashFirmware = async () => {
    if (segments.length === 0) {
      setStatusMessage({
        text: 'Vui lòng chọn ít nhất 1 file firmware (.bin) trước khi nạp.',
        tone: 'error',
      });
      return;
    }

    const parsedFiles: { data: Uint8Array; address: number; name: string }[] = [];
    for (const seg of segments) {
      const addr = parseHexAddress(seg.addressHex);
      if (addr === null) {
        setStatusMessage({
          text: `Địa chỉ Flash không hợp lệ ở file "${seg.name}" (ví dụ đúng: 0x0 hoặc 0x10000).`,
          tone: 'error',
        });
        return;
      }
      parsedFiles.push({ data: seg.data, address: addr, name: seg.name });
    }

    setFlashing(true);
    setProgress(null);
    setStatusMessage({
      text: 'Đang kết nối ESP32-C3... (nếu chờ lâu hãy giữ nút BOOT GPIO9)',
      tone: 'info',
    });

    let transport: Transport | null = null;
    try {
      await stopSerialMonitor();
      const port = await acquirePort(false);
      // Ensure port is closed cleanly before ESPLoader opens it
      try {
        if (port.readable || port.writable) {
          await port.close();
        }
      } catch {
        // ignore if already closed
      }

      transport = new Transport(port, false);
      const terminal = makeTerminal();
      const esploader = new ESPLoader({
        transport,
        baudrate: flashBaud,
        romBaudrate: 115200,
        terminal,
      });

      appendLog(`[Flash] Đang đồng bộ Bootloader ở ${flashBaud} bps...`);
      const chip = await esploader.main();
      setDetectedChip(chip);
      appendLog(`[Flash] Đã nhận chip: ${chip}`);

      setStatusMessage({
        text: `Đã nhận ${chip}. Đang nạp ${parsedFiles.length} file firmware...`,
        tone: 'info',
      });

      await esploader.writeFlash({
        fileArray: parsedFiles.map((f) => ({ data: f.data, address: f.address })),
        flashSize: 'keep',
        flashMode: 'keep',
        flashFreq: 'keep',
        eraseAll,
        compress: true,
        reportProgress: (fileIndex, written, total) => {
          const percent = total > 0 ? Math.min(100, Math.round((written / total) * 100)) : 0;
          setProgress({
            fileIndex,
            totalFiles: parsedFiles.length,
            written,
            total,
            percent,
          });
        },
      });

      appendLog('[Flash] Nạp hoàn tất! Đang khởi động lại ESP32-C3...');
      await esploader.after('hard_reset');
      appendLog(`[Flash] Xong! ${deviceName} đang chạy firmware mới.`);
      setStatusMessage({
        text: 'Nạp firmware thành công! Bạn có thể chuyển sang tab "Ghi License & Serial" để nạp UUID/AuthKey.',
        tone: 'success',
      });
    } catch (err) {
      const formatted = formatUsbError(err);
      if (formatted.isPolicyBlock) setIframeBlocked(true);
      appendLog(`[Lỗi nạp] ${formatted.message}`);
      setStatusMessage({ text: formatted.message, tone: 'error' });
    } finally {
      if (transport) {
        try {
          await transport.disconnect();
        } catch {
          // ignore disconnect cleanup error
        }
      }
      setFlashing(false);
    }
  };

  const handleEraseFlash = async () => {
    setErasing(true);
    setStatusMessage({
      text: 'Đang kết nối ESP32-C3 để xóa toàn bộ bộ nhớ Flash...',
      tone: 'info',
    });

    let transport: Transport | null = null;
    try {
      await stopSerialMonitor();
      const port = await acquirePort(false);
      try {
        if (port.readable || port.writable) {
          await port.close();
        }
      } catch {
        // ignore
      }

      transport = new Transport(port, false);
      const esploader = new ESPLoader({
        transport,
        baudrate: 115200,
        romBaudrate: 115200,
        terminal: makeTerminal(),
      });

      const chip = await esploader.main();
      setDetectedChip(chip);
      appendLog(`[Erase] Đang xóa toàn bộ Flash trên ${chip}...`);
      await esploader.eraseFlash();
      await esploader.after('hard_reset');
      appendLog('[Erase] Đã xóa sạch Flash thành công.');
      setStatusMessage({
        text: `Đã xóa sạch Flash trên ${chip}.`,
        tone: 'success',
      });
    } catch (err) {
      const formatted = formatUsbError(err);
      if (formatted.isPolicyBlock) setIframeBlocked(true);
      appendLog(`[Lỗi xóa Flash] ${formatted.message}`);
      setStatusMessage({ text: formatted.message, tone: 'error' });
    } finally {
      if (transport) {
        try {
          await transport.disconnect();
        } catch {
          // ignore
        }
      }
      setErasing(false);
    }
  };

  const startSerialMonitor = async (forcePickPort = false) => {
    if (serialConnected) return;
    try {
      const port = await acquirePort(forcePickPort);
      if (!port.readable || !port.writable) {
        await port.open({ baudRate: 115200, bufferSize: 65536 });
      }
      setSerialConnected(true);
      setStatusMessage({
        text: 'Đã mở Serial Monitor 115200 bps. Có thể bấm "Ghi License" hoặc gửi lệnh Tuya CLI.',
        tone: 'success',
      });
      appendLog('[Serial] Đã kết nối 115200 bps.');

      readingActiveRef.current = true;
      const decoder = new TextDecoder();
      let pendingLine = '';

      readLoopPromiseRef.current = (async () => {
        while (readingActiveRef.current && port.readable) {
          const reader = port.readable.getReader();
          readerRef.current = reader;
          try {
            while (readingActiveRef.current) {
              const { value, done } = await reader.read();
              if (done) break;
              if (value) {
                pendingLine += decoder.decode(value, { stream: true });
                const lines = pendingLine.split('\n');
                pendingLine = lines.pop() ?? '';
                for (const line of lines) {
                  appendLog(line);
                }
              }
            }
          } catch (readErr) {
            if (readingActiveRef.current) {
              appendLog(
                `[Serial ngắt] ${readErr instanceof Error ? readErr.message : String(readErr)}`
              );
            }
            break;
          } finally {
            try {
              reader.releaseLock();
            } catch {
              // ignore
            }
            readerRef.current = null;
          }
        }
      })();
    } catch (err) {
      const formatted = formatUsbError(err);
      if (formatted.isPolicyBlock) setIframeBlocked(true);
      appendLog(`[Serial lỗi] ${formatted.message}`);
      setStatusMessage({ text: formatted.message, tone: 'error' });
      setSerialConnected(false);
    }
  };

  const writeSerialLine = useCallback(
    async (command: string) => {
      const port = portRef.current;
      if (!port || !port.writable) {
        setStatusMessage({
          text: 'Chưa kết nối Serial Monitor. Hãy bấm "Kết nối Serial (115200)" trước.',
          tone: 'error',
        });
        return false;
      }
      const writer = port.writable.getWriter();
      try {
        const bytes = new TextEncoder().encode(`${command}\r\n`);
        await writer.write(bytes);
        appendLog(`> ${command}`);
        return true;
      } finally {
        writer.releaseLock();
      }
    },
    [appendLog]
  );

  const handleWriteLicenseToBoard = async () => {
    const uuid = licenseUuid.trim();
    const authKey = licenseAuthKey.trim();
    if (!uuid || !authKey) {
      setStatusMessage({
        text: 'Hãy nhập đủ TuyaOpen UUID và AuthKey ở mục "1. Cấu hình thiết bị & nạp" bên trái trước khi ghi vào mạch.',
        tone: 'error',
      });
      return;
    }
    if (!serialConnected) {
      await startSerialMonitor(false);
    }
    const ok = await writeSerialLine(`auth ${uuid} ${authKey}`);
    if (ok) {
      window.setTimeout(() => {
        void writeSerialLine('auth-read');
      }, 450);
      setStatusMessage({
        text: 'Đã gửi lệnh ghi License vào ESP32-C3. Kiểm tra phản hồi bên dưới terminal.',
        tone: 'success',
      });
    }
  };

  const handleResetBoard = async () => {
    const port = portRef.current;
    if (!port || !serialConnected) {
      setStatusMessage({
        text: 'Hãy kết nối Serial Monitor trước khi Reset mạch.',
        tone: 'error',
      });
      return;
    }
    try {
      await port.setSignals({ dataTerminalReady: false, requestToSend: true });
      await new Promise((r) => setTimeout(r, 120));
      await port.setSignals({ dataTerminalReady: false, requestToSend: false });
      appendLog('[Serial] Đã gửi tín hiệu Reset (RTS).');
    } catch (err) {
      appendLog(`[Reset lỗi] ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSwitchPort = async () => {
    await stopSerialMonitor();
    portRef.current = null;
    setPortLabel(null);
    setDetectedChip(null);
    try {
      await acquirePort(true);
      setStatusMessage({ text: 'Đã chọn cổng USB mới.', tone: 'info' });
    } catch (err) {
      const formatted = formatUsbError(err);
      if (formatted.isPolicyBlock) setIframeBlocked(true);
      setStatusMessage({ text: formatted.message, tone: 'error' });
    }
  };

  const openStandaloneUrl = typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <div className="rounded-xl border border-[#DCE8E8] bg-white p-6 dark:border-[#243238] dark:bg-[#181B20]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E6F3F3] text-[#0E6B6E] dark:bg-[#173135] dark:text-[#38B2AC]">
            <Usb className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
              Nạp trực tiếp vào bo ESP32-C3 qua USB (Web Serial)
            </h3>
            <p className="mt-0.5 text-xs text-[#646E78] dark:text-[#8E98A4]">
              Nạp file <code className="font-mono">.bin</code> hoặc gửi trực tiếp khóa{' '}
              <code className="font-mono">UUID + AuthKey</code> xuống mạch ngay trên Chrome / Edge.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-[#F1F3F2] p-1 dark:bg-[#1C2026] self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setMode('flash')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              mode === 'flash'
                ? 'bg-white text-[#0E6B6E] shadow-sm dark:bg-[#2A313B] dark:text-[#38B2AC]'
                : 'text-[#646E78] hover:text-[#171A1D] dark:text-[#8E98A4] dark:hover:text-[#EEF0F2]'
            }`}
          >
            Nạp file .bin
          </button>
          <button
            type="button"
            onClick={() => setMode('serial')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              mode === 'serial'
                ? 'bg-white text-[#0E6B6E] shadow-sm dark:bg-[#2A313B] dark:text-[#38B2AC]'
                : 'text-[#646E78] hover:text-[#171A1D] dark:text-[#8E98A4] dark:hover:text-[#EEF0F2]'
            }`}
          >
            Ghi License &amp; Serial
          </button>
        </div>
      </div>

      {/* 220V Safety Reminder */}
      <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#F5D0A9] bg-[#FFF8EB] px-3.5 py-2.5 text-xs text-[#9A4B00] dark:border-[#4A3219] dark:bg-[#2B2012] dark:text-[#FDBA74]">
        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong>An toàn điện:</strong> Luôn rút module <strong>ESP32-C3 SuperMini</strong> ra khỏi bo nguồn LNK306DG (220V AC không cách ly) trước khi cắm cáp USB vào máy tính để nạp.
        </p>
      </div>

      {/* Browser support / Iframe permissions banner */}
      {!webSerialSupported ? (
        <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <p>
            Trình duyệt hiện tại chưa bật <strong>Web Serial API</strong>. Vui lòng mở bằng Google Chrome hoặc Microsoft Edge trên máy tính (Windows/macOS/Linux).
          </p>
        </div>
      ) : (inIframe || iframeBlocked) && (
        <div className="mt-3 flex flex-col gap-2.5 rounded-lg border border-[#DCE8E8] bg-[#F4F9F9] px-3.5 py-2.5 text-xs text-[#174A4D] dark:border-[#244045] dark:bg-[#132225] dark:text-[#A5E0E0] sm:flex-row sm:items-center sm:justify-between">
          <p className="leading-relaxed">
            {iframeBlocked
              ? 'Cửa sổ nhúng hiện tại không cho phép truy cập cổng USB. Hãy mở trang trong tab riêng để nạp thẳng vào mạch.'
              : 'Nếu trình duyệt chặn chọn cổng USB bên trong khung xem trước, hãy mở app ở tab riêng để dùng Web Serial.'}
          </p>
          <a
            href={openStandaloneUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0E6B6E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0A5558] dark:bg-[#2CA5A8] dark:text-[#0E1315]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Mở tab mới
          </a>
        </div>
      )}

      {/* Selected USB port pill / switcher */}
      {(portLabel || detectedChip) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6E8E7] bg-[#F9FAFA] px-3 py-2 text-xs dark:border-[#262B33] dark:bg-[#14171C]">
          <div className="flex flex-wrap items-center gap-2 text-[#171A1D] dark:text-[#EEF0F2]">
            <PlugZap className="h-3.5 w-3.5 text-[#0E6B6E] dark:text-[#38B2AC]" />
            <span>{portLabel ?? 'Cổng USB'}</span>
            {detectedChip && (
              <span className="font-mono text-[11px] text-[#0E6B6E] dark:text-[#38B2AC]">
                · Chip: {detectedChip}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={flashing || erasing}
            onClick={() => void handleSwitchPort()}
            className="text-[11px] font-medium text-[#0E6B6E] hover:underline disabled:opacity-50 dark:text-[#38B2AC]"
          >
            Đổi cổng USB
          </button>
        </div>
      )}

      {mode === 'flash' ? (
        <div className="mt-4 space-y-4">
          <div className="flex flex-col gap-3 rounded-lg border border-dashed border-[#CBD4D2] bg-[#F9FAFA] p-4 dark:border-[#2E3640] dark:bg-[#14171C] sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold text-[#171A1D] dark:text-[#EEF0F2]">
                Chọn file firmware (.bin) cho ESP32-C3
              </p>
              <p className="mt-0.5 text-[11px] text-[#646E78] dark:text-[#8E98A4]">
                Dùng file <code className="font-mono">*_QIO_*.bin</code> từ GitHub Actions hoặc <code className="font-mono">tos.py build</code> (mặc định địa chỉ <code className="font-mono">0x0</code>).
              </p>
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".bin"
                multiple
                onChange={(e) => void handleSelectFiles(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={flashing || erasing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE1DF] bg-white px-3.5 py-2 text-xs font-medium text-[#171A1D] hover:bg-[#F1F3F2] disabled:opacity-50 dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2] dark:hover:bg-[#252B33]"
              >
                <Upload className="h-3.5 w-3.5" />
                Chọn file .bin
              </button>
            </div>
          </div>

          {segments.length > 0 && (
            <div className="divide-y divide-[#F0F2F1] rounded-lg border border-[#E6E8E7] bg-white dark:divide-[#232830] dark:border-[#262B33] dark:bg-[#14171C]">
              {segments.map((seg) => (
                <div
                  key={seg.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FileCode2 className="h-4 w-4 shrink-0 text-[#0E6B6E] dark:text-[#38B2AC]" />
                    <span className="truncate font-mono font-medium text-[#171A1D] dark:text-[#EEF0F2]">
                      {seg.name}
                    </span>
                    <span className="shrink-0 text-[11px] text-[#646E78] dark:text-[#8E98A4] tabular-nums">
                      ({formatBytes(seg.size)})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] text-[#646E78] dark:text-[#8E98A4]">
                      Địa chỉ:
                    </label>
                    <input
                      type="text"
                      value={seg.addressHex}
                      disabled={flashing || erasing}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setSegments((prev) =>
                          prev.map((item) =>
                            item.id === seg.id ? { ...item, addressHex: nextVal } : item
                          )
                        );
                      }}
                      className="w-24 rounded-md border border-[#DCE1DF] bg-white px-2 py-1 font-mono text-xs text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                    />
                    <button
                      type="button"
                      disabled={flashing || erasing}
                      onClick={() =>
                        setSegments((prev) => prev.filter((item) => item.id !== seg.id))
                      }
                      aria-label={`Xóa ${seg.name}`}
                      className="rounded p-1 text-[#646E78] hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:text-[#8E98A4] dark:hover:bg-red-950/30 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <label className="text-xs text-[#646E78] dark:text-[#8E98A4]">
                  Tốc độ nạp:
                </label>
                <select
                  value={flashBaud}
                  disabled={flashing || erasing}
                  onChange={(e) => setFlashBaud(Number(e.target.value))}
                  className="rounded-lg border border-[#DCE1DF] bg-white px-2.5 py-1.5 font-mono text-xs text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
                >
                  <option value={115200}>115200 bps</option>
                  <option value={460800}>460800 bps</option>
                  <option value={921600}>921600 bps</option>
                </select>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#171A1D] dark:text-[#EEF0F2]">
                <input
                  type="checkbox"
                  checked={eraseAll}
                  disabled={flashing || erasing}
                  onChange={(e) => setEraseAll(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#0E6B6E]"
                />
                Xóa sạch Flash trước khi nạp
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!webSerialSupported || flashing || erasing}
                onClick={() => void handleEraseFlash()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE1DF] px-3 py-2 text-xs font-medium text-[#171A1D] hover:bg-[#F4F6F5] disabled:opacity-50 dark:border-[#2C333C] dark:text-[#EEF0F2] dark:hover:bg-[#22272F]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {erasing ? 'Đang xóa...' : 'Xóa Flash'}
              </button>
              <button
                type="button"
                disabled={!webSerialSupported || segments.length === 0 || flashing || erasing}
                onClick={() => void handleFlashFirmware()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6B6E] px-4 py-2 text-xs font-medium text-white hover:bg-[#0A5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315]"
              >
                <PlugZap className="h-3.5 w-3.5" />
                {flashing
                  ? `Đang nạp ${progress ? `${progress.percent}%` : '...'}`
                  : 'Kết nối USB & Nạp Firmware'}
              </button>
            </div>
          </div>

          {progress && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-[#646E78] dark:text-[#8E98A4] tabular-nums">
                <span>
                  File {progress.fileIndex + 1}/{progress.totalFiles} ·{' '}
                  {formatBytes(progress.written)} / {formatBytes(progress.total)}
                </span>
                <span>{progress.percent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#EAEEED] dark:bg-[#232830]">
                <div
                  className="h-full bg-[#0E6B6E] transition-all duration-150 dark:bg-[#38B2AC]"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6E8E7] bg-[#F9FAFA] p-3 dark:border-[#262B33] dark:bg-[#14171C]">
            <div className="flex flex-wrap items-center gap-2">
              {!serialConnected ? (
                <button
                  type="button"
                  disabled={!webSerialSupported || flashing || erasing}
                  onClick={() => void startSerialMonitor(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6B6E] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0A5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315]"
                >
                  <Plug className="h-3.5 w-3.5" />
                  Kết nối Serial (115200)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void stopSerialMonitor()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
                >
                  Ngắt kết nối
                </button>
              )}

              <button
                type="button"
                disabled={!serialConnected}
                onClick={() => void handleResetBoard()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-xs font-medium text-[#171A1D] hover:bg-[#F1F3F2] disabled:opacity-50 dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset mạch
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!webSerialSupported || flashing || erasing}
                onClick={() => void handleWriteLicenseToBoard()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#171A1D] px-3.5 py-2 text-xs font-medium text-white hover:bg-black disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315]"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Ghi UUID &amp; AuthKey vào board
              </button>
              <button
                type="button"
                disabled={!serialConnected}
                onClick={() => void writeSerialLine('auth-read')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 text-xs font-medium text-[#171A1D] hover:bg-[#F1F3F2] disabled:opacity-50 dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
              >
                Kiểm tra (auth-read)
              </button>
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={serialInput}
              disabled={!serialConnected}
              onChange={(e) => setSerialInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && serialInput.trim()) {
                  const cmd = serialInput.trim();
                  setSerialInput('');
                  void writeSerialLine(cmd);
                }
              }}
              placeholder="Gửi lệnh tới dấu nhắc tuya> (vd: help, auth-read, reset)..."
              className="flex-1 rounded-lg border border-[#DCE1DF] bg-white px-3 py-2 font-mono text-xs text-[#171A1D] focus:border-[#0E6B6E] focus:outline-none disabled:opacity-60 dark:border-[#2C333C] dark:bg-[#1C2026] dark:text-[#EEF0F2]"
            />
            <button
              type="button"
              disabled={!serialConnected || !serialInput.trim()}
              onClick={() => {
                const cmd = serialInput.trim();
                if (!cmd) return;
                setSerialInput('');
                void writeSerialLine(cmd);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6B6E] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0A5558] disabled:opacity-50 dark:bg-[#2CA5A8] dark:text-[#0E1315]"
            >
              <Send className="h-3.5 w-3.5" />
              Gửi
            </button>
          </div>
        </div>
      )}

      {statusMessage && (
        <div
          className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${
            statusMessage.tone === 'success'
              ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
              : statusMessage.tone === 'error'
                ? 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300'
                : 'bg-[#F1F5F5] text-[#174A4D] dark:bg-[#1C2428] dark:text-[#B8D8D8]'
          }`}
        >
          {statusMessage.tone === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          ) : statusMessage.tone === 'error' ? (
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <Terminal className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Console Log Output */}
      <div className="mt-4 overflow-hidden rounded-xl border border-[#232830] bg-[#14171C]">
        <div className="flex items-center justify-between border-b border-[#252B34] px-3.5 py-2 text-[11px] font-mono text-[#9AA4B0]">
          <span className="inline-flex items-center gap-1.5">
            <Terminal className="h-3.5 w-3.5" />
            USB Serial Log ({serialConnected ? 'Đang nghe 115200' : 'ESP32-C3'})
          </span>
          <button
            type="button"
            onClick={() => setLogs([])}
            className="text-[#9AA4B0] hover:text-white"
          >
            Xóa log
          </button>
        </div>
        <div
          ref={logContainerRef}
          className="max-h-48 min-h-28 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed text-[#D8E1E8] whitespace-pre-wrap break-all"
        >
          {logs.length === 0 ? (
            <span className="text-[#646E78]">Chưa có dữ liệu log...</span>
          ) : (
            logs.map((line, i) => <div key={`${i}-${line.slice(0, 12)}`}>{line}</div>)
          )}
        </div>
      </div>
    </div>
  );
}
