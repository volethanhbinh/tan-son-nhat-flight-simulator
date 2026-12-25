# Lộ trình: từ một sân bay ra mạng bay Việt Nam

Mục tiêu: bay từ bến đỗ tới bến đỗ giữa các sân bay Việt Nam, theo quy trình hàng không dân dụng, để autopilot có việc làm.

| # | Giai đoạn | Trạng thái |
|---|---|---|
| 1 | Nền móng nhiều sân bay, Tân Sơn Nhất giữ nguyên trải nghiệm | Xong |
| 2 | Thêm Đà Nẵng, chặng SGN-DAD, lộ trình bay, tua nhanh thời gian | Xong |
| 3 | Quy trình đầy đủ: kế hoạch bay, checklist, nổ máy, đẩy lùi, lăn, cất cánh, bay đường dài, tiếp cận, vào bến, tắt máy, ATC từng chặng | Xong |
| 4 | Autopilot: quản lý độ cao và tốc độ, FMA, bay chờ, go-around, tiếp cận không ILS | Xong |
| 5 | Địa hình thật và Nội Bài | Xong |
| 5b | Mặt nước: hạ cánh trên sông, hồ, biển; hồ lớn cả nước | Xong |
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

### Địa hình và Nội Bài (giai đoạn 5)

- **Nguồn độ cao:** Copernicus DEM GLO-90. Lưới 100 m trong 102 x 102 km quanh sân bay (`public/data/<ICAO>/dem.binz`, khoảng 0,5 MB, hiện có VVDN và VVNB) và lưới khoảng 900 m cho cả nước (`public/data/VN/dem.binz`, 1,3 MB, chỉ tải khi bay chặng). Phải giữ nguyên văn câu ghi nguồn.
- **Một mặt đất cho mọi thứ:** `src/world/terrain.js` trả độ cao cho vật lý, cảnh báo, bản đồ và dựng cảnh; phần vẽ (`src/world/relief.js`) nội suy cùng lưới, cùng đường chéo.
- **Đường băng khớp mặt đất** bằng cách san khu sân bay về đúng độ cao sân (lề 350 m, chuyển dần trong 1,5 km). Đường băng phẳng, không có dốc dọc. Vùng bằng được làm mượt vì dữ liệu gốc gồm cả nhà và cây.
- **Tân Sơn Nhất giữ phẳng** trong 32 km, chuyển dần tới 44 km (kế hoạch ban đầu là 20 và 30 km, nới ra vì dữ liệu đường phố trải tới đó). Bay quanh sân thì không bật địa hình, dùng đúng đường vẽ cũ. `tests/sgn.test.js` so vết bay với bản ghi trước khi sửa.
- **Đâm núi:** xét vận tốc vuông góc với sườn dốc. Đất phẳng chạy đúng nhánh cũ.
- **Autopilot chỉ cảnh báo, không tự tránh núi.** Chủ dự án chọn như vậy. Cảnh báo nêu độ cao nên chọn; muốn qua núi thì người chơi tự đặt độ cao.
- **Cảnh báo địa hình** (`src/sim/taws.js`), kiểu EGPWS rút gọn: nhìn trước 62 giây (vàng) và 32 giây (đỏ), đất dâng nhanh, quá thấp khi chưa thả càng, chìm sau cất cánh. Chỉ hoạt động khi địa hình bật.
- **Địa hình trên ND:** nút TERR ON ND trong buồng lái (cạnh màn hình ND) hoặc phím 8, không có nút ở bảng autopilot 2D vì ND chỉ xem được trong buồng lái; tự bật khi có cảnh báo; vẽ lại mỗi giây.
- **Nội Bài:** băng mặc định 11R, bến nhà 42 (nhà ga T1). SGN-HAN đi qua BMT, PK, HUE, VIN, NAH ở FL320, DAD-HAN qua HUE, VIN, NAH: lộ trình mô phỏng, chưa đối chiếu đường bay chính thức.
- **Đường lăn:** cấm quay gập lại trong 45 m và tránh vào băng bằng nhánh chéo ngược chiều. Mọi đường lăn ở Tân Sơn Nhất và Đà Nẵng không đổi.
- **Hiệu năng:** mặt đất có đồi núi khoảng 9 đến 11 nghìn tam giác ở mức Thấp, 33 nghìn ở mức Cao. Shader mặt đất dùng tối đa 16 ảnh: thêm ảnh mới thì phải gộp.
- **Kiểm thử:** các test bay chặng và chuyến đầy đủ chạy trên địa hình thật (`tests/dem.js`) và hỏng nếu có cảnh báo nhầm. Test tiếp cận theo tổ hợp gió vẫn chạy trên đất phẳng.

### Mặt nước (sau giai đoạn 5)

- **Hạ cánh trên nước** (`src/sim/ditch.js`): nước nâng, hãm và làm chòng chành theo tốc độ, độ chúi, độ nghiêng; dừng lại thì nổi, ngập dần rồi chìm. Không cất cánh lại được từ mặt nước.
- **Mốc có nguồn:** US Airways 1549 (NTSB AAR-10/03), 125 kt, mũi ngóc 9,5 độ, chìm 12,5 ft/giây: hư hại nhưng nổi. Mọi ngưỡng khác là mô phỏng: chìm tới 2,5 m/giây còn nguyên, quá 6,5 m/giây thì vỡ (nới từ 2 và 5 vì người chơi thấy quá khó); thả càng, mũi dưới 1 độ, quá 185 kt hoặc đầu cánh cắm nước khi còn nhanh thì vỡ.
- **Đâu là nước** (`src/world/water.js`): quanh sân bay lấy đúng đa giác đang vẽ trong `city.binz`; nơi khác lấy 150 hồ từ 3 km² trở lên và mặt nạ biển cả nước (`public/data/VN/water.binz`, 0,56 MB). Vật lý chỉ hỏi mặt nước khi máy bay thấp hơn 16 m, nên vết bay ở Tân Sơn Nhất không đổi.
- **Dữ liệu hồ chỉ tải** khi bay chặng, ở sân có địa hình, hoặc khi ra xa sân bay hơn 18 km. Tân Sơn Nhất vẫn phẳng, nên hồ quanh đó nằm ngang mặt sân; bay chặng thì đúng mực nước thật.
- **Mặt nước phẳng:** `tools/build-dem.mjs` đưa mặt sông, hồ trong lưới độ cao về mực nước trơn. Vì vậy phải chạy `water:build` trước `dem:build`.
- **Thân chìm dưới nước** được che bằng một tấm chỉ ghi độ sâu quanh máy bay (`src/gfx/wake.js`), không đổi cách vẽ sông.
- **Nút DITCHING** ở trần buồng lái hoặc phím 7, dùng được ở mọi bài: nước vào chậm hơn, tắt cảnh báo địa hình và cảnh báo càng.
- **Trợ lái đáp nước** đi kèm DITCHING, là phần của trò chơi, A320 thật không có. Dưới 100 ft, càng thu: phím ↑ ↓ chọn tốc độ chìm nên kéo quá tay không vọt lên lại, buông phím thì cánh tự về ngang, ga tự động đóng từ 70 ft. Đẩy ga lên cao là hết trợ lái để bay lại. Không bật DITCHING thì cần lái như cũ, dành cho ai muốn tự đáp.
- **Bài tập** bắt đầu với cánh tà nấc 3 và ga tự động ở khoảng 145 kt, mũi đã quay bù gió để không trôi khỏi lòng sông. Trên cảm ứng DITCHING bật sẵn.
- **Bài "Hạ cánh trên nước"**: chỗ đáp ghi ở `ditch` trong hồ sơ sân bay; không có thì không hiện bài. Chấm điểm riêng, không tính vào kỷ lục hạ cánh.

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
  - Độ cao bay lại 3.000 ft và vòng chờ vẫn chưa xét núi (xem giai đoạn 5).
  - Chưa có SID, STAR và giới hạn độ cao tại điểm (`ALT CST`) vì chưa có nguồn.
  - Mô phỏng, không có nguồn: đường RNP, độ cao tối thiểu 400 ft, độ cao bay lại, vị trí và hướng vòng chờ.
  - Tay cầm chưa có nút cho bay chờ và đổi ILS/RNP; bay lại thì đẩy hết ga.
  - Cảm ứng mới thử bằng cỡ màn hình giả lập.
- **Còn lại từ giai đoạn 5**
  - Đà Nẵng từ hướng Sài Gòn vào 17L, 17R: autopilot bay theo lộ trình chỉ cách núi khoảng 80 đến 130 ft. Có báo vàng trước khoảng 60 giây và báo đỏ trước khoảng 30 giây; người chơi phải tự đặt độ cao. 35L, 35R cách núi khoảng 800 ft, có thể có báo vàng.
  - Bay lại ở Đà Nẵng 17L, 17R rồi vòng phải: ước tính thấp hơn đỉnh núi, chưa bay thử. Vòng chờ gần núi cũng chưa kiểm.
  - Chưa thử trên điện thoại thật và máy yếu thật. Mới đo trên một máy có card rời, mức Thấp và cỡ màn hình giả lập.
  - Chưa nghe kiểm tra giọng cảnh báo địa hình.
  - Tay cầm chưa có nút bật tắt địa hình ND. Trên cảm ứng thì chạm nút TERR ON ND trong buồng lái; chưa thử trên điện thoại thật.
  - Lưới 100 m làm thấp các đỉnh nhọn: 99 đỉnh quanh hai sân lệch dưới 5% so với dữ liệu gốc, trừ một đỉnh 346 m gần Nội Bài lệch 5,6%.
  - Nội Bài: ILS, đèn, ngưỡng dời, chiều cao nhà ga là mô phỏng. Chỉ các bến có số của T1, T2 đã kiểm đường lăn; vài bến không số thì không tìm được đường hoặc quá ngắn để đẩy lùi.
  - Cầu và đường trên cao vẫn nằm sát mặt đất.
- **Còn lại từ phần mặt nước**
  - Sông ở xa ba sân bay (như sông Tiền, sông Hậu) chưa có: hạ xuống đó vẫn tính là đất. Bờ biển ở xa sân bay chỉ chính xác khoảng 370 m.
  - Cầu, tàu thuyền không cản máy bay. Chưa có dòng chảy, sóng lớn, sơ tán hành khách.
  - Máy bay vỡ trên nước thì chỉ thấy cột nước, chưa có mảnh vỡ.
  - Chưa nghe kiểm tra tiếng nước. Chưa thử trên điện thoại và máy yếu thật. Trên cảm ứng, ngoài bài tập thì phải vào buồng lái bấm nút DITCHING; tay cầm chưa có nút riêng.
- **Trước giai đoạn 6**
  - Cảnh Tân Sơn Nhất nặng khoảng 13 MB. Hơn 20 sân bay như vậy là gần 300 MB: cần chốt cách giảm hoặc nơi đặt dữ liệu.
  - Mặt nạ bê tông và bản đồ đèn của sân bay phủ vùng 5,2 km quanh điểm quy chiếu.
- **Số liệu chưa có nguồn:** độ cao 10 m của Tân Sơn Nhất, vị trí LANHI, SAPEN và đài VOR TSN. Giữ từ bản đầu tiên, chưa đối chiếu.
