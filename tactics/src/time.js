// How long it takes. Several published ways to work it out, so that a plan can show the spread and not one number that looks certain.
// Every function gives seconds for a stretch of `d` metres (measured flat) that climbs `up` metres (minus when it goes down).

const RAD = 180 / Math.PI;
/** How ground slows a walker. These are Alloy's own working values, not from a published table, and the app says so. */
export const GROUND = { path: 1, road: 1, bare: 0.9, grass: 0.85, crop: 0.7, scrub: 0.65, built: 0.8, wood: 0.55, snow: 0.4, marsh: 0.3, water: 0 };
export const STEEPEST = 1; // rise over run: 45 degrees. Steeper than this is climbing, not walking

/** Metabolic power of walking with a load, watts (Pandolf, Givoni and Goldman 1977). */
export const pandolf = (body, load, v, grade, ground = 1) => 1.5 * body + 2 * (body + load) * (load / body) ** 2 + ground * (body + load) * (1.5 * v * v + 0.35 * v * grade);

/** What is left of a person's greatest effort at a height in metres, as a part of sea level, once they are used to the height (Bassett and others 1999).
 *  It gives 0.71 at 4,300 m. Twelve Indian soldiers measured at Tangtse, 4,300 m, had 0.708 (Chatterjee and others 2017). */
export const air = (h) => { const x = Math.max(0, h) / 1000; return Math.max(0.2, Math.min(1, 0.999 - 0.019 * x - 0.0112 * x * x)); };

export const WALK = {
  tobler: { name: 'By slope', by: 'Tobler, 1993', tip: 'Speed changes smoothly with slope: about 5 km/h on the level, fastest on a gentle downhill, and slow on anything steep, up or down. From measured walks. Best for mixed ground.', speed: (s) => (6 * Math.exp(-3.5 * Math.abs(s + 0.05))) / 3.6 },
  naismith: { name: 'By climb', by: 'Naismith, 1892, with Langmuir', tip: 'The hill walker’s rule: 5 km/h, plus an hour for each 600 m climbed. Gentle downhill saves a little time, steep downhill costs time. Best for long climbs, easy to check by hand.', speed: (s) => { const deg = Math.atan(s) * RAD, t = 1 / (5 / 3.6) + (s > 0 ? s * 6 : deg < -12 ? -s * 2 : deg < -5 ? s * 2 : 0); return 1 / t; } },
  load: { name: 'With a load', by: 'Pandolf, 1977', tip: 'Holds the effort steady at a pace people can keep up for hours, and finds the speed that effort gives with the weight carried. Downhill is counted as level, because the formula does not cover it.', speed: (s, o) => { const body = 70, load = o?.load ?? 20, g = Math.max(0, s) * 100, M = 425; const a = 1.5 * (body + load), b = 0.35 * g * (body + load), c = 1.5 * body + 2 * (body + load) * (load / body) ** 2 - M * (o?.air ?? 1); if (c >= 0) return 0.15; return Math.max(0.15, Math.min(1.8, (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a))) * (s < -0.21 ? 0.7 : 1); } },
  steady: { name: 'Steady pace', by: 'one speed', tip: 'The same speed everywhere: 4 km/h. Slope and thin air are ignored. Only a first guess, and too hopeful in hills.', speed: () => 4 / 3.6 },
};
/** Seconds on foot. Infinity where nobody walks. `o.high`: metres above the sea, so that thin air slows people. */
export function walkTime(kind, d, up, ground = 'path', o) { const s = up / d, g = GROUND[ground] ?? 0.8; if (!g || Math.abs(s) > STEEPEST) return Infinity; const k = o?.high === undefined ? 1 : air(o.high); // with a load the effort shrinks, otherwise the pace does
  return d / (kind === 'load' ? WALK.load.speed(s, { ...o, air: k }) * g : WALK[kind].speed(s, o) * g * (kind === 'steady' ? 1 : k)); }

/** Speeds a loaded lorry keeps on a clear road of each kind, km/h. Alloy's own working values. */
export const ROAD = { motorway: 60, trunk: 50, primary: 45, secondary: 40, tertiary: 32, unclassified: 25, road: 22, residential: 20, living_street: 12, service: 12, track: 10 };
export const VEHICLE = { truck: { name: 'Lorry', k: 1, watts: 7 }, light: { name: 'Light vehicle', k: 1.25, watts: 16 } };
export const DRIVE = {
  road: { name: 'By road type', by: 'clear road', tip: 'Each kind of road has its usual speed. Bends, hills and traffic are ignored. Quick, and about right on flat, open roads.' },
  bends: { name: 'By bends and hills', by: 'curve and engine limits', tip: 'Starts from the road type, then slows for each bend (so that the load is not thrown sideways) and for each climb (what the engine can pull). Best for ghat roads.' },
  convoy: { name: 'As a column', by: 'column length', tip: 'Bends and hills for the first vehicle at nine tenths of its speed, plus the time for the rest of the column to pass. The time given is when the LAST vehicle arrives.' },
};
/** Fastest speed through a bend of radius `r` metres, m/s: 1.5 m/s² sideways, a comfortable limit for a load. */
export const bendSpeed = (r) => Math.sqrt(1.5 * r);
/** Fastest speed up a slope with so many watts for each kilo, m/s. Rolling resistance 1.5 %. */
export const climbSpeed = (s, watts) => (s > 0 ? watts / (9.81 * (s + 0.015)) : s < -0.05 ? 30 / 3.6 : Infinity);
/** Seconds on one stretch of road. */
export function driveTime(kind, road, d, up, r = Infinity, vehicle = 'truck') {
  const q = VEHICLE[vehicle]; let v = ((ROAD[road] || 0) * q.k) / 3.6; if (!v) return Infinity; if (kind === 'road') return d / v;
  v = Math.min(v, Math.max(1.5, bendSpeed(r)), Math.max(1.2, climbSpeed(up / d, q.watts))); if (kind === 'convoy') v *= 0.9; return d / v;
}
/** Time for a column to pass a point, seconds: 10 m a vehicle and a gap between them. */
export const passTime = (n, gap, v) => ((n - 1) * (gap + 10)) / v;
