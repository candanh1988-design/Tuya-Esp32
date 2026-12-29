#!/usr/bin/env bash
set -euo pipefail

# Hướng dẫn nạp file .bin đã tải từ GitHub Actions vào ESP32-C3
PORT="${1:-/dev/ttyUSB0}"
BIN_FILE="${2:-}"

if [ -z "$BIN_FILE" ]; then
  BIN_FILE="$(ls -1 *.bin 2>/dev/null | head -n 1 || true)"
fi

if [ -z "$BIN_FILE" ] || [ ! -f "$BIN_FILE" ]; then
  echo "Cách dùng: ./flash_esp32c3.sh <CỔNG_SERIAL> <FILE_BIN>"
  echo "Ví dụ:     ./flash_esp32c3.sh /dev/ttyUSB0 switch_demo_QIO_1.0.0.bin"
  exit 1
fi

echo "Đang nạp $BIN_FILE vào ESP32-C3 qua cổng $PORT..."

if command -v tyutool >/dev/null 2>&1; then
  tyutool write -d esp32c3 -p "$PORT" -b 460800 -f "$BIN_FILE"
elif command -v esptool.py >/dev/null 2>&1; then
  esptool.py --chip esp32c3 --port "$PORT" --baud 460800 write_flash 0x0 "$BIN_FILE"
else
  echo "Cần cài đặt tyutool hoặc esptool.py (pip install esptool)."
  exit 1
fi

echo ""
echo "Nạp hoàn tất! Nếu chưa nhúng UUID/AuthKey khi build, hãy cấp quyền bằng lệnh:"
echo "  tyutool authorize -p $PORT --uuid <TUYA_OPEN_UUID> --authkey <TUYA_OPEN_AUTHKEY>"
