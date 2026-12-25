# Giấy phép dữ liệu / Data licences

Các file trong thư mục này **không** theo giấy phép MIT của mã nguồn.
The files in this folder are **not** covered by the MIT licence of the source code.

Mỗi sân bay có một thư mục con theo mã ICAO (`VVTS/` là Tân Sơn Nhất, `VVDN/` là Đà Nẵng, `VVNB/` là Nội Bài), các file bên trong cùng tên và cùng giấy phép như dưới đây.
Each airport has its own subfolder named by ICAO code (`VVTS/` is Tan Son Nhat, `VVDN/` is Da Nang, `VVNB/` is Noi Bai); the licences below apply to the files of the same name in every subfolder.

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

## `VN/water.binz`

Hồ lớn cả nước: cơ sở dữ liệu phái sinh từ OpenStreetMap, theo **Open Database License (ODbL) 1.0**, © OpenStreetMap contributors. Đã chỉnh: chỉ giữ hồ từ 3 km² trở lên, bớt điểm. Mực nước hồ và mặt nạ biển tính từ Copernicus DEM GLO-90, theo điều kiện và câu ghi nguồn ở mục `dem.binz` dưới đây. Tạo bằng `tools/fetch-water.mjs` và `tools/build-water.mjs`.
Large lakes of the whole country: a derivative database of OpenStreetMap under the ODbL 1.0, © OpenStreetMap contributors (lakes of 3 km² or more, simplified). Lake levels and the sea mask are derived from Copernicus DEM GLO-90, under the notice and terms given for `dem.binz` below.

## `dem.binz`

Độ cao mặt đất, từ Copernicus DEM GLO-90. Dữ liệu đã được chỉnh sửa, nên phải ghi nguyên văn câu sau khi phân phối:
Ground elevation from Copernicus DEM GLO-90. The data have been modified, so this notice must accompany any distribution:

> produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved

The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-90.

Đã chỉnh: lấy mẫu lại (100 m quanh sân bay, 1/120 độ cho cả nước), làm mượt vùng bằng phẳng để bỏ gồ ghề do nhà và cây, san phẳng khu sân bay về độ cao sân. Tạo bằng `tools/fetch-dem.mjs` và `tools/build-dem.mjs`. Điều kiện sử dụng kèm theo dữ liệu này cũng áp dụng cho người nhận lại.
Changes: resampled (100 m around airports, 1/120 degree for the whole country), flat areas smoothed, airport grounds levelled. The same terms of use apply to anyone who receives these files.

- https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM
