import { LIVERIES } from '../aircraft/livery.js';

/** Đánh vần từng ký tự số/mã đường băng cho giọng đọc radio tiếng Anh. */
export const spell = (s) =>
  String(s)
    .split('')
    .map(
      (c) =>
        ({
          0: 'zero',
          1: 'one',
          2: 'two',
          3: 'three',
          4: 'four',
          5: 'five',
          6: 'six',
          7: 'seven',
          8: 'eight',
          9: 'niner',
          L: 'left',
          R: 'right',
        })[c] || c,
    )
    .join(' ');

/** Tạo câu thoại radio tiếng Anh và phụ đề tiếng Việt cho ATC theo màu sơn đang chọn. */
export function buildAtc({ livery, mission, runway, wdir, wind }) {
  const liv = LIVERIES[livery] || LIVERIES.hcmut,
    ws = Math.round(wind),
    wd = String(Math.round(wdir / 10) * 10).padStart(3, '0'),
    wt = `wind ${spell(wd)} degrees, ${spell(ws)} knots`,
    vn = `gió ${wd} độ, ${ws} kt`,
    cs = liv.callsignSpeech,
    csVi = liv.callsign;
  if (mission === 'takeoff' || mission === 'route')
    return {
      en: `${cs}, ${wt}, runway ${spell(runway)}, cleared for takeoff.`,
      vi: `${csVi}, ${vn}, đường băng ${runway}, được phép cất cánh.`,
    };
  if (mission === 'taxi')
    return {
      en: `${cs}, pushback approved, runway ${spell(runway)}.`,
      vi: `${csVi}, được phép đẩy lùi, dùng đường băng ${runway}.`,
    };
  if (mission !== 'free')
    return {
      en: `${cs}, ${wt}, runway ${spell(runway)}, cleared to land.`,
      vi: `${csVi}, ${vn}, đường băng ${runway}, được phép hạ cánh.`,
    };
  return {
    en: `${cs}, radar contact, proceed as requested.`,
    vi: `${csVi}, đã thấy trên radar, bay theo yêu cầu.`,
  };
}
