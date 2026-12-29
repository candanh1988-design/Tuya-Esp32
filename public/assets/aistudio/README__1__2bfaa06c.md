# Công tắc cảm ứng 2 kênh ESP32-C3 SuperMini

Bo công tắc đèn cảm ứng 2 kênh, 58 × 58 mm, cấp nguồn trực tiếp từ điện lưới 220 V AC.

## Thành phần chính
- **Vi điều khiển:** module ESP32-C3 SuperMini, cắm trên 2 hàng header 1×8 (bước 2,54 mm, cách nhau 15,24 mm). Nạp code bên ngoài rồi mới gắn vào bo.
- **Nguồn:** LNK306DG mắc buck không cách ly, 220 V AC → 5 V (~360 mA). Có cầu chì F1, varistor R14 và trở hạn dòng khởi động R16. Module tự hạ 3,3 V bằng LDO trên module.
- **Relay:** 2 × SRD-05VDC-SL-C, kéo bằng transistor MMBT2222A, có diode chống ngược.
- **Cảm ứng:** 2 × TTP223.
- **LED:** 1 LED báo nguồn, 2 LED trạng thái.

## Gán chân ESP32-C3
| Chức năng | Kênh 1 | Kênh 2 |
|---|---|---|
| Relay | GPIO0 | GPIO1 |
| Cảm ứng TTP223 | GPIO3 | GPIO4 |
| LED trạng thái | GPIO5 | GPIO6 |

Chân nguồn: 5V nhận từ LNK306, 3V3 cấp cho TTP223 và LED.

## Firmware
- Gọi `WiFi.setTxPower(WIFI_POWER_15dBm)` để giảm dòng đỉnh khi phát Wi-Fi, giữ biên an toàn cho nguồn LNK306.
- Không đóng cả 2 relay cùng lúc lúc vừa khởi động; cho lệch nhau 50–100 ms.

## File sản xuất
`manufacturing/default/default.jlcpcb/`: Gerber, BOM và CPL cho JLCPCB. Module SuperMini không có trong BOM.

## ⚠️ An toàn
Mạch **không cách ly**: GND nằm ở điện thế lưới.
- Không chạm vào bo, module hay header khi đang nối 220 V.
- Luôn rút module ra khỏi bo trước khi cắm USB để nạp code.
- Khi đo đạc, dùng biến áp cách ly hoặc probe vi sai.
- Lắp trong hộp kín, mặt kính phía trước phải đủ cách điện.
