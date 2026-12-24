# Lộ trình: từ một sân bay ra mạng bay Việt Nam

Mục tiêu: bay từ bến đỗ tới bến đỗ giữa các sân bay Việt Nam, theo quy trình hàng không dân dụng, để autopilot có việc làm.

| # | Giai đoạn | Trạng thái |
|---|---|---|
| 1 | Nền móng nhiều sân bay, Tân Sơn Nhất giữ nguyên trải nghiệm | Xong |
| 2 | Thêm Đà Nẵng, chặng SGN-DAD, lộ trình bay, tua nhanh thời gian | Chưa bắt đầu |
| 3 | Quy trình đầy đủ: kế hoạch bay, checklist, nổ máy, đẩy lùi, lăn, cất cánh, bay đường dài, tiếp cận, vào bến, tắt máy, ATC từng chặng | Chưa bắt đầu |
| 4 | Autopilot: bám lộ trình và độ cao, bay chờ, go-around, tiếp cận không ILS | Chưa bắt đầu |
| 5 | Địa hình thật và Nội Bài | Chưa bắt đầu |
| 6 | Thêm các sân bay còn lại theo đợt | Chưa bắt đầu |
| 7 | Nhiệm vụ, lịch bay, chấm điểm cả chuyến, sự cố | Chưa bắt đầu |

## Quyết định đã chốt

- **Phạm vi:** chỉ sân bay trong Việt Nam.
- **Phép chiếu:** mỗi sân bay một `GeoFrame` riêng, cùng công thức với bản gốc. Một mặt phẳng chung cho cả nước bị loại vì tới Nội Bài chiều đông-tây giãn 5,4%.
- **Gốc tọa độ:** tự dời theo máy bay (`Space`). Trong 50 km quanh sân bay thì gốc nằm đúng điểm quy chiếu; giữa đường thì đặt lại khi cách gốc quá 60 km.
- **Độ cao:** y = 0 là mặt sân của gốc hiện hành, MSL = y + `elev`.
- **Dữ liệu:** hồ sơ nhẹ của mọi sân bay ở `src/data/airports.json`; cảnh nặng ở `public/data/<ICAO>/`, tải khi cần.
- **Nguồn:** chỉ dữ liệu được phép phân phối lại. Số không có nguồn phải ghi trong `simulated`.

## Việc để lại cho giai đoạn sau

- **Giai đoạn 2**
  - Mỗi phiên chỉ tải cảnh của một sân bay. Bay tới sân bay khác thì đường băng vẫn có trong vật lý, ILS, bản đồ, nhưng chưa có hình 3D: cần tải cảnh giữa chuyến và giải phóng cảnh cũ.
  - Ngoài vùng ảnh 100 km quanh sân bay, mặt đất chỉ là màu kéo dài từ mép ảnh: cần nền đất dọc đường bay.
  - Vị trí mặt trời và nhiệt độ còn tính theo TP.HCM cho mọi sân bay (`atmosphere.js`, `units.js`).
- **Giai đoạn 4**
  - Vào tiếp cận quá nhanh (khoảng 300 kt ở 8 dặm) thì autopilot vẫn bám ILS xuống và máy bay rơi trước đường băng. Bản đầu tiên cũng vậy.
- **Giai đoạn 5**
  - Mặt đất đang phẳng ở y = 0. Vật lý đã hỏi `env.ground(x, z)`, nhưng khói, tâm bóng rộng, độ cao tối thiểu của camera và các lớp vẽ mặt đất vẫn coi là 0.
  - Khi gốc chuyển sang sân bay có độ cao khác (cách 50 km), độ cao so với mặt đất nhảy một bậc bằng chênh lệch độ cao hai sân.
- **Trước giai đoạn 6**
  - Cảnh Tân Sơn Nhất nặng khoảng 13 MB. Hơn 20 sân bay như vậy là gần 300 MB: cần chốt cách giảm hoặc nơi đặt dữ liệu.
  - Mặt nạ bê tông và bản đồ đèn của sân bay phủ vùng 5,2 km quanh điểm quy chiếu.
- **Số liệu chưa có nguồn:** độ cao 10 m của Tân Sơn Nhất, vị trí LANHI, SAPEN và đài VOR TSN. Giữ từ bản đầu tiên, chưa đối chiếu.
