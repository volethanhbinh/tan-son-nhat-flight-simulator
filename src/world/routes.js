// Tra lộ trình giữa hai sân bay từ src/data/routes.json và các đài trong src/data/navaids.json.
import routes from '../data/routes.json' with { type: 'json' };
import navdata from '../data/navaids.json' with { type: 'json' };
import { FlightPlan } from '../sim/route.js';

export const NAVAIDS = navdata.navaids;
const find = (n) => NAVAIDS.find((p) => p.n === n);

/** Các điểm dọc đường; chặng chưa khai báo thì bay thẳng. */
export function routeVia(from, to) {
  const go = routes.find((r) => r.from === from && r.to === to);
  if (go) return go.via.map(find);
  const back = routes.find((r) => r.from === to && r.to === from);
  return back ? back.via.map(find).reverse() : [];
}

/** Kế hoạch bay từ đường băng dep của sân bay from tới đường băng arr của sân bay to. */
export const planRoute = (from, to, dep, arr) => new FlightPlan({ from, to, dep, arr, via: routeVia(from.icao, to.icao) });
