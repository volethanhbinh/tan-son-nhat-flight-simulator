# Lộ trình: từ một sân bay ra mạng bay Việt Nam

Mục tiêu: bay từ bến đỗ tới bến đỗ giữa các sân bay Việt Nam, theo quy trình hàng không dân dụng, để autopilot có việc làm.

| # | Giai đoạn | Trạng thái |
|---|---|---|
| 1 | Nền móng nhiều sân bay, Tân Sơn Nhất giữ nguyên trải nghiệm | Xong |
| 2 | Thêm Đà Nẵng, chặng SGN-DAD, lộ trình bay, tua nhanh thời gian | Xong |
| 3 | Quy trình đầy đủ: kế hoạch bay, checklist, nổ máy, đẩy lùi, lăn, cất cánh, bay đường dài, tiếp cận, vào bến, tắt máy, ATC từng chặng | Xong |
| 4 | Autopilot: quản lý độ cao và tốc độ, FMA, bay chờ, go-around, tiếp cận không ILS | Xong |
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

### Chuyến đầy đủ (giai đoạn 3)

- **Bài bay riêng:** "Chuyến đầy đủ" là một bài mới, sáu bài cũ giữ nguyên. Có 11 pha, từ máy bay nguội tại bến tới tắt máy ở bến đến. Các pha, checklist, lời nhắc và báo cáo cùng sinh từ một bảng trong `src/game/flow.js`.
- **Hướng dẫn và Thực tế:** Hướng dẫn nhắc từng bước và làm sáng nút cần bấm. Thực tế chỉ có checklist, phải tự gọi và nhắc lại huấn lệnh; vạch xanh vẫn còn, ở bến có báo khoảng cách dừng.
- **Lỗi quy trình ở Thực tế:** lỗi thường thì cho làm và ghi vào báo cáo; vào đường băng hoặc cất cánh khi chưa được phép thì dừng chuyến. Chưa chấm điểm quy trình, để giai đoạn 7.
- **Không có tự lăn:** người chơi luôn tự lái theo vạch xanh. Đẩy lùi thì xe đẩy tự lái.
- **Hệ thống máy bay** (`src/sim/systems.js`) chỉ gắn vào chuyến đầy đủ qua `ac.sys`; không có nó thì vật lý chạy đúng như cũ. APU và nổ máy được rút ngắn còn khoảng 20 và 30 giây.
- **Công tắc:** bảng 2D (phím Y) và trần buồng lái 3D cùng gửi một lệnh. Trần mới hiện ở mọi bài bay, thay cho ảnh trang trí cũ.
- **Nhiên liệu:** lăn, chặng, 5% dự phòng, sân dự bị, 30 phút chờ. Mức tiêu thụ lấy từ chính mô phỏng. Sân dự bị là sân gần nhất có trong game, hiện chính là sân đi.
- **Đường lăn** (`src/world/taxi.js`) dựng từ OSM, nối đầu hở dưới 12 m. Bến đến là bến nhà của sân bay vì chỗ đó luôn trống.
- **ATC** không đọc tần số, SID, STAR vì chưa có nguồn.
- **Kiểm thử:** `tests/pilot.js` là phi công ảo chỉ làm theo lời nhắc, bay trọn bốn chuyến trong `npm test`; `tests/browser/drive.js` cho phi công ảo bay trong trình duyệt.

### Autopilot (giai đoạn 4)

- **FMA:** `src/sim/fma.js` sinh nội dung một lần, PFD và khung AP ngoài buồng lái cùng vẽ từ đó. Có `CLB`, `ALT CRZ`, `DES`, `OP CLB`, `OP DES`, `ALT*`, `ALT`, `V/S`, `G/S`, `SRS`, `FLARE`, `FINAL APP`; mode vừa đổi có khung trắng 10 giây. Lúc cất cánh FMA giữ như cũ, chưa có `SRS` và `RWY`.
- **Hạ độ cao:** độ dốc tính cả gió xuôi. Nhanh quá mục tiêu thì hạ thoải lại, chấp nhận cao hơn hồ sơ; cao quá nhiều thì hiện `MORE DRAG`, nhắc mở phanh gió.
- **Bay chờ** (`src/sim/hold.js`, phím 0 hoặc bản đồ): rẽ phải, chặng 1 phút, trên 14.000 ft là 1,5 phút; tốc độ green dot trong giới hạn ICAO. Phím 0 chờ tại điểm kế tiếp nếu còn dưới 25 dặm, không thì chờ tại chỗ. Cần cao trên 1.500 ft.
- **Bay lại** (Home, nút TOGA, hoặc đẩy hết ga khi đang tiếp cận): autopilot vẫn bật, giữ hướng đường băng, tăng tốc ở 1.500 ft, lên 3.000 ft rồi tự vòng về đúng kiểu tiếp cận cũ. Không có bay lại sau khi đã hạ cánh hẳn.
- **Không ILS là RNP bằng GPS** (phím 9, menu hoặc bản đồ): `FINAL APP` tới 400 ft trên mặt sân thì autopilot ngắt, người chơi hạ cánh bằng tay. Đầu băng ghi `ils: false` trong hồ sơ sân bay thì chỉ có RNP. Không làm tiếp cận VOR.
- **Chưa ổn định thì chỉ cảnh báo** ở 1.000 và 500 ft, có nêu lý do; autopilot không tự bay lại, bỏ qua thì vẫn có thể chạy quá đường băng. Bay tay thì không xét.
- **Chỉ người chơi** quyết định bay chờ và bay lại; ATC trả lời và cấp phép lại. ATC tự ra lệnh thì để giai đoạn 7.
- **Vòng vào trục:** autopilot vòng rộng hơn khi còn cao hoặc cắt trục ở góc lớn, và vòng lại nếu vào quá sát. Áp dụng cho cả Tân Sơn Nhất.
- **Kiểm thử:** `npm test` chạy bản rút gọn của các tổ hợp gió, khối lượng, vị trí. Đặt biến môi trường `FULL=1` để chạy đủ, `SHARD=i/n` để chia phần chạy song song.

## Việc để lại cho giai đoạn sau

- **Còn lại từ giai đoạn 2**
  - Nhiệt độ vẫn là một mức chung cho mọi nơi (`units.js`).
  - Lúc dựng cảnh sân bay đến, hình khựng khoảng 1 giây rồi thêm khoảng 1 giây lúc thay cảnh (đo ở x8, giữa đường).
  - Từ trên 20.000 ft mặt đất khá nhòa và ngả xanh: ảnh nền chỉ khoảng 490 m mỗi điểm ảnh, và sương dùng chung công thức với Tân Sơn Nhất.
  - Đà Nẵng: ngưỡng dời để bằng 0 vì OSM và OurAirports lệch nhau 150 đến 300 m; độ cao sân 10 m theo OurAirports, có nơi dẫn AIP ghi 9 m. Chưa có đài chỉ huy vì OSM không có vị trí. ILS, đèn, chiều cao nhà ga là mô phỏng.
  - Từ 20 dặm cuối tới lúc dừng trên đường băng luôn chạy x1, mất khoảng 6,5 phút. Leo dưới 10.000 ft cũng chưa tua được, khoảng 5 phút.
- **Còn lại từ giai đoạn 3**
  - Mô phỏng, không có nguồn: điểm chờ mà OSM không ghi (đặt cách tim băng 90 m), đường đẩy lùi, mã squawk, lời thoại ATC. Dải hở trước nhà ga T2 trong OSM được coi là mặt cứng.
  - Chưa có đèn dẫn đỗ, người đánh tín hiệu, xe nạp nhiên liệu, cửa và ống lồng chuyển động.
  - Trần 3D chỉ có các công tắc dùng trong quy trình; các ô khác (chống băng, điều hòa) là hình.
  - Tay cầm chưa có nút riêng cho ATC, xác nhận và bảng công tắc.
  - Mới thử cảm ứng bằng cỡ màn hình giả lập, chưa thử trên điện thoại thật. Chưa nghe kiểm tra âm thanh APU và nổ máy.
- **Còn lại từ giai đoạn 4**
  - Độ cao bay lại 3.000 ft và vòng chờ chưa xét núi, nhất là ở Đà Nẵng: kiểm lại khi có địa hình (giai đoạn 5).
  - Chưa có SID, STAR và giới hạn độ cao tại điểm (`ALT CST`) vì chưa có nguồn.
  - Mô phỏng, không có nguồn: đường RNP, độ cao tối thiểu 400 ft, độ cao bay lại, vị trí và hướng vòng chờ.
  - Tay cầm chưa có nút cho bay chờ và đổi ILS/RNP; bay lại thì đẩy hết ga.
  - Cảm ứng mới thử bằng cỡ màn hình giả lập.
- **Giai đoạn 5**
  - Mặt đất đang phẳng ở y = 0. Vật lý đã hỏi `env.ground(x, z)`, nhưng khói, tâm bóng rộng, độ cao tối thiểu của camera và các lớp vẽ mặt đất vẫn coi là 0.
  - Khi gốc chuyển sang sân bay có độ cao khác (cách 50 km), độ cao so với mặt đất nhảy một bậc bằng chênh lệch độ cao hai sân.
- **Trước giai đoạn 6**
  - Cảnh Tân Sơn Nhất nặng khoảng 13 MB. Hơn 20 sân bay như vậy là gần 300 MB: cần chốt cách giảm hoặc nơi đặt dữ liệu.
  - Mặt nạ bê tông và bản đồ đèn của sân bay phủ vùng 5,2 km quanh điểm quy chiếu.
- **Số liệu chưa có nguồn:** độ cao 10 m của Tân Sơn Nhất, vị trí LANHI, SAPEN và đài VOR TSN. Giữ từ bản đầu tiên, chưa đối chiếu.
