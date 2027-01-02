// Measures the driver model on small made-up networks and sets the results beside published figures. It prints a table and fails only if
// a figure leaves its band. The bands are wide because the published figures are: this shows the model is believable, not that it
// predicts any one street. node validation/harness.mjs [--write]
import fs from 'node:fs';
import { saturation, signalDelay, hcmDelay, minorCapacity, turnCapacity, gapCapacity, openRoad, roundaboutEntry, roundaboutRun, ringEntry, ringMost, fourSides, mean, ci95 } from './cases.mjs';
import { PRESETS, TYPES } from '../src/sim.js';
const rows = [], f = (v, d = 0) => v.toFixed(d), pcu = Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, t.pcu]));
const add = (what, got, d, unit, published, lo, hi, src) => { const m = mean(got), ok = m >= lo && m <= hi; rows.push({ what, got: `${f(m, d)} ± ${f(ci95(got), d)}`, unit, published, band: `${f(lo, d)} to ${f(hi, d)}`, ok, src }); };
const seeds = [1, 2, 3], each = (fn) => seeds.map(fn);
const s1 = each((seed) => saturation({ seed, minutes: 15 })), s2 = each((seed) => saturation({ seed, lanes: 2, minutes: 12 }));
add('Queue leaving a green light, one lane, 50 km/h', s1.map((r) => r.flow), 0, 'cars/h', '1,500 to 2,000 seen in the field, 1,900 ideal', 1500, 2000, 'FHWA Traffic Signal Timing Manual, 3.3');
add('The same, two lanes', s2.map((r) => r.flow), 0, 'cars/h a lane', 'as above', 1500, 2000, 'as above');
add('Time lost starting up', s1.map((r) => r.lost), 1, 's', 'about 2', 0.5, 3, 'as above');
for (const lanes of [2, 3]) { const w = lanes * 3.5, p = w < 7 ? 630 : w <= 10.5 ? 1140 - 60 * w : 500; add(`Mixed traffic leaving a green light, ${w} m wide`, each((seed) => saturation({ seed, lanes, left: true, drivers: PRESETS.mixed, pcu, minutes: 8 }).perMetre), 0, 'PCU/h a metre', `${p}`, p * 0.75, p * 1.35, 'Indo-HCM 2017, base saturation flow'); }
const sat = mean(s1.map((r) => r.flow));
for (const q of [200, 400, 600]) { const h = hcmDelay(q, sat, 42, 90); add(`Delay at a signal, ${q} cars/h`, each((seed) => signalDelay(q, { seed, hours: 0.5 }).delay), 0, 's each', f(h), h * 0.7, h * 1.5, 'HCM 2000 control delay formula'); }
for (const v of [400, 800]) for (const [mv, tc, tf, nm] of [['near', 6.2, 3.3, 'joining the near lane'], ['cross', 6.5, 4, 'crossing']]) { const c = gapCapacity(mv === 'near' ? v / 2 : v, tc, tf); add(`Side road ${nm}, ${v} cars/h on the main road`, each((seed) => minorCapacity(v, mv, { seed, hours: 0.3 })), 0, 'cars/h', `${f(c)} from a stop line`, c * 0.7, c * 1.6, 'HCM gap acceptance formula'); }
for (const v of [400, 800]) for (const [mv, tc, tf, nm] of [['near', 6.2, 3.3, 'joining the near lane'], ['cross', 6.5, 4, 'crossing']]) { const c = gapCapacity(mv === 'near' ? v / 2 : v, tc, tf); add(`The same where both streets are of one kind, ${nm}, ${v} cars/h`, each((seed) => minorCapacity(v, mv, { seed, hours: 0.3, equal: true })), 0, 'cars/h', `${f(c)} from a stop line`, c * 0.7, c * 1.6, 'as above'); }
for (const v of [400, 800]) { const c = gapCapacity(v, 4.1, 2.2); add(`Turning off the main road across ${v} cars/h`, each((seed) => turnCapacity(v, { seed })), 0, 'cars/h', `${f(c)}`, c * 0.65, c * 1.4, 'HCM gap acceptance formula'); }
add('Most one open lane carries, 50 km/h', each((seed) => openRoad(2600, { seed }).flow), 0, 'cars/h', '1,700 (3,200 both ways)', 1450, 1950, 'HCM 2000, two-lane roads');
for (const v of [300, 600]) { const r = each((seed) => roundaboutEntry(v, { seed })), q = mean(r.map((x) => x.round)), lo = ringEntry.hcm2010(q), hi = ringEntry.hcm6(q); add(`Joining a roundabout, ${v} cars/h coming round`, r.map((x) => x.in), 0, 'cars/h', `${f(lo)} to ${f(hi)}`, lo * 0.7, hi * 1.2, 'HCM 2010 and HCM 6, one lane'); }
for (const lanes of [1, 2]) { const lo = ringMost(ringEntry.hcm2010), hi = ringMost(ringEntry.hcm6); add(`Most a roundabout carries, four equal arms of ${lanes} lane${lanes > 1 ? 's' : ''} each way`, each((seed) => roundaboutRun(3600, { lanes, seed }).arrived), 0, 'cars/h', lanes > 1 ? 'as above, as Plan draws one lane round' : `${f(lo)} to ${f(hi)}`, lo * 0.7, hi * 1.2, lanes > 1 ? 'as above' : 'the same curves'); }
const md = `| What | Alloy Plan | Unit | Published | Band | |\n| --- | --- | --- | --- | --- | --- |\n${rows.map((r) => `| ${r.what} | ${r.got} | ${r.unit} | ${r.published} (${r.src}) | ${r.band} | ${r.ok ? 'in' : '**OUT**'} |`).join('\n')}\n`;
console.log(md); if (process.argv.includes('--write')) { const p = new URL('./RESULTS.md', import.meta.url), t = fs.readFileSync(p, 'utf8'); fs.writeFileSync(p, t.replace(/<!--table-->[\s\S]*<!--end-->/, () => `<!--table-->\n${md}<!--end-->`)); }
// all give way: nothing published is in this repository to hold it against, so it is measured and printed, and never counts as passed
for (const lanes of [1, 2]) for (const total of [1000, 1800, 3000]) { const r = each((seed) => fourSides(total, 'allway', { seed, lanes })); console.log(`Not checked: all give way, ${lanes} lane${lanes > 1 ? 's' : ''} each way, ${total} cars/h from four sides: ${f(mean(r.map((x) => x[0])))} get through, ${f(mean(r.map((x) => x[1])))} s a trip`); }
const out = rows.filter((r) => !r.ok); if (out.length) { console.error(`${out.length} outside the band`); process.exitCode = 1; }
