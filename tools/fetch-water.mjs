// Tải hồ lớn của cả nước (OpenStreetMap qua Overpass) vào .cache/VN/lakes.json.
//   npm run water:fetch
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('.cache/VN'),
  file = path.join(OUT, 'lakes.json');
if (fs.existsSync(file)) {
  console.log('đã có', file);
  process.exit();
}
// chu vi trên 9 km mới có thể rộng cỡ vài km²; sông và kênh thì bỏ
const F = '["natural"="water"]["water"!~"^(river|canal|stream|ditch|fishpond|wastewater|basin)$"](area.vn)(if:length()>9000)',
  q = `[out:json][timeout:170];area["ISO3166-1"="VN"][admin_level=2]->.vn;(way${F};relation${F};);out geom;`;
fs.mkdirSync(OUT, { recursive: true });
for (let i = 0; ; i++) {
  try {
    const r = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'User-Agent': 'flight-sim-data-tool/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(q),
        signal: AbortSignal.timeout(180000),
      }),
      text = await r.text();
    if (!r.ok || !text.trimStart().startsWith('{')) throw new Error('HTTP ' + r.status);
    const j = JSON.parse(text);
    if (j.remark && /error|timed out/i.test(j.remark)) throw new Error(j.remark);
    fs.writeFileSync(file, text);
    console.log('OK', j.elements.length, 'hồ', (text.length / 1e6).toFixed(1) + 'MB');
    break;
  } catch (e) {
    console.log('  thử lại', String(e.message).slice(0, 90));
    if (i === 8) throw e;
    await new Promise((ok) => setTimeout(ok, 5000 * (i + 1)));
  }
}
