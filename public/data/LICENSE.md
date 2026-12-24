# Giấy phép dữ liệu / Data licences

Các file trong thư mục này **không** theo giấy phép MIT của mã nguồn.
The files in this folder are **not** covered by the MIT licence of the source code.

Mỗi sân bay có một thư mục con theo mã ICAO (`VVTS/` là Tân Sơn Nhất, `VVDN/` là Đà Nẵng), các file bên trong cùng tên và cùng giấy phép như dưới đây.
Each airport has its own subfolder named by ICAO code (`VVTS/` is Tan Son Nhat, `VVDN/` is Da Nang); the licences below apply to the files of the same name in every subfolder.

## `city.binz`, `airport.json`

Cơ sở dữ liệu phái sinh từ OpenStreetMap, được cung cấp theo **Open Database License (ODbL) 1.0**.
© OpenStreetMap contributors.

Nếu bạn công khai sử dụng dữ liệu này hoặc bản chỉnh sửa của nó, bạn phải ghi nguồn và giữ nguyên giấy phép ODbL cho bản chỉnh sửa.
`city.binz` còn chứa nhà phố và cây xanh do `tools/build-data.mjs` sinh thêm dựa trên đường phố OpenStreetMap và ảnh vệ tinh bên dưới.

Derivative databases of OpenStreetMap, made available under the Open Database License (ODbL) 1.0.
They are produced by `tools/fetch-data.mjs` and `tools/build-data.mjs` in this repository.

- https://www.openstreetmap.org/copyright
- https://opendatacommons.org/licenses/odbl/1-0/

## `sat_near.jpg`, `sat_far.jpg`

Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017).
Giấy phép / Licence: **Creative Commons Attribution 4.0 International (CC BY 4.0)**.

Ảnh được cắt theo vùng quanh sân bay (`VVTS/`: TP.HCM), không chỉnh màu. / Cropped to the area around the airport (`VVTS/`: Ho Chi Minh City), colours unchanged.

`VN/sat.jpg` cùng nguồn và cùng giấy phép: ảnh cả nước thu nhỏ, tải bằng `tools/fetch-country.mjs`. / `VN/sat.jpg` has the same source and licence: a reduced image of the whole country.

- https://creativecommons.org/licenses/by/4.0/
