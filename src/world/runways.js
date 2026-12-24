// Đường băng Tân Sơn Nhất ở dạng hằng số, dành cho các bộ kiểm tra chỉ cần một sân bay đứng yên.
// Code trong game dùng Airport / Airports (airports.js) để chạy được với mọi sân bay.
import records from '../data/airports.json' with { type: 'json' };
import { Airport } from './airports.js';

const TSN = new Airport(records.find((r) => r.icao === 'VVTS'));

export const RUNWAYS = TSN.runways;
export const RUNWAY_ENDS = TSN.ends;
export const runwayEnd = (name) => TSN.end(name);
export const onRunway = (x, z, margin) => TSN.onRunway(x, z, margin);
