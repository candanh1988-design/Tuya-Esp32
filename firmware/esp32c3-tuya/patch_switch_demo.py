#!/usr/bin/env python3
"""
Tự động nối driver bo "Công tắc cảm ứng 2 kênh ESP32-C3 SuperMini"
(src/esp32c3_hw.c) vào apps/tuya_cloud/switch_demo của TuyaOpen trước khi biên dịch .bin.
"""
import os
import re
import sys


def patch_tuya_main(main_path: str) -> None:
    with open(main_path, "r", encoding="utf-8") as f:
        src = f.read()

    if "esp32c3_hw.h" in src:
        print(f"[patch] {main_path} đã được nối GPIO trước đó.")
        return

    client_match = re.search(r'\btuya_iot_client_t\s+([A-Za-z_][A-Za-z0-9_]*)\b', src)
    client_var = client_match.group(1) if client_match else "ai_client"

    uses_dp_obj_report = "tuya_iot_dp_obj_report" in src
    uses_dp_json_report = "tuya_iot_dp_report_json" in src

    if uses_dp_json_report:
        report_snippet = """    char dp_buf[40];
    uint8_t dpid = (channel == 2) ? DPID_SWITCH_2 : DPID_SWITCH_1;
    snprintf(dp_buf, sizeof(dp_buf), "{\\"%u\\":%s}", (unsigned)dpid, new_state ? "true" : "false");
    if (s_esp32c3_client) {
        tuya_iot_dp_report_json(s_esp32c3_client, dp_buf);
    }"""
    elif uses_dp_obj_report:
        report_snippet = """    if (s_esp32c3_client) {
        uint8_t dpid = (channel == 2) ? DPID_SWITCH_2 : DPID_SWITCH_1;
        dp_obj_t _dp = { .id = dpid, .type = PROP_BOOL, .value = { .dp_bool = new_state } };
        tuya_iot_dp_obj_report(s_esp32c3_client, NULL, &_dp, 1, 0);
    }"""
    else:
        report_snippet = """    (void)channel;
    (void)new_state;"""

    # Tìm dòng #include cuối cùng ở top-level (depth == 0) và đứng TRƯỚC hàm đầu tiên / biến client
    # Tránh lỗi chèn bridge_code vào bên trong khối #if bị tắt hoặc phía sau user_event_handler_on/user_main
    lines = src.splitlines(keepends=True)
    depth = 0
    last_top_include_offset = None
    first_code_limit = len(src)
    offset = 0
    for line in lines:
        stripped = line.lstrip()
        if re.match(r'^#\s*(if|ifdef|ifndef)\b', stripped):
            depth += 1
        elif re.match(r'^#\s*endif\b', stripped):
            depth = max(0, depth - 1)
        elif depth == 0 and re.match(r'^#\s*include\s+[<"].+[>"]', stripped):
            last_top_include_offset = offset + len(line)
        elif depth == 0 and (
            re.search(r'\b(user_event_handler_on|user_upgrade_notify_on|user_main|tuya_app_main)\s*\(', line)
            or re.match(r'^(static\s+)?tuya_iot_client_t\s+', stripped)
        ):
            first_code_limit = offset
            break
        offset += len(line)

    if last_top_include_offset is not None and last_top_include_offset <= first_code_limit:
        insert_pos = last_top_include_offset
    else:
        inc_matches = list(re.finditer(r'^#include\s+[<"].+[>"]\s*$', src[:first_code_limit], flags=re.MULTILINE))
        if not inc_matches:
            raise RuntimeError(f"Không tìm thấy dòng #include top-level trước các hàm trong {main_path}")
        insert_pos = inc_matches[-1].end()

    bridge_code = f"""
#include <stdio.h>
#include "tuya_config.h"
#include "esp32c3_hw.h"

static tuya_iot_client_t *s_esp32c3_client = NULL;

static void esp32c3_on_channel_toggle(uint8_t channel, bool new_state)
{{
    PR_NOTICE("[ESP32-C3] Cam ung dao kenh %u -> %s", (unsigned)channel, new_state ? "ON" : "OFF");
{report_snippet}
}}

static void esp32c3_on_reset(void)
{{
    PR_NOTICE("[ESP32-C3] Nhan giu 5s -> goi tuya_iot_reset()");
    if (s_esp32c3_client) {{
        tuya_iot_reset(s_esp32c3_client);
    }}
}}
"""
    src = src[:insert_pos] + "\n" + bridge_code + src[insert_pos:]

    # Gán client pointer và khởi tạo driver 2 kênh ngay sau tuya_iot_init(&client, ...)
    main_init_pat = re.compile(r'(tuya_iot_init\s*\(\s*&\s*([A-Za-z_][A-Za-z0-9_]*)\s*,[^;]+;)')
    m_init = main_init_pat.search(src)
    if m_init:
        actual_client = m_init.group(2)
        src = (
            src[: m_init.end()]
            + f"\n    s_esp32c3_client = &{actual_client};\n"
            + "    esp32c3_hw_init(esp32c3_on_channel_toggle, esp32c3_on_reset);"
            + src[m_init.end() :]
        )
        client_var = actual_client
    else:
        raise RuntimeError(f"Không tìm thấy tuya_iot_init(&client, ...) trong {main_path}")

    # Áp giới hạn Wi-Fi TX power 15 dBm và cập nhật trạng thái LED tại các sự kiện mạng
    for event_name, net_state in [
        ("TUYA_EVENT_BIND_START", "HW_NET_PAIRING"),
        ("TUYA_EVENT_MQTT_CONNECTED", "HW_NET_CONNECTED"),
        ("TUYA_EVENT_MQTT_DISCONNECTED", "HW_NET_OFFLINE"),
    ]:
        ev_pat = re.compile(rf'(case\s+{event_name}\s*:)')
        if ev_pat.search(src):
            src = ev_pat.sub(rf'\1\n        esp32c3_hw_set_net_state({net_state});', src, count=1)

    # Nối lệnh DP receive (cả OBJ và cJSON, có hoặc không có ngoặc nhọn sau case) vào 2 relay
    patched_dp = False
    if "TUYA_EVENT_DP_RECEIVE_OBJ" in src:
        dp_pat = re.compile(r'(case\s+TUYA_EVENT_DP_RECEIVE_OBJ\s*:\s*\{?)')
        if dp_pat.search(src):
            dp_hook = """
        {
            dp_obj_recv_t *_hw_dp = event->value.dpobj;
            if (_hw_dp) {
                for (uint32_t _i = 0; _i < _hw_dp->dpscnt; _i++) {
                    if (_hw_dp->dps[_i].id == DPID_SWITCH_1 && _hw_dp->dps[_i].type == PROP_BOOL) {
                        esp32c3_hw_set_relay(1, _hw_dp->dps[_i].value.dp_bool);
                    }
#if defined(ENABLE_RELAY_2) && (ENABLE_RELAY_2 == 1)
                    else if (_hw_dp->dps[_i].id == DPID_SWITCH_2 && _hw_dp->dps[_i].type == PROP_BOOL) {
                        esp32c3_hw_set_relay(2, _hw_dp->dps[_i].value.dp_bool);
                    }
#endif
                }
            }
        }"""
            src = dp_pat.sub(lambda m: m.group(1) + dp_hook, src, count=1)
            patched_dp = True

    if not patched_dp and "TUYA_EVENT_DP_RECEIVE_CJSON" in src and "cJSON" in src:
        cjson_ev_pat = re.compile(r'(case\s+TUYA_EVENT_DP_RECEIVE_CJSON\s*:\s*\{?)')
        if cjson_ev_pat.search(src):
            cjson_hook = """
        {
            if (event->value.asJSON) {
                cJSON *_sw1 = cJSON_GetObjectItem(event->value.asJSON, "1");
                if (_sw1 && cJSON_IsBool(_sw1)) {
                    esp32c3_hw_set_relay(1, cJSON_IsTrue(_sw1));
                }
#if defined(ENABLE_RELAY_2) && (ENABLE_RELAY_2 == 1)
                cJSON *_sw2 = cJSON_GetObjectItem(event->value.asJSON, "2");
                if (_sw2 && cJSON_IsBool(_sw2)) {
                    esp32c3_hw_set_relay(2, cJSON_IsTrue(_sw2));
                }
#endif
            }
        }"""
            src = cjson_ev_pat.sub(lambda m: m.group(1) + cjson_hook, src, count=1)
            patched_dp = True

    if not patched_dp:
        raise RuntimeError(
            "Không tìm thấy nhánh xử lý DP (TUYA_EVENT_DP_RECEIVE_OBJ hoặc TUYA_EVENT_DP_RECEIVE_CJSON)!"
        )

    with open(main_path, "w", encoding="utf-8") as f:
        f.write(src)
    print(f"[patch] Đã nối driver 2 kênh ESP32-C3 SuperMini (client={client_var}) vào {main_path}")


def ensure_cmake_includes_hw(app_dir: str) -> None:
    cmake_path = os.path.join(app_dir, "CMakeLists.txt")
    if not os.path.isfile(cmake_path):
        return
    with open(cmake_path, "r", encoding="utf-8") as f:
        text = f.read()
    if "esp32c3_hw.c" in text or "aux_source_directory" in text or "GLOB" in text:
        return
    updated = re.sub(
        r'(tuya_(?:app_)?main\.c)',
        r'\1\n    ${APP_PATH}/src/esp32c3_hw.c',
        text,
        count=1,
    )
    if updated != text:
        with open(cmake_path, "w", encoding="utf-8") as f:
            f.write(updated)
        print(f"[patch] Đã thêm esp32c3_hw.c vào {cmake_path}")


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: patch_switch_demo.py <path-to-switch_demo>")
        sys.exit(1)

    app_dir = sys.argv[1]
    main_candidates = [
        os.path.join(app_dir, "src", "tuya_main.c"),
        os.path.join(app_dir, "src", "tuya_app_main.c"),
    ]
    main_path = next((p for p in main_candidates if os.path.isfile(p)), None)
    if not main_path:
        raise RuntimeError(f"Không tìm thấy tuya_main.c trong {app_dir}/src")

    patch_tuya_main(main_path)
    ensure_cmake_includes_hw(app_dir)


if __name__ == "__main__":
    main()
