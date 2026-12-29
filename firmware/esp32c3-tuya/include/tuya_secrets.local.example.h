/**
 * Mẫu khai báo cục bộ 4 cặp license TuyaOpen cho bo "Máy Tính Mũi Né 2CH".
 *
 * Cách dùng khi biên dịch tại máy cá nhân:
 * 1. Sao chép file này thành: tuya_secrets.local.h  (file này đã có trong .gitignore, KHÔNG đẩy lên GitHub)
 * 2. Điền UUID và AuthKey thật của 4 bo vào đúng khe 1..4 bên dưới
 * 3. Đổi BOARD_SLOT (1, 2, 3 hoặc 4) trước mỗi lần chạy `tos.py build`
 */
#ifndef _TUYA_SECRETS_LOCAL_H_
#define _TUYA_SECRETS_LOCAL_H_

#ifndef BOARD_SLOT
#define BOARD_SLOT 1
#endif

#define TUYA_PRODUCT_ID "42durix2zcw9dtu7"

#if BOARD_SLOT == 1
  /* Bo #1 (UUID đuôi ...477b) */
  #define TUYA_OPENSDK_UUID    "DIEN_UUID_BO_1_VAO_DAY"
  #define TUYA_OPENSDK_AUTHKEY "DIEN_AUTHKEY_BO_1_VAO_DAY"
#elif BOARD_SLOT == 2
  /* Bo #2 (UUID đuôi ...cbd4) */
  #define TUYA_OPENSDK_UUID    "DIEN_UUID_BO_2_VAO_DAY"
  #define TUYA_OPENSDK_AUTHKEY "DIEN_AUTHKEY_BO_2_VAO_DAY"
#elif BOARD_SLOT == 3
  /* Bo #3 (UUID đuôi ...e3c8) */
  #define TUYA_OPENSDK_UUID    "DIEN_UUID_BO_3_VAO_DAY"
  #define TUYA_OPENSDK_AUTHKEY "DIEN_AUTHKEY_BO_3_VAO_DAY"
#elif BOARD_SLOT == 4
  /* Bo #4 (UUID đuôi ...4cc9) */
  #define TUYA_OPENSDK_UUID    "DIEN_UUID_BO_4_VAO_DAY"
  #define TUYA_OPENSDK_AUTHKEY "DIEN_AUTHKEY_BO_4_VAO_DAY"
#else
  #error "BOARD_SLOT chi nhan gia tri 1, 2, 3 hoac 4"
#endif

#endif /* _TUYA_SECRETS_LOCAL_H_ */
