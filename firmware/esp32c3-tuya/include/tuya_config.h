/**
 * Cấu hình phần cứng & TuyaOpen cho bo:
 *   "Máy Tính Mũi Né 2CH" — Công tắc cảm ứng 2 kênh ESP32-C3 SuperMini
 *   (58 x 58 mm, nguồn LNK306DG 220V -> 5V ~360mA)
 *
 * Lưu ý an toàn:
 * - Mạch KHÔNG CÁCH LY: luôn rút module ESP32-C3 SuperMini khỏi bo trước khi cắm USB nạp code.
 * - KHÔNG điền UUID / AuthKey thật vào mã nguồn công khai; hãy dùng GitHub Secrets.
 */
#ifndef _TUYA_CONFIG_H_
#define _TUYA_CONFIG_H_

/* =========================================================================
 * 1. THÔNG TIN SẢN PHẨM & LICENSE TUYAOPEN
 * =========================================================================
 * Để giữ an toàn cho AuthKey khi đẩy code lên GitHub:
 * - Khi build trên GitHub Actions: tự động nạp từ GitHub Secrets (1..4).
 * - Khi build tại máy cá nhân: chép tuya_secrets.local.example.h thành
 *   tuya_secrets.local.h (đã đưa vào .gitignore) rồi điền 4 cặp UUID/AuthKey.
 */
#if defined(__has_include)
#  if __has_include("tuya_secrets.local.h")
#    include "tuya_secrets.local.h"
#  endif
#endif

#ifndef TUYA_PRODUCT_ID
#define TUYA_PRODUCT_ID             "42durix2zcw9dtu7"
#endif
#ifndef TUYA_OPENSDK_UUID
#define TUYA_OPENSDK_UUID           "uuidxxxxxxxxxxxxxxxx"
#endif
#ifndef TUYA_OPENSDK_AUTHKEY
#define TUYA_OPENSDK_AUTHKEY        "keyxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
#endif

/* =========================================================================
 * 2. GÁN CHÂN ĐÚNG THEO BO MẠCH ESP32-C3 SUPERMINI 2 KÊNH
 * ========================================================================= */

/* 2 Relay SRD-05VDC-SL-C qua transistor NPN MMBT2222A -> Active HIGH (1) */
#define PIN_RELAY_1                 0
#define PIN_RELAY_2                 1
#define RELAY_ACTIVE_LEVEL          1

/* Bật kênh 2 */
#define ENABLE_RELAY_2              1

/* 2 cảm ứng TTP223 (cấp 3V3) -> mặc định Active HIGH (1) khi chạm */
#define PIN_TOUCH_1                 3
#define PIN_TOUCH_2                 4
#define TOUCH_ACTIVE_LEVEL          1

/* 2 LED trạng thái mặt kính (cấp 3V3) -> mặc định Active HIGH (1) */
#define PIN_LED_1                   5
#define PIN_LED_2                   6
#define LED_ACTIVE_LEVEL            1

/* LED onboard ESP32-C3 SuperMini (thường GPIO8, Active LOW) — hỗ trợ quan sát lúc nạp/test bàn */
#define PIN_LED_ONBOARD             8
#define ONBOARD_LED_ACTIVE_LEVEL    0

/* Nút BOOT onboard trên SuperMini (GPIO9, Active LOW kéo lên nội) — dùng làm nút reset dự phòng */
#define PIN_BTN_BOOT                9
#define BTN_BOOT_ACTIVE_LEVEL       0

/* Nhấn giữ Touch 1 (GPIO3) hoặc BOOT (GPIO9) 5 giây để vào lại chế độ ghép nối */
#define TOUCH_LONG_PRESS_RESET_MS   5000
#define TOUCH_SHORT_PRESS_MAX_MS    1500
/* Chống dội 80 ms + khóa đọc cảm ứng 260 ms sau khi LED/relay đổi trạng thái (tránh nhiễu chéo & sụt áp cuộn relay) */
#define TOUCH_DEBOUNCE_MS           80
#define TOUCH_LED_BLANK_MS          260

/* =========================================================================
 * 3. BẢO VỆ NGUỒN BUCK LNK306DG (~360 mA)
 * ========================================================================= */
/* Giới hạn công suất phát Wi-Fi 15 dBm (đơn vị ESP-IDF là 0.25 dBm => 15 * 4 = 60) */
#define WIFI_MAX_TX_POWER_DBM       15
#define WIFI_MAX_TX_POWER_QDBM      60

/* Không đóng 2 relay cùng lúc; trễ tối thiểu 80 ms giữa hai lần kích cuộn dây SRD-05VDC */
#define RELAY_STAGGER_MS            80

/* =========================================================================
 * 4. ÁNH XẠ TUYA DATA POINT (DP ID)
 * ========================================================================= */
#define DPID_SWITCH_1               1   /* Boolean: switch_1 (Kênh 1) */
#define DPID_SWITCH_2               2   /* Boolean: switch_2 (Kênh 2) */

#endif /* _TUYA_CONFIG_H_ */
