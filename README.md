# Tân Sơn Nhất Flight Simulator

Game mô phỏng lái Airbus A320 giữa Tân Sơn Nhất (VVTS/SGN), Đà Nẵng (VVDN/DAD) và Nội Bài (VVNB/HAN), chạy thẳng trên trình duyệt bằng WebGL 2.
Bay trọn chặng theo lộ trình bằng autopilot, có tua nhanh (phím X). Các sân bay khác trong Việt Nam sẽ thêm dần, xem [docs/ROADMAP.md](docs/ROADMAP.md).

## Có gì trong game

- **Bản đồ thật**: hai đường băng 07L/25R và 07R/25L, đường lăn, bến đỗ, ống lồng, nhà ga T1/T2/T3, đài chỉ huy, sông Sài Gòn, đường phố và khoảng 78.000 tòa nhà lấy từ OpenStreetMap, phủ ảnh vệ tinh Sentinel-2. Chỗ bản đồ chưa vẽ nhà thì game tự lấp bằng nhà phố. Landmark 81 và Bitexco dựng riêng.
- **Mô hình bay**: 6 bậc tự do, luật điều khiển fly-by-wire (tự giữ quỹ đạo, chống thất tốc, giới hạn nghiêng), động cơ tăng tốc có trễ, hiệu ứng mặt đất, giảm xóc càng, phanh, đảo chiều lực đẩy, gió và nhiễu động.
- **Autopilot**: giữ tốc độ, hướng, độ cao, V/S, bắt ILS và tự hạ cánh. Bay chặng thì tự leo, bay bằng, hạ độ cao theo lộ trình. Có bay chờ, bay lại (TOGA) và tiếp cận RNP bằng GPS; mode hiện trên FMA.
- **Buồng lái 3D**: PFD, ND, ECAM, FCU hoạt động, bấm và lăn chuột trực tiếp lên núm.
- **Địa hình thật**: đồi núi quanh Đà Nẵng, Nội Bài và dọc đường bay từ dữ liệu Copernicus DEM, có va chạm, cảnh báo địa hình bằng giọng nói và địa hình trên màn hình ND.
- **Hạ cánh trên nước**: đáp khẩn cấp xuống sông, biển hoặc 150 hồ lớn cả nước; máy bay nổi, hư hại hay vỡ tùy cách đáp.
- **Chuyến đầy đủ giữa ba sân bay, mọi chiều**: từ máy bay nguội tại bến tới tắt máy ở bến đến, gồm kế hoạch bay và nhiên liệu, APU, nổ máy, đẩy lùi, lăn theo vạch xanh, ATC và checklist từng pha. Có chế độ Hướng dẫn và Thực tế.
- **Sáu bài bay nhanh**: cất cánh, hạ cánh, từ bến đỗ, bay chặng, ngắm Sài Gòn, thử thách đêm mưa. Có huấn luyện viên nhắc từng bước và chấm điểm hạ cánh.
- **Xem lại hạ cánh**: phát lại từ 20 giây trước đến 14 giây sau khi chạm đất với nhiều góc máy, quay chậm, tua, và ảnh khoe điểm để tải về hoặc chia sẻ.
- **Bản đồ**: mini map ở góc màn hình; mở lớn bằng `Tab` để kéo, phóng to, chọn điểm đến cho autopilot tự bay tới hoặc ra điểm đón ILS.
- Giờ trong ngày, bốn kiểu thời tiết, mây thể tích, gió tùy chỉnh. Chơi được bằng bàn phím, chuột, tay cầm, cảm ứng.

## Chạy trên máy

Cần Node.js 20.19 trở lên.

```bash
npm install
npm run dev
```

Mở địa chỉ hiện ra trong cửa sổ lệnh. `npm test` chạy bộ kiểm tra mô hình bay, `npm run build` tạo bản phát hành trong `dist/`.

## Điều khiển chính

| Phím | Chức năng |
| --- | --- |
| ↑ ↓ ← → | Cần lái (↓ là ngóc mũi) |
| W / S | Tăng / giảm ga |
| A / D | Bàn đạp, bánh mũi |
| G, F / V | Càng, thả / thu cánh tà |
| Space, R | Phanh, đảo chiều lực đẩy |
| Z, T, I | Autopilot, ga tự động, bắt ILS hoặc RNP |
| Home | Ga tối đa; đang tiếp cận thì là TOGA, bay lại |
| 7 | DITCHING: đóng van dưới bụng trước khi đáp xuống nước, kèm trợ lái khi sát mặt nước |
| 8 | Bật tắt địa hình trên màn hình ND |
| 9, 0 | Đổi ILS / RNP; vào / thoát vòng chờ |
| 1 đến 5, C | Góc nhìn |
| Q, E, Y | Chuyến đầy đủ: gọi ATC, xác nhận checklist, bảng công tắc |
| Tab | Mở / đóng bản đồ |
| Esc | Tạm dừng |

Danh sách đầy đủ có trong game, mục "Phím điều khiển".

## Cấu trúc mã

- `src/sim/`: vật lý, fly-by-wire, autopilot (không phụ thuộc đồ họa, có test)
- `src/world/`: hệ tọa độ, mặt đất, thành phố, sân bay
- `src/data/routes.json`, `navaids.json`: lộ trình giữa các sân bay và đài dẫn đường ([OurAirports](https://ourairports.com/data/), phạm vi công cộng)
- `src/data/airports.json`: hồ sơ các sân bay (đường băng, đài, điểm mốc, nguồn dữ liệu, phần mô phỏng)
- `src/aircraft/`: mô hình A320, buồng lái, màn hình
- `src/gfx/`: khí quyển, mây, hậu kỳ, hạt
- `src/game/`, `src/ui/`, `src/audio/`: luật chơi, giao diện, âm thanh
- `tools/`: tải và đóng gói lại dữ liệu bản đồ (`npm run data:fetch -- VVTS`, `npm run data:build -- VVTS`). Chỉ cần khi muốn cập nhật bản đồ, dữ liệu đã đóng gói nằm sẵn trong `public/data/<mã ICAO>/`.

## Giấy phép

Mã nguồn theo giấy phép [MIT](LICENSE). Dữ liệu và phông chữ có giấy phép riêng:

- `city.binz` và `airport.json` trong `public/data/<mã ICAO>/`: bản đồ © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), giấy phép ODbL 1.0.
- `sat_near.jpg` và `sat_far.jpg` trong `public/data/<mã ICAO>/`, `public/data/VN/sat.jpg`: [Sentinel-2 cloudless](https://s2maps.eu) by [EOX IT Services GmbH](https://eox.at) (Contains modified Copernicus Sentinel data 2016 & 2017), CC BY 4.0.
- `dem.binz` trong `public/data/<mã ICAO>/` và `public/data/VN/`: độ cao mặt đất, produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
- Phông chữ Be Vietnam Pro và B612 Mono: SIL Open Font License 1.1.

Chi tiết về dữ liệu nằm ở [public/data/LICENSE.md](public/data/LICENSE.md). Dòng ghi nguồn ở cuối màn hình chính là điều kiện của giấy phép dữ liệu, hãy giữ lại khi phát hành.

Giấy phép mã không bao gồm quyền đối với nhãn hiệu của bên thứ ba. Các hãng bay trong game là hư cấu. Game không liên quan tới Airbus, Microsoft hay hãng hàng không nào và không dùng để huấn luyện bay thật.
