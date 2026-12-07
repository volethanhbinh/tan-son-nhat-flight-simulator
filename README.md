# Tân Sơn Nhất Flight Simulator

Game mô phỏng lái Airbus A320 tại sân bay Tân Sơn Nhất (VVTS/SGN), chạy thẳng trên trình duyệt bằng WebGL 2.
Một sân bay, một máy bay.

## Có gì trong game

- **Bản đồ thật**: hai đường băng 07L/25R và 07R/25L, đường lăn, bến đỗ, ống lồng, nhà ga T1/T2/T3, đài chỉ huy, sông Sài Gòn, đường phố và khoảng 78.000 tòa nhà lấy từ OpenStreetMap, phủ ảnh vệ tinh Sentinel-2. Chỗ bản đồ chưa vẽ nhà thì game tự lấp bằng nhà phố. Landmark 81 và Bitexco dựng riêng.
- **Mô hình bay**: 6 bậc tự do, luật điều khiển fly-by-wire (tự giữ quỹ đạo, chống thất tốc, giới hạn nghiêng), động cơ tăng tốc có trễ, hiệu ứng mặt đất, giảm xóc càng, phanh, đảo chiều lực đẩy, gió và nhiễu động.
- **Autopilot**: giữ tốc độ, hướng, độ cao, V/S, bắt ILS và tự hạ cánh.
- **Buồng lái 3D**: PFD, ND, ECAM, FCU hoạt động, bấm và lăn chuột trực tiếp lên núm.
- **Năm bài bay**: cất cánh, hạ cánh, từ bến đỗ, ngắm Sài Gòn, thử thách đêm mưa. Có huấn luyện viên nhắc từng bước và chấm điểm hạ cánh.
- **Xem lại hạ cánh**: phát lại từ 20 giây trước đến 14 giây sau khi chạm đất với nhiều góc máy, quay chậm, tua, và ảnh khoe điểm để tải về hoặc chia sẻ.
- Giờ trong ngày, bốn kiểu thời tiết, mây thể tích, gió tùy chỉnh. Chơi được bằng bàn phím, chuột, tay cầm, cảm ứng.

## Chạy trên máy

Cần Node.js 20.19 trở lên.

```bash
npm install
npm run dev
```

Mở địa chỉ hiện ra trong cửa sổ lệnh. `npm test` chạy bộ kiểm tra mô hình bay, `npm run build` tạo bản phát hành trong `dist/`.

## Đưa lên Render

1. Đẩy thư mục này lên một kho GitHub (hoặc GitLab, Bitbucket).
2. Vào Render, chọn **New > Blueprint**, chọn kho vừa tạo. Render đọc `render.yaml` và tự cấu hình.
3. Bấm **Apply**. Build xong sẽ có địa chỉ dạng `https://….onrender.com` để gửi cho người khác chơi.

Nếu muốn tự tay cấu hình: **New > Static Site**, Build Command là `npm ci && npm run build`, Publish Directory là `dist`.

Mỗi người chơi tải khoảng 14 MB ở lần đầu, nên để ý băng thông của gói Render nếu có nhiều người vào.

## Điều khiển chính

| Phím | Chức năng |
| --- | --- |
| ↑ ↓ ← → | Cần lái (↓ là ngóc mũi) |
| W / S | Tăng / giảm ga |
| A / D | Bàn đạp, bánh mũi |
| G, F / V | Càng, thả / thu cánh tà |
| Space, R | Phanh, đảo chiều lực đẩy |
| Z, T, I | Autopilot, ga tự động, bắt ILS |
| 1 đến 5, C | Góc nhìn |
| Esc | Tạm dừng |

Danh sách đầy đủ có trong game, mục "Phím điều khiển".

## Cấu trúc mã

- `src/sim/`: vật lý, fly-by-wire, autopilot (không phụ thuộc đồ họa, có test)
- `src/world/`: mặt đất, thành phố, sân bay
- `src/aircraft/`: mô hình A320, buồng lái, màn hình
- `src/gfx/`: khí quyển, mây, hậu kỳ, hạt
- `src/game/`, `src/ui/`, `src/audio/`: luật chơi, giao diện, âm thanh
- `tools/`: tải và đóng gói lại dữ liệu bản đồ (`npm run data:fetch`, `npm run data:build`). Chỉ cần khi muốn cập nhật bản đồ, dữ liệu đã đóng gói nằm sẵn trong `public/data/`.

## Giấy phép

Mã nguồn theo giấy phép [MIT](LICENSE). Dữ liệu và phông chữ có giấy phép riêng:

- `public/data/city.binz` và `public/data/airport.json`: bản đồ © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), giấy phép ODbL 1.0.
- `public/data/sat_near.jpg` và `public/data/sat_far.jpg`: [Sentinel-2 cloudless](https://s2maps.eu) by [EOX IT Services GmbH](https://eox.at) (Contains modified Copernicus Sentinel data 2016 & 2017), CC BY 4.0.
- Phông chữ Be Vietnam Pro và B612 Mono: SIL Open Font License 1.1.

Chi tiết về dữ liệu nằm ở [public/data/LICENSE.md](public/data/LICENSE.md). Dòng ghi nguồn ở cuối màn hình chính là điều kiện của giấy phép dữ liệu, hãy giữ lại khi phát hành.

Giấy phép mã không bao gồm quyền đối với nhãn hiệu của bên thứ ba. Các hãng bay trong game là hư cấu. Game không liên quan tới Airbus, Microsoft hay hãng hàng không nào và không dùng để huấn luyện bay thật.
