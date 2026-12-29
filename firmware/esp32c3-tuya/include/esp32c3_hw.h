#ifndef _ESP32C3_HW_H_
#define _ESP32C3_HW_H_

#include <stdbool.h>
#include <stdint.h>

typedef enum {
    HW_NET_OFFLINE = 0,
    HW_NET_PAIRING = 1,
    HW_NET_CONNECTED = 2,
} esp32c3_net_state_t;

typedef void (*esp32c3_channel_toggle_cb_t)(uint8_t channel, bool new_state);
typedef void (*esp32c3_reset_cb_t)(void);

/**
 * Khởi tạo toàn bộ chân bo công tắc cảm ứng 2 kênh ESP32-C3 SuperMini:
 * - Relay 1 (GPIO0), Relay 2 (GPIO1) — khởi động ở trạng thái TẮT, chuyển trạng thái lệch 80 ms
 * - Touch 1 (GPIO3), Touch 2 (GPIO4) — TTP223 chống dội, giữ Touch 1 5s để reset ghép nối
 * - LED 1 (GPIO5), LED 2 (GPIO6) + LED onboard (GPIO8)
 * - Nút BOOT (GPIO9) dự phòng reset khi test ngoài bo
 */
void esp32c3_hw_init(esp32c3_channel_toggle_cb_t on_toggle, esp32c3_reset_cb_t on_reset);

/** Đặt trạng thái mong muốn cho relay (channel: 1 hoặc 2). Tự động lệch nhau >= RELAY_STAGGER_MS. */
void esp32c3_hw_set_relay(uint8_t channel, bool on);

/** Đọc trạng thái logic mong muốn của relay (channel: 1 hoặc 2). */
bool esp32c3_hw_get_relay(uint8_t channel);

/** Cập nhật trạng thái mạng/Cloud để điều khiển hiệu ứng LED ghép nối. */
void esp32c3_hw_set_net_state(esp32c3_net_state_t state);

/** Áp giới hạn công suất phát Wi-Fi 15 dBm (esp_wifi_set_max_tx_power(60)) để bảo vệ nguồn LNK306DG. */
void esp32c3_hw_apply_wifi_tx_power_limit(void);

#endif /* _ESP32C3_HW_H_ */
