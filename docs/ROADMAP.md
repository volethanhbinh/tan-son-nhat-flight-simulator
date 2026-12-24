# Lộ trình: từ một sân bay ra mạng bay Việt Nam

Mục tiêu: bay từ bến đỗ tới bến đỗ giữa các sân bay Việt Nam, theo quy trình hàng không dân dụng, để autopilot có việc làm.

| # | Giai đoạn | Trạng thái |
|---|---|---|
| 1 | Nền móng nhiều sân bay, Tân Sơn Nhất giữ nguyên trải nghiệm | Xong |
| 2 | Thêm Đà Nẵng, chặng SGN-DAD, lộ trình bay, tua nhanh thời gian | Xong |
| 3 | Quy trình đầy đủ: kế hoạch bay, checklist, nổ máy, đẩy lùi, lăn, cất cánh, bay đường dài, tiếp cận, vào bến, tắt máy, ATC từng chặng | Chưa bắt đầu |
| 4 | Autopilot: bay chờ, go-around, tiếp cận không ILS | Chưa bắt đầu |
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

- **Lộ trình:** `src/data/routes.json` ghi các điểm giữa hai sân bay, chiều ngược lại tự đảo. Đài dẫn đường ở `src/data/navaids.json` (OurAirports). SGN-DAD đi qua BMT và PK; đây là lộ trình mô phỏng, chưa đối chiếu đường bay chính thức.
- **Autopilot theo lộ trình:** tự leo, tự chọn tốc độ, tự hạ độ cao, tự ra trục và bắt ILS. Người chơi tự cất cánh, thu thả càng và cánh tà. Tự chọn hướng, độ cao hay tốc độ thì phần đó rời lộ trình; nút "Theo lộ trình" trong bản đồ để quay lại.
- **Tua nhanh (phím X):** x2, x4, x8, x16 bằng cách chạy nhiều bước vật lý hơn, không đổi bước thời gian. Được tua khi leo ổn định trên 10.000 ft, và khi bay bằng hoặc hạ ổn định ở mọi độ cao trên 3.000 ft. Tự về x1 khi có cảnh báo, chạm cần lái, tắt autopilot hoặc ga tự động, hoặc còn 20 dặm tới một sân bay.
- **Cảnh theo chặng:** lúc đầu chỉ tải sân bay đi; giữa đường tải sân bay đến ở nền, thay cảnh khi đã xa, rồi giải phóng cảnh cũ. Đổi sân bay đi không còn phải tải lại trang.
- **Nền cả nước:** một ảnh 1,4 MB (`public/data/VN/sat.jpg`) dùng cho bản đồ và mặt đất ngoài vùng ảnh sân bay, có Hoàng Sa và Trường Sa. Chỉ tải khi bay chặng hoặc thu nhỏ bản đồ.
- **Biển:** sân bay ven biển có thêm vùng `coast` trong `tools/areas.json`; mặt biển dựng từ đường bờ biển OSM, vì ảnh vệ tinh của vịnh có màu giống cỏ.
- **Mặt trời** tính theo vị trí máy bay, vẫn dùng giờ Việt Nam. Tân Sơn Nhất cho ra đúng số cũ.

## Việc để lại cho giai đoạn sau

- **Còn lại từ giai đoạn 2**
  - Nhiệt độ vẫn là một mức chung cho mọi nơi (`units.js`).
  - Lúc dựng cảnh sân bay đến, hình khựng khoảng 1 giây rồi thêm khoảng 1 giây lúc thay cảnh (đo ở x8, giữa đường).
  - Từ trên 20.000 ft mặt đất khá nhòa và ngả xanh: ảnh nền chỉ khoảng 490 m mỗi điểm ảnh, và sương dùng chung công thức với Tân Sơn Nhất.
  - Đà Nẵng: ngưỡng dời để bằng 0 vì OSM và OurAirports lệch nhau 150 đến 300 m; độ cao sân 10 m theo OurAirports, có nơi dẫn AIP ghi 9 m. Chưa có đài chỉ huy vì OSM không có vị trí. ILS, đèn, chiều cao nhà ga là mô phỏng.
  - Từ 20 dặm cuối tới lúc dừng trên đường băng luôn chạy x1, mất khoảng 6,5 phút. Leo dưới 10.000 ft cũng chưa tua được, khoảng 5 phút.
- **Giai đoạn 4**
  - Vào tiếp cận quá nhanh (khoảng 300 kt ở 8 dặm) thì autopilot vẫn bám ILS xuống và máy bay rơi trước đường băng. Bản đầu tiên cũng vậy.
- **Giai đoạn 5**
  - Mặt đất đang phẳng ở y = 0. Vật lý đã hỏi `env.ground(x, z)`, nhưng khói, tâm bóng rộng, độ cao tối thiểu của camera và các lớp vẽ mặt đất vẫn coi là 0.
  - Khi gốc chuyển sang sân bay có độ cao khác (cách 50 km), độ cao so với mặt đất nhảy một bậc bằng chênh lệch độ cao hai sân.
- **Trước giai đoạn 6**
  - Cảnh Tân Sơn Nhất nặng khoảng 13 MB. Hơn 20 sân bay như vậy là gần 300 MB: cần chốt cách giảm hoặc nơi đặt dữ liệu.
  - Mặt nạ bê tông và bản đồ đèn của sân bay phủ vùng 5,2 km quanh điểm quy chiếu.
- **Số liệu chưa có nguồn:** độ cao 10 m của Tân Sơn Nhất, vị trí LANHI, SAPEN và đài VOR TSN. Giữ từ bản đầu tiên, chưa đối chiếu.
