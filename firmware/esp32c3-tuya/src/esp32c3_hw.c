/**
 * Driver phần cứng cho bo "Máy Tính Mũi Né 2CH" (ESP32-C3 SuperMini)
 *
 * Gán chân:
 *   - Relay 1 (SRD-05VDC qua MMBT2222A): GPIO0 (Active HIGH)
 *   - Relay 2 (SRD-05VDC qua MMBT2222A): GPIO1 (Active HIGH)
 *   - Cảm ứng TTP223 kênh 1:             GPIO3
 *   - Cảm ứng TTP223 kênh 2:             GPIO4
 *   - LED trạng thái kênh 1:             GPIO5
 *   - LED trạng thái kênh 2:             GPIO6
 *   - LED onboard SuperMini:             GPIO8 (Active LOW)
 *   - Nút BOOT dự phòng reset:           GPIO9 (Active LOW, Pull-Up)
 *
 * Bảo vệ nguồn LNK306DG (220V -> 5V ~360mA):
 *   1. Giới hạn Wi-Fi TX power tối đa 15 dBm (esp_wifi_set_max_tx_power(60)).
 *   2. Không đóng 2 relay cùng lúc — chênh lệch tối thiểu RELAY_STAGGER_MS (80 ms).
 */
#include "esp32c3_hw.h"
#include "tuya_config.h"

#include "tkl_gpio.h"
#include "tal_log.h"
#include "tal_system.h"
#include "tal_thread.h"
#include "tuya_error_code.h"

#if defined(__has_include) && __has_include("esp_wifi.h")
#include "esp_wifi.h"
#define HAVE_ESP_WIFI_TX_CTRL 1
#else
#define HAVE_ESP_WIFI_TX_CTRL 0
#endif

static bool s_target_state[2] = {false, false};
static bool s_actual_state[2] = {false, false};
static uint32_t s_last_relay_switch_ms = 0;
static uint32_t s_task_now_ms = 0;
static uint32_t s_touch_blank_until_ms = 0;

static esp32c3_net_state_t s_net_state = HW_NET_OFFLINE;
static esp32c3_channel_toggle_cb_t s_toggle_cb = NULL;
static esp32c3_reset_cb_t s_reset_cb = NULL;
static THREAD_HANDLE s_hw_thread = NULL;

static inline void trigger_touch_blank(void)
{
    s_touch_blank_until_ms = s_task_now_ms + (uint32_t)TOUCH_LED_BLANK_MS;
}

static inline TUYA_GPIO_LEVEL_E level_from_bool(bool active, int active_level)
{
    if (active_level) {
        return active ? TUYA_GPIO_LEVEL_HIGH : TUYA_GPIO_LEVEL_LOW;
    }
    return active ? TUYA_GPIO_LEVEL_LOW : TUYA_GPIO_LEVEL_HIGH;
}

static inline uint8_t relay_pin(uint8_t idx)
{
    return (idx == 0) ? (uint8_t)PIN_RELAY_1 : (uint8_t)PIN_RELAY_2;
}

static inline uint8_t led_pin(uint8_t idx)
{
    return (idx == 0) ? (uint8_t)PIN_LED_1 : (uint8_t)PIN_LED_2;
}

static void hw_write_relay_now(uint8_t idx, bool on)
{
    s_actual_state[idx] = on;
    trigger_touch_blank();
    tkl_gpio_write((TUYA_GPIO_NUM_E)relay_pin(idx), level_from_bool(on, RELAY_ACTIVE_LEVEL));
    PR_NOTICE("[ESP32-C3 HW] Relay %u (GPIO%u) -> %s", (unsigned)(idx + 1), relay_pin(idx), on ? "ON" : "OFF");
}

static void hw_write_channel_led(uint8_t idx, bool on)
{
    static bool s_last_led[2] = {false, false};
    if (s_last_led[idx] != on) {
        s_last_led[idx] = on;
        trigger_touch_blank();
    }
    tkl_gpio_write((TUYA_GPIO_NUM_E)led_pin(idx), level_from_bool(on, LED_ACTIVE_LEVEL));
}

static void hw_write_onboard_led(bool on)
{
    tkl_gpio_write((TUYA_GPIO_NUM_E)PIN_LED_ONBOARD, level_from_bool(on, ONBOARD_LED_ACTIVE_LEVEL));
}

void esp32c3_hw_apply_wifi_tx_power_limit(void)
{
#if HAVE_ESP_WIFI_TX_CTRL
    /* ESP-IDF: đơn vị 0.25 dBm => 15 dBm = 60 */
    esp_err_t err = esp_wifi_set_max_tx_power((int8_t)WIFI_MAX_TX_POWER_QDBM);
    if (err == ESP_OK) {
        PR_NOTICE("[ESP32-C3 HW] Da gioi han Wi-Fi TX power = %d dBm (%d)",
                  WIFI_MAX_TX_POWER_DBM, WIFI_MAX_TX_POWER_QDBM);
    } else {
        PR_WARN("[ESP32-C3 HW] Chưa ap dung duoc esp_wifi_set_max_tx_power(%d), err=0x%x",
                WIFI_MAX_TX_POWER_QDBM, (unsigned)err);
    }
#else
    PR_NOTICE("[ESP32-C3 HW] Khong tim thay esp_wifi.h; gioi han PHY bang CONFIG_ESP_PHY_MAX_WIFI_TX_POWER=%d",
              WIFI_MAX_TX_POWER_DBM);
#endif
}

void esp32c3_hw_set_relay(uint8_t channel, bool on)
{
    if (channel != 1 && channel != 2) return;
#if !(defined(ENABLE_RELAY_2) && (ENABLE_RELAY_2 == 1))
    if (channel == 2) return;
#endif
    uint8_t idx = channel - 1;
    s_target_state[idx] = on;

    /* Cập nhật ngay LED kênh khi không ở chế độ nháy ghép nối */
    if (s_net_state != HW_NET_PAIRING) {
        hw_write_channel_led(idx, on);
    }
}

bool esp32c3_hw_get_relay(uint8_t channel)
{
    if (channel == 1) return s_target_state[0];
    if (channel == 2) return s_target_state[1];
    return false;
}

void esp32c3_hw_set_net_state(esp32c3_net_state_t state)
{
    s_net_state = state;
    if (state == HW_NET_CONNECTED) {
        hw_write_onboard_led(true);
        hw_write_channel_led(0, s_target_state[0]);
        hw_write_channel_led(1, s_target_state[1]);
        esp32c3_hw_apply_wifi_tx_power_limit();
    } else if (state == HW_NET_PAIRING) {
        esp32c3_hw_apply_wifi_tx_power_limit();
    }
}

static void esp32c3_hw_task(void *arg)
{
    (void)arg;
    const uint32_t tick_ms = 25;
    uint32_t now_ms = 0;

    /* Bộ đếm trạng thái LED ghép nối */
    uint32_t led_elapsed = 0;
    bool blink_phase = false;

    /* Bộ lọc chống dội và đếm nhấn giữ cho 2 nút cảm ứng TTP223 + nút BOOT */
    uint32_t touch_ms[2] = {0, 0};
    bool touch_reset_fired[2] = {false, false};
    uint32_t boot_ms = 0;
    bool boot_reset_fired = false;

    for (;;) {
        now_ms += tick_ms;
        s_task_now_ms = now_ms;

        /* 1. Điều phối đóng/ngắt 2 relay lệch nhau >= RELAY_STAGGER_MS (80 ms) */
        if ((now_ms - s_last_relay_switch_ms) >= (uint32_t)RELAY_STAGGER_MS) {
            if (s_target_state[0] != s_actual_state[0]) {
                hw_write_relay_now(0, s_target_state[0]);
                s_last_relay_switch_ms = now_ms;
            }
#if defined(ENABLE_RELAY_2) && (ENABLE_RELAY_2 == 1)
            else if (s_target_state[1] != s_actual_state[1]) {
                hw_write_relay_now(1, s_target_state[1]);
                s_last_relay_switch_ms = now_ms;
            }
#endif
        }

        /* 2. Đọc 2 nút cảm ứng TTP223 (GPIO3, GPIO4) kèm khóa chống nhiễu sau khi đổi LED/relay */
        bool in_touch_blank = ((int32_t)(s_touch_blank_until_ms - now_ms) > 0);
        const uint8_t touch_pins[2] = { (uint8_t)PIN_TOUCH_1, (uint8_t)PIN_TOUCH_2 };
        for (uint8_t i = 0; i < 2; i++) {
#if !(defined(ENABLE_RELAY_2) && (ENABLE_RELAY_2 == 1))
            if (i == 1) continue;
#endif
            /* Chỉ bỏ qua phát hiện chạm mới khi đang trong blanking window; nếu đang giữ lâu để reset thì vẫn đếm tiếp */
            if (in_touch_blank && touch_ms[i] == 0) {
                continue;
            }

            TUYA_GPIO_LEVEL_E lvl = TUYA_GPIO_LEVEL_LOW;
            if (tkl_gpio_read((TUYA_GPIO_NUM_E)touch_pins[i], &lvl) == OPRT_OK) {
                bool pressed = (TOUCH_ACTIVE_LEVEL == 1)
                                   ? (lvl == TUYA_GPIO_LEVEL_HIGH)
                                   : (lvl == TUYA_GPIO_LEVEL_LOW);
                if (pressed) {
                    touch_ms[i] += tick_ms;
                    /* Nhấn giữ Touch 1 (GPIO3) đủ 5s để reset ghép nối khi đã lắp trong hộp kín */
                    if (i == 0 && !touch_reset_fired[0] && touch_ms[0] >= (uint32_t)TOUCH_LONG_PRESS_RESET_MS) {
                        touch_reset_fired[0] = true;
                        PR_NOTICE("[ESP32-C3 HW] Giu Touch 1 %dms -> Reset ghep noi Tuya!", TOUCH_LONG_PRESS_RESET_MS);
                        if (s_reset_cb) {
                            s_reset_cb();
                        }
                    }
                } else {
                    if (touch_ms[i] >= (uint32_t)TOUCH_DEBOUNCE_MS &&
                        touch_ms[i] < (uint32_t)TOUCH_SHORT_PRESS_MAX_MS &&
                        !touch_reset_fired[i]) {
                        bool next = !s_target_state[i];
                        esp32c3_hw_set_relay(i + 1, next);
                        if (s_toggle_cb) {
                            s_toggle_cb(i + 1, next);
                        }
                    }
                    touch_ms[i] = 0;
                    touch_reset_fired[i] = false;
                }
            }
        }

        /* 3. Đọc nút BOOT dự phòng (GPIO9) khi test ngoài bo */
        TUYA_GPIO_LEVEL_E boot_lvl = TUYA_GPIO_LEVEL_HIGH;
        if (tkl_gpio_read((TUYA_GPIO_NUM_E)PIN_BTN_BOOT, &boot_lvl) == OPRT_OK) {
            bool pressed = (BTN_BOOT_ACTIVE_LEVEL == 0)
                               ? (boot_lvl == TUYA_GPIO_LEVEL_LOW)
                               : (boot_lvl == TUYA_GPIO_LEVEL_HIGH);
            if (pressed) {
                boot_ms += tick_ms;
                if (!boot_reset_fired && boot_ms >= (uint32_t)TOUCH_LONG_PRESS_RESET_MS) {
                    boot_reset_fired = true;
                    PR_NOTICE("[ESP32-C3 HW] Giu BOOT GPIO%d %dms -> Reset ghep noi Tuya!",
                              PIN_BTN_BOOT, TOUCH_LONG_PRESS_RESET_MS);
                    if (s_reset_cb) {
                        s_reset_cb();
                    }
                }
            } else {
                boot_ms = 0;
                boot_reset_fired = false;
            }
        }

        /* 4. Hiệu ứng LED trạng thái */
        led_elapsed += tick_ms;
        if (s_net_state == HW_NET_PAIRING) {
            if (led_elapsed >= 200) {
                led_elapsed = 0;
                blink_phase = !blink_phase;
                hw_write_onboard_led(blink_phase);
                /* Nháy luân phiên LED1/LED2 mặt kính để dễ nhận biết đang chờ ghép nối */
                hw_write_channel_led(0, blink_phase);
                hw_write_channel_led(1, !blink_phase);
            }
        } else if (s_net_state == HW_NET_OFFLINE) {
            if (led_elapsed >= 1000) {
                led_elapsed = 0;
                blink_phase = !blink_phase;
                hw_write_onboard_led(blink_phase);
            }
            hw_write_channel_led(0, s_target_state[0]);
            hw_write_channel_led(1, s_target_state[1]);
        } else {
            hw_write_onboard_led(true);
            hw_write_channel_led(0, s_target_state[0]);
            hw_write_channel_led(1, s_target_state[1]);
            led_elapsed = 0;
        }

        tal_system_sleep(tick_ms);
    }
}

void esp32c3_hw_init(esp32c3_channel_toggle_cb_t on_toggle, esp32c3_reset_cb_t on_reset)
{
    s_toggle_cb = on_toggle;
    s_reset_cb = on_reset;

    /* Cả 2 relay khởi động TẮT để tránh xung dòng lúc vừa cấp điện */
    TUYA_GPIO_BASE_CFG_T relay_cfg = {
        .mode = TUYA_GPIO_PUSH_PULL,
        .direct = TUYA_GPIO_OUTPUT,
        .level = level_from_bool(false, RELAY_ACTIVE_LEVEL),
    };
    tkl_gpio_init((TUYA_GPIO_NUM_E)PIN_RELAY_1, &relay_cfg);
#if defined(ENABLE_RELAY_2) && (ENABLE_RELAY_2 == 1)
    tkl_gpio_init((TUYA_GPIO_NUM_E)PIN_RELAY_2, &relay_cfg);
#endif

    /* LED trạng thái kênh 1, kênh 2 */
    TUYA_GPIO_BASE_CFG_T led_cfg = {
        .mode = TUYA_GPIO_PUSH_PULL,
        .direct = TUYA_GPIO_OUTPUT,
        .level = level_from_bool(false, LED_ACTIVE_LEVEL),
    };
    tkl_gpio_init((TUYA_GPIO_NUM_E)PIN_LED_1, &led_cfg);
    tkl_gpio_init((TUYA_GPIO_NUM_E)PIN_LED_2, &led_cfg);

    /* LED onboard SuperMini */
    TUYA_GPIO_BASE_CFG_T onboard_cfg = {
        .mode = TUYA_GPIO_PUSH_PULL,
        .direct = TUYA_GPIO_OUTPUT,
        .level = level_from_bool(false, ONBOARD_LED_ACTIVE_LEVEL),
    };
    tkl_gpio_init((TUYA_GPIO_NUM_E)PIN_LED_ONBOARD, &onboard_cfg);

    /* 2 đầu vào cảm ứng TTP223 (kéo trở ngược lại mức active để không thả nổi) */
    TUYA_GPIO_BASE_CFG_T touch_cfg = {
        .mode = (TOUCH_ACTIVE_LEVEL == 1) ? TUYA_GPIO_PULLDOWN : TUYA_GPIO_PULLUP,
        .direct = TUYA_GPIO_INPUT,
        .level = (TOUCH_ACTIVE_LEVEL == 1) ? TUYA_GPIO_LEVEL_LOW : TUYA_GPIO_LEVEL_HIGH,
    };
    tkl_gpio_init((TUYA_GPIO_NUM_E)PIN_TOUCH_1, &touch_cfg);
    tkl_gpio_init((TUYA_GPIO_NUM_E)PIN_TOUCH_2, &touch_cfg);

    /* Nút BOOT dự phòng (GPIO9) */
    TUYA_GPIO_BASE_CFG_T boot_cfg = {
        .mode = (BTN_BOOT_ACTIVE_LEVEL == 0) ? TUYA_GPIO_PULLUP : TUYA_GPIO_PULLDOWN,
        .direct = TUYA_GPIO_INPUT,
        .level = TUYA_GPIO_LEVEL_HIGH,
    };
    tkl_gpio_init((TUYA_GPIO_NUM_E)PIN_BTN_BOOT, &boot_cfg);

    THREAD_CFG_T th_cfg = {
        .stackDepth = 3584,
        .priority = THREAD_PRIO_2,
        .thrdname = (char *)"esp32c3_hw",
    };
    if (tal_thread_create_and_start(&s_hw_thread, NULL, NULL, esp32c3_hw_task, NULL, &th_cfg) != OPRT_OK) {
        PR_ERR("[ESP32-C3 HW] Khong tao duoc task xu ly relay/cam ung/LED");
    }

    PR_NOTICE("[ESP32-C3 HW] 2CH Touch Switch OK | R1=GPIO%d R2=GPIO%d | T1=GPIO%d T2=GPIO%d | L1=GPIO%d L2=GPIO%d | Stagger=%dms | TX=%ddBm",
              PIN_RELAY_1, PIN_RELAY_2, PIN_TOUCH_1, PIN_TOUCH_2, PIN_LED_1, PIN_LED_2,
              RELAY_STAGGER_MS, WIFI_MAX_TX_POWER_DBM);
}
