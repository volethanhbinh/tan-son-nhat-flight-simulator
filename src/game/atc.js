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
  if (mission === 'ditch')
    return {
      en: `${cs}, roger, ditching. Rescue services alerted, ${wt}.`,
      vi: `${csVi}, đã rõ bạn sẽ đáp xuống nước. Đội cứu hộ đã được báo, ${vn}.`,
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

// ---------- Liên lạc trong chuyến đầy đủ ----------
// Không nêu tần số, SID, STAR vì game chưa có nguồn được phép dùng. Mã squawk do game đặt.

const PHON = { A: 'alpha', B: 'bravo', C: 'charlie', D: 'delta', E: 'echo', F: 'foxtrot', G: 'golf', H: 'hotel', K: 'kilo', L: 'lima', M: 'mike', N: 'november', P: 'papa', S: 'sierra', T: 'tango', U: 'uniform', V: 'victor', W: 'whiskey', Y: 'yankee', Z: 'zulu' }; // prettier-ignore
/** Bỏ dấu tiếng Việt để giọng tiếng Anh đọc được tên riêng. */
export const ascii = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
const twy = (list) => list.map((n) => n.split('').map((c) => PHON[c] || spell(c)).join(' ')).join(', '); // prettier-ignore
const list = (l) => l.join(', ');

/** Đọc độ cao: từ 10.000 ft đọc theo mực bay. */
export const sayLevel = (ft) =>
  ft >= 10000
    ? { en: `flight level ${spell(String(Math.round(ft / 100)).padStart(3, '0'))}`, vi: `mực bay ${Math.round(ft / 100)}` }
    : {
        en: [Math.floor(ft / 1000) && `${spell(Math.floor(ft / 1000))} thousand`, Math.round((ft % 1000) / 100) && `${spell(Math.round((ft % 1000) / 100))} hundred`].filter(Boolean).join(' ') + ' feet', // prettier-ignore
        vi: `${ft.toLocaleString('vi-VN')} ft`,
      };

/**
 * Một lần liên lạc: { unit, ask, reply, back }, mỗi câu có en để đọc và vi để hiện chữ.
 * c: { livery, dep, arr (Airport), rwy, arrRwy, via, cruise, down, squawk, wdir, wind, taxi (tên đường lăn), short (băng phải dừng trước), cross, stand }
 */
export function radio(id, c) {
  const liv = LIVERIES[c.livery] || LIVERIES.hcmut,
    cs = liv.callsignSpeech,
    csVi = liv.callsign,
    dep = ascii(c.dep.name),
    arr = ascii(c.arr.name),
    wd = String(Math.round(c.wdir / 10) * 10).padStart(3, '0'),
    wEn = `wind ${spell(wd)} degrees, ${spell(Math.round(c.wind))} knots`,
    wVi = `gió ${wd} độ, ${Math.round(c.wind)} kt`,
    say = (en, vi) => ({ en, vi }),
    lv = sayLevel(c.cruise),
    dn = sayLevel(c.down),
    ground = say(`${dep} Ground`, `${c.dep.name} Mặt đất`),
    msg = (unit, ask, reply, back = reply) => ({
      unit: unit.vi,
      ask: say(`${unit.en}, ${cs}, ${ask.en}.`, `${csVi}, ${ask.vi}.`),
      reply: say(`${cs}, ${reply.en}.`, `${csVi}, ${reply.vi}.`),
      back: say(`${back.en}, ${cs}.`, `${back.vi}, ${csVi}.`),
    }),
    rw = `runway ${spell(c.rwy)}`,
    rwA = `runway ${spell(c.arrRwy)}`,
    via = c.via.length ? say(` via ${c.via.map(ascii).join(', ')}`, ` qua ${list(c.via)}`) : say(' direct', ' bay thẳng'),
    app = c.appr === 'RNP' ? say('R N P', 'RNP') : say('ILS', 'ILS'),
    route = (t) => (t.length ? say(` via ${twy(t)}`, ` theo ${list(t)}`) : say('', ''));
  switch (id) {
    case 'ifr':
      return msg(
        ground,
        say(`request clearance to ${arr}`, `xin huấn lệnh bay tới ${c.arr.name}`),
        say(`cleared to ${arr}${via.en}, ${lv.en}, departure ${rw}, squawk ${spell(c.squawk)}`, `được phép bay tới ${c.arr.name}${via.vi}, ${lv.vi}, cất cánh đường băng ${c.rwy}, squawk ${c.squawk}`), // prettier-ignore
      );
    case 'push':
      return msg(
        ground,
        say('request pushback and start', 'xin đẩy lùi và nổ máy'),
        say(`pushback and start approved, ${rw}`, `được phép đẩy lùi và nổ máy, đường băng ${c.rwy}`),
      );
    case 'taxi': {
      const r = route(c.taxi),
        h = c.short ? say(`, hold short of runway ${spell(c.short)}`, `, dừng trước đường băng ${c.short}`) : say('', '');
      return msg(
        ground,
        say('request taxi', 'xin lăn'),
        say(`taxi to holding point ${rw}${r.en}${h.en}`, `lăn tới điểm chờ đường băng ${c.rwy}${r.vi}${h.vi}`),
      );
    }
    case 'cross':
      return msg(
        say(`${c.in ? arr : dep} Tower`, `${(c.in ? c.arr : c.dep).name} Đài`),
        say(`holding short of runway ${spell(c.cross)}, request crossing`, `đang chờ trước đường băng ${c.cross}, xin cắt ngang`),
        say(`cross runway ${spell(c.cross)}`, `được phép cắt ngang đường băng ${c.cross}`),
      );
    case 'takeoff':
      return msg(
        say(`${dep} Tower`, `${c.dep.name} Đài`),
        say(`${rw}, ready for departure`, `đường băng ${c.rwy}, sẵn sàng cất cánh`),
        say(`${wEn}, ${rw}, cleared for takeoff`, `${wVi}, đường băng ${c.rwy}, được phép cất cánh`),
        say(`cleared for takeoff ${rw}`, `được phép cất cánh đường băng ${c.rwy}`),
      );
    case 'departure':
      return msg(
        say(`${dep} Approach`, `${c.dep.name} Tiếp cận`),
        say('airborne', 'đã cất cánh'),
        say(`radar contact, climb ${lv.en}, follow flight plan route`, `đã thấy trên radar, lấy ${lv.vi}, bay theo kế hoạch bay`),
        say(`climb ${lv.en}`, `lấy ${lv.vi}`),
      );
    case 'cruise':
      return msg(
        say('Control', 'Kiểm soát đường dài'),
        say(`maintaining ${lv.en}`, `đang giữ ${lv.vi}`),
        say('roger, report ready for descent', 'nghe rõ, báo khi sẵn sàng giảm độ cao'),
        say('wilco', 'sẽ báo'),
      );
    case 'descent':
      return msg(
        say('Control', 'Kiểm soát đường dài'),
        say('request descent', 'xin giảm độ cao'),
        say(`descend to ${dn.en}, expect ${app.en} approach ${rwA}`, `giảm xuống ${dn.vi}, chuẩn bị tiếp cận ${app.vi} đường băng ${c.arrRwy}`),
        say(`descend to ${dn.en}`, `giảm xuống ${dn.vi}`),
      );
    case 'approach':
      return msg(
        say(`${arr} Approach`, `${c.arr.name} Tiếp cận`),
        say('inbound for landing', 'xin vào hạ cánh'),
        say(`cleared ${app.en} approach ${rwA}`, `được phép tiếp cận ${app.vi} đường băng ${c.arrRwy}`),
      );
    case 'landing':
      return msg(
        say(`${arr} Tower`, `${c.arr.name} Đài`),
        say(`established ${app.en} ${rwA}`, `đã vào trục ${app.vi} đường băng ${c.arrRwy}`),
        say(`${wEn}, ${rwA}, cleared to land`, `${wVi}, đường băng ${c.arrRwy}, được phép hạ cánh`),
        say(`cleared to land ${rwA}`, `được phép hạ cánh đường băng ${c.arrRwy}`),
      );
    case 'goaround': {
      const l = sayLevel(c.level);
      return msg(
        say(`${arr} Tower`, `${c.arr.name} Đài`),
        say('going around', 'đang bay lại'),
        say(`roger, runway heading, climb ${l.en}, cleared ${app.en} approach ${rwA}, report established`, `nghe rõ, giữ hướng đường băng, lấy ${l.vi}, được phép tiếp cận lại ${app.vi} đường băng ${c.arrRwy}, vào trục thì báo`), // prettier-ignore
        say(`runway heading, climb ${l.en}`, `giữ hướng đường băng, lấy ${l.vi}`),
      );
    }
    case 'hold': {
      const at = c.fix ? say(` at ${ascii(c.fix)}`, ` tại ${c.fix}`) : say(' at present position', ' tại vị trí hiện tại');
      return msg(
        say('Control', 'Kiểm soát'),
        say(`request to hold${at.en}`, `xin bay chờ${at.vi}`),
        say(`hold${at.en}, right turns, report leaving the hold`, `được phép bay chờ${at.vi}, vòng phải, rời vòng chờ thì báo`),
      );
    }
    case 'taxi-in': {
      const r = route(c.taxi),
        st = c.stand ? say(`stand ${spell(c.stand)}`, `bến ${c.stand}`) : say('the terminal', 'nhà ga'),
        h = c.short ? say(`, hold short of runway ${spell(c.short)}`, `, dừng trước đường băng ${c.short}`) : say('', '');
      return msg(
        say(`${arr} Ground`, `${c.arr.name} Mặt đất`),
        say('runway vacated, request taxi to stand', 'đã rời đường băng, xin lăn vào bến'),
        say(`taxi to ${st.en}${r.en}${h.en}`, `lăn vào ${st.vi}${r.vi}${h.vi}`),
      );
    }
    default:
      throw new Error('Không có câu liên lạc: ' + id);
  }
}
