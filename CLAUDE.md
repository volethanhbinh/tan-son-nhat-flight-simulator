# Hướng dẫn làm việc

Game mô phỏng lái A320 trên trình duyệt (Three.js, Vite, JavaScript thuần). Đang mở rộng từ một sân bay ra nhiều sân bay **trong phạm vi Việt Nam**.
Trạng thái và các quyết định đã chốt: [docs/ROADMAP.md](docs/ROADMAP.md). Mỗi giai đoạn làm trong một phiên.

## Lệnh

- `npm run dev`: chạy game. `?airport=ZZZZ` mở sân bay giả để thử (chỉ ở bản dev).
- `npm test`: chạy mọi test, phải đạt sau từng bước sửa. Biến môi trường `FULL=1` chạy đủ tổ hợp gió, khối lượng, vị trí; `SHARD=0/4` chia phần để chạy song song.
- `npm run build`, `npm run preview`: bản phát hành.
- `npm run data:country`: tải lại ảnh nền cả nước (`public/data/VN/sat.jpg`).
- `npm run data:fetch -- VVTS`, `npm run data:build -- VVTS`: tải và đóng gói cảnh của một sân bay. Không cần cho việc sửa code.
- `npm run dem:fetch`, `npm run dem:build`: độ cao mặt đất cả nước; thêm `-- VVDN` cho lưới mịn quanh một sân bay (sau `data:build` và `water:build`).
- `npm run water:fetch`, `npm run water:build`: hồ lớn và viền biển cả nước. Đổi dữ liệu này thì chạy lại `dem:build`.

## Quy ước tọa độ

- Mét. +X đông, +Y lên, **-Z bắc thật**. Hướng: 0 là bắc, tăng theo chiều kim đồng hồ.
- `GeoFrame` (`src/world/geo.js`) đổi lat/lon sang x, z quanh một gốc. Mỗi sân bay có phép chiếu riêng quanh điểm quy chiếu của nó.
- y = 0 là mặt sân của gốc hiện hành. Độ cao MSL = y + `space.frame.elev`. Trong vật lý dùng `env.elev` và `env.ground(x, z)`, không giả định mặt đất ở y = 0. Ngoài vật lý thì hỏi `game.terrain.heightAt(x, z)` hoặc `world.groundAt`; mặt nước thì hỏi `game.water.at(x, z)` (null là đất); lúc dựng cảnh dùng `world.yAt` (hệ riêng của sân bay, có thể null khi sân phẳng).
- `Space` tự dời gốc khi bay xa. Tọa độ x, z **chỉ đúng với gốc hiện hành**: nơi nào giữ lại x, z qua nhiều khung hình phải xử lý trong `Game.onShift`.
  - Điểm địa lý (điểm đến, vệt bay): `shift.point(p)`. Vật quanh máy bay (khói, camera): `shift.move(p)`.
- Đường băng, đài, điểm mốc của `Airport` được cập nhật tại chỗ khi dời gốc: giữ tham chiếu, đừng sao chép.
- Dữ liệu cảnh (`public/data/<ICAO>/`) theo hệ riêng của sân bay; khi dùng phải trừ `airport.off`. Trong shader dùng `lXZ` thay cho `vWPos.xz` để lấy tọa độ dán ảnh.

## Thêm một sân bay

Chỉ thêm dữ liệu, không sửa code lõi:
1. Thêm hồ sơ vào `src/data/airports.json` (kèm `sources` và `simulated`).
2. Thêm vùng tải vào `tools/areas.json` (ven biển thì thêm `coast`), chạy hai lệnh `data:*`, có `public/data/<ICAO>/`. Có đồi núi quanh sân thì chạy thêm hai lệnh `dem:*` và đặt `scenery.dem: true`.
3. Thêm lộ trình tới các sân bay khác vào `src/data/routes.json`; không có thì bay thẳng.
4. `npm test` kiểm tra hồ sơ. Nếu phải sửa code lõi mới chạy được thì đó là lỗi của phần lõi.

## Quy tắc

- Giao diện và chú thích code bằng tiếng Việt. Commit message bằng tiếng Anh.
- Không commit hay push khi chủ dự án chưa đồng ý.
- Tân Sơn Nhất phải giữ nguyên trải nghiệm: không đổi vật lý, hình ảnh, số liệu nếu không được yêu cầu.
- Chỉ dùng dữ liệu có giấy phép cho phép phân phối lại, ghi nguồn trong hồ sơ sân bay và `public/data/LICENSE.md`.
- Không bịa số liệu sân bay. Số nào không có nguồn thì ghi vào `simulated`.
- `src/sim/` không phụ thuộc đồ họa và phải chạy được trong Node.
- Quy trình chuyến đầy đủ nằm trong bảng `PHASES` của `src/game/flow.js`; thêm bước thì sửa bảng đó. Hệ thống máy bay chỉ có khi `ac.sys` tồn tại, các bài khác không được phụ thuộc vào nó.
- Autopilot không tự tránh núi, chỉ cảnh báo (`src/sim/taws.js`). Shader mặt đất đã dùng đủ 16 ảnh, thêm ảnh thì phải gộp.
- Mã shader không được nhúng số liệu riêng của sân bay (các sân bay dùng chung chương trình shader): truyền qua uniform.
- Báo thật những gì chưa làm hoặc chưa kiểm tra được.
