# @alloy/sky

The light a place gets from the sun, the moon, the stars, the night air and the cities around it, through clean or polluted air. No dependencies, no screen code. What it rests on and how it was checked: [docs/ALLOY_SKY.md](../../docs/ALLOY_SKY.md).

```js
import { skyAt, onSurface, luxWords } from '../packages/sky/src/index.js';
const now = skyAt({ place: { lat: 17.385, lon: 78.487, tz: 5.5 }, date: { y: 2026, m: 12, d: 24 }, hour: 22, air: { haze: 0.45, mag: 18.5 } });
luxWords(now.total);               // light on open ground
now.ground;                        // the same by source: sun, day, moon, moonsky, stars, air, city
now.moon;                          // altitude, azimuth, phase, lit, waxing, km
onSurface(now, [0, -1, 0]).total;  // on a wall that looks south: [east, north, up]
```

`air` is `{ haze, mag, magAt }` or `{ haze, town: { people, km, dir } }`. `haze` is the optical depth at 550 nm, `mag` the sky overhead with no moon in magnitudes per square arcsecond, `magAt` the haze when that was read. A town may also have `radius`, and `glowOf` takes `lumens` for each person and the share that goes `up`.

| File | What it holds |
| --- | --- |
| `src/place.js`, `src/moon-terms.js` | Where the sun and moon are, rise and set, phases, eclipses |
| `src/air.js` | Haze, light straight and scattered, dusk, the sky in 207 patches |
| `src/moonlight.js` | How bright the moon is |
| `src/dark.js`, `src/stars.js`, `src/star-data.js` | The dark sky and its stars |
| `src/glow.js` | City light |
| `src/index.js` | All of it for a moment and a place, and on a surface |

Good for the years 1986 to 2050. `npm test` holds it to published tables. The star list has its own licence: [THIRD_PARTY.md](THIRD_PARTY.md).
