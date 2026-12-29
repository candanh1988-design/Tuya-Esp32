# Firmware TuyaOpen — Máy Tính Mũi Né 2CH (ESP32-C3 SuperMini)

Firmware được cấu hình khớp trực tiếp với bo mạch **Máy Tính Mũi Né 2CH** (58 × 58 mm, nguồn buck không cách ly **LNK306DG** 220 V AC → 5 V ~360 mA, 2× relay **SRD-05VDC-SL-C** kéo bằng **MMBT2222A**, 2× cảm ứng **TTP223**, 2× LED đặt tâm vòng cảm ứng).

## Gán chân mặc định trong firmware

| Chức năng | Kênh 1 | Kênh 2 | Ghi chú |
| :--- | :--- | :--- | :--- |
| Relay (`switch_1` / `switch_2`) | `GPIO0` | `GPIO1` | Active HIGH qua MMBT2222A |
| Cảm ứng TTP223 | `GPIO3` | `GPIO4` | Active HIGH; giữ `GPIO3` 5 giây để reset ghép nối |
| LED trạng thái mặt kính | `GPIO5` | `GPIO6` | Đặt tâm vòng cảm ứng; nháy luân phiên khi chờ ghép nối |
| LED onboard SuperMini | `GPIO8` | — | Active LOW, báo trạng thái mạng lúc test bàn |
| Nút BOOT dự phòng | `GPIO9` | — | Active LOW (Pull-Up), giữ 5 giây reset ghép nối |

## Bảo vệ nguồn LNK306DG & chống nhiễu cảm ứng
1. **Giới hạn công suất phát Wi-Fi `15 dBm`**: đặt cả ở mức PHY (`CONFIG_ESP_PHY_MAX_WIFI_TX_POWER=15`) và runtime (`esp_wifi_set_max_tx_power(60)`).
2. **Đóng 2 relay lệch pha `80 ms`**: khởi động ở trạng thái TẮT và dùng bộ điều phối trong `esp32c3_hw_task` để hai cuộn dây SRD-05VDC không bao giờ đóng đồng thời.
3. **Chống nhiễu chéo LED → TTP223**: debounce **`80 ms`**, chỉ đảo kênh sau khi nhả tay, và **khóa đọc cảm ứng mới trong `120 ms`** mỗi khi LED tâm vòng hoặc relay vừa chuyển trạng thái.

## Cách build file `.bin` bằng GitHub Actions
1. Nhấn nút **GitHub** trong AI Studio để đồng bộ repo.
2. Trong GitHub Repo → **Settings → Secrets and variables → Actions**, thêm (khuyên dùng để không lộ khóa):
   - `TUYA_PRODUCT_ID` (tùy chọn — đã điền sẵn `42durix2zcw9dtu7` trong `tuya_config.h`)
   - Build 1 bo: `TUYA_OPENSDK_UUID`, `TUYA_OPENSDK_AUTHKEY`
   - Build 4 bo song song (một lần bấm ra 4 gói `.bin` riêng biệt):
     - `TUYA_OPENSDK_UUID_1`, `TUYA_OPENSDK_AUTHKEY_1`
     - `TUYA_OPENSDK_UUID_2`, `TUYA_OPENSDK_AUTHKEY_2`
     - `TUYA_OPENSDK_UUID_3`, `TUYA_OPENSDK_AUTHKEY_3`
     - `TUYA_OPENSDK_UUID_4`, `TUYA_OPENSDK_AUTHKEY_4`
3. Mở **Actions → Build Máy Tính Mũi Né 2CH (ESP32-C3 TuyaOpen .bin) → Run workflow** (chọn `board_slot = all` để build cả 4 bo, hoặc chọn riêng `1`–`4`).
4. Tải 4 gói riêng biệt **`esp32c3-supermini-2ch-bo-1-bin`** … **`esp32c3-supermini-2ch-bo-4-bin`** (bên trong có file `BUILD_INFO.txt` ghi 4 ký tự cuối UUID để không nạp nhầm bo).

> **Nếu build tại máy cá nhân:** chép `include/tuya_secrets.local.example.h` thành `include/tuya_secrets.local.h` (đã nằm trong `.gitignore`), điền 4 cặp UUID/AuthKey vào đó và đổi `BOARD_SLOT` từ `1` đến `4` trước mỗi lần chạy `tos.py build`.

## ⚠️ An toàn khi nạp code
- Mạch dùng nguồn **không cách ly** (GND ở điện thế lưới 220 V).
- **Luôn rút module ESP32-C3 SuperMini ra khỏi bo** trước khi cắm cáp USB để nạp file `.bin` và cấp license (`tyutool authorize`).
