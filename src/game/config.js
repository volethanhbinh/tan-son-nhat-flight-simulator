export const WEATHER = {
  clear: {
    label: 'Quang đãng',
    cov: 0.14,
    haze: 1.5,
    fog: 0,
    dens: 1,
    gray: 0,
    wet: 0,
    cirrus: 0.5,
    base: 1250,
    top: 2600,
    turb: 0.07,
    rain: 0,
  },
  scattered: {
    label: 'Mây rải rác',
    cov: 0.36,
    haze: 2,
    fog: 0,
    dens: 1,
    gray: 0,
    wet: 0,
    cirrus: 0.6,
    base: 1100,
    top: 2700,
    turb: 0.15,
    rain: 0,
  },
  cloudy: {
    label: 'Nhiều mây',
    cov: 0.68,
    haze: 3,
    fog: 0.01,
    dens: 1,
    gray: 0.3,
    wet: 0,
    cirrus: 0.3,
    base: 900,
    top: 2700,
    turb: 0.24,
    rain: 0,
  },
  storm: {
    label: 'Mưa giông',
    cov: 0.97,
    haze: 4.5,
    fog: 0.26,
    dens: 1.3,
    gray: 0.85,
    wet: 1,
    cirrus: 0,
    base: 560,
    top: 3000,
    turb: 0.42,
    rain: 1,
  },
};

export const MISSIONS = [
  { id: 'takeoff', name: 'Cất cánh', desc: 'Đứng đầu đường băng, động cơ đã nổ. Có huấn luyện viên kèm từng bước.' },
  { id: 'landing', name: 'Hạ cánh', desc: 'Cách đường băng 8 dặm, tự tay đưa máy bay xuống rồi nhận điểm.' },
  { id: 'taxi', name: 'Từ bến đỗ', desc: 'Đẩy lùi khỏi nhà ga, lăn ra đường băng rồi cất cánh.' },
  { id: 'route' }, // bay chặng, tên theo sân bay đến
  { id: 'full' }, // từ bến tới bến, đủ quy trình
  { id: 'free' }, // tên và mô tả lấy từ hồ sơ sân bay (scenic)
  { id: 'ditch' }, // hạ cánh trên nước, chỗ đáp lấy từ hồ sơ sân bay
  {
    id: 'storm',
    name: 'Thử thách đêm mưa',
    desc: 'Hạ cánh ban đêm, mưa giông, gió ngang 20 kt giật.',
    set: { weather: 'storm', hour: 20.5, wind: 20, wdir: 320 },
  },
];

/** Các bài bay của một sân bay. dest: sân bay đến đang chọn, không có thì bỏ bài bay chặng. */
export const missionsAt = (site, dest) =>
  MISSIONS.filter((m) => (m.id === 'ditch' ? site.rec.ditch : !['route', 'full'].includes(m.id) || dest)).map((m) =>
    m.id === 'free'
      ? { ...m, name: site.scenic.name, desc: site.scenic.desc }
      : m.id === 'ditch'
        ? { ...m, name: 'Hạ cánh trên nước', desc: `Đáp khẩn cấp xuống ${site.rec.ditch.name}: thu càng, bụng chạm nước thật êm rồi nhận điểm.` }
      : m.id === 'route'
        ? {
            ...m,
            name: `Bay chặng ${site.iata} - ${dest.iata}`,
            desc: `Cất cánh từ ${site.name}, autopilot bay theo lộ trình tới ${dest.name} và tự hạ cánh. Có tua nhanh.`,
          }
        : m.id === 'full'
          ? {
              ...m,
              name: `Chuyến đầy đủ ${site.iata} - ${dest.iata}`,
              desc: `Từ bến tới bến: nổ máy, xin phép ATC, lăn, bay tới ${dest.name}, vào bến và tắt máy. Khoảng 25 phút khi có tua nhanh.`,
            }
          : m,
  );

/** Kiểu tiếp cận. */
export const APPROACHES = { ils: 'ILS', rnp: 'RNP (GPS)' };

/** Chế độ của chuyến đầy đủ. */
export const MODES = { guide: 'Hướng dẫn', real: 'Thực tế' };

export const KEYS = [
  [
    'Lái máy bay',
    [
      ['↑ / ↓', 'Chúi mũi / ngóc mũi'],
      ['← / →', 'Nghiêng trái / phải (trên đất: rẽ)'],
      ['A / D', 'Bàn đạp hướng, bánh mũi'],
      ['Shift', 'Giữ kèm để lái thật nhẹ'],
      ['W / S', 'Tăng / giảm ga'],
      ['Home / End', 'Ga tối đa / ga nhỏ nhất. Đang tiếp cận thì Home là TOGA: bay lại'],
    ],
  ],
  [
    'Hệ thống',
    [
      ['G', 'Thu / thả càng'],
      ['F / V', 'Thả / thu cánh tà một nấc'],
      ['K', 'Phanh gió'],
      ['J', 'Chờ sẵn cánh cản khi chạm đất'],
      ['Space', 'Phanh bánh (giữ)'],
      ['R', 'Đảo chiều lực đẩy (giữ, trên đất)'],
      ['N', 'Phanh tay'],
      ['O', 'Phanh tự động: LO, MED, MAX'],
      ['L', 'Đèn pha'],
      ['U', 'Xe đẩy lùi (tại bến đỗ)'],
    ],
  ],
  [
    'Tự động lái',
    [
      ['Z', 'Bật / tắt autopilot'],
      ['T', 'Bật / tắt ga tự động'],
      ['I', 'Bắt ILS hoặc RNP để tự tiếp cận'],
      ['7', 'DITCHING: đóng van dưới bụng trước khi đáp xuống nước'],
      ['8', 'Bật tắt địa hình trên màn hình ND (ở nơi có đồi núi)'],
      ['9', 'Đổi kiểu tiếp cận: ILS (tự hạ cánh) hoặc RNP (bay tới 400 ft)'],
      ['0', 'Vào / thoát vòng chờ'],
      ['X', 'Tua nhanh x2, x4, x8, x16 khi autopilot đang bay ổn định'],
    ],
  ],
  [
    'Chuyến đầy đủ',
    [
      ['Q', 'Gọi ATC, nhắc lại huấn lệnh'],
      ['E', 'Xác nhận checklist'],
      ['Y', 'Mở / đóng bảng công tắc'],
      ['U', 'Gọi xe đẩy lùi'],
    ],
  ],
  [
    'Góc nhìn',
    [
      ['1 đến 5', 'Buồng lái, đuổi theo, ghế khách, đài chỉ huy, bay qua'],
      ['C', 'Đổi góc nhìn'],
      ['Kéo chuột', 'Nhìn xung quanh'],
      ['Lăn chuột', 'Phóng to / chỉnh núm trong buồng lái'],
      ['Tab', 'Mở / đóng bản đồ'],
      ['H', 'Ẩn / hiện bảng thông số và mini map'],
      ['M', 'Tắt / bật tiếng'],
      ['Esc', 'Tạm dừng'],
    ],
  ],
  [
    'Xem lại hạ cánh',
    [
      ['Space', 'Phát / dừng hình'],
      ['← / →', 'Tua lùi / tới 2 giây'],
      ['1 đến 6', 'Chọn góc máy'],
      ['Esc', 'Thoát về bảng điểm'],
    ],
  ],
];

export const CAMERAS = { cockpit: 'Buồng lái', chase: 'Đuổi theo', wing: 'Ghế khách', tower: 'Đài chỉ huy', flyby: 'Bay qua' };
