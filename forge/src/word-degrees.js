// Temperatures of the air in a sentence, whatever unit they are said in, or none ("set ambient to 40 degrees", "ambient 40", "104 F", "313 K"). The rules read "40 c"; this puts
// every such temperature that way, and "room temperature" as "ambient", so the room is not read as the room around the parts. Pure text function.
const NUM = '(-?\\d+(?:\\.\\d+)?)', DEG = '(?:°|º|deg(?:rees?)?\\b\\.?)', AIR = /\b(?:ambient|outside|outdoors?|summer|hot day|weather|environment|car|cabinet)\b/, TURN = /\b(?:rotat\w*|turn\w*|tilt\w*|angle\w*|spin|slope|bend|bent)\b/;
const c1 = (v) => `${Math.round(v * 10) / 10} c`;
export function inCelsius(text) {
  if (!/\d/.test(text)) return text;
  let t = text.replace(new RegExp(`${NUM}\\s*${DEG}?\\s*f(?:ahrenheit)?\\b`, 'g'), (m, f) => c1((f - 32) / 1.8));
  t = t.replace(/\b(?:room|outside|outdoors?|surrounding|ambient air) temp(?:erature)?\b|\btemp(?:erature)? (?:outside|outdoors|(?:of|in) the room|around it)\b/g, 'ambient');
  if (!TURN.test(t)) t = t.replace(new RegExp(`\\b(?:the )?room\\b(?=[^.;,]*?\\d\\s*(?:${DEG}|c\\b))(?!\\s+around)`), 'ambient');
  if (TURN.test(t)) t = t.replace(/\bin (?:the|a|my) room\b/g, ' ');
  if (!AIR.test(t)) return t;
  t = t.replace(/\bminus (?=\d)/g, '-').replace(new RegExp(`${NUM}\\s*(?:k|kelvin)\\b`, 'g'), (m, k) => (k >= 200 && k <= 400 ? c1(k - 273.15) : m)).replace(new RegExp(`${NUM}\\s*${DEG}?\\s*c(?:elsius|entigrade)?\\b`, 'g'), '$1 c');
  if (!TURN.test(t)) t = t.replace(new RegExp(`${NUM}\\s*${DEG}(?!\\s*c\\b)`, 'g'), '$1 c');
  return t.replace(new RegExp(`(\\bambient(?: temp(?:erature)?)?\\s*(?:to|of|is|at|=|:|around|about)?\\s*(?:to |of |at |about )?)${NUM}(?![\\d.]|\\s*(?:[a-z%/°]*[/%]|(?:c|w|watts?|mm|cm|m|n|kg|g|hours?|minutes?|h|min|vents?|slots?)\\b))`, 'g'), '$1$2 c');
}
/** The air temperature a sentence (after inCelsius) sets, as { c, said }, or null. "Keep the outside under 45 c" is a limit on the case, not the weather. */
export function airIn(t) {
  if (!/\broom\b/.test(t) && !AIR.test(t) || (!/\bambient\b/.test(t) && /\b(?:under|below|at most|less than|no more than|not (?:over|above)|max(?:imum)?|limit|cooler than|exceed\w*)\b/.test(t))) return null;
  const m = /(-?\d+(?:\.\d+)?)\s*(?:°|deg(?:rees)?)?\s*c\b/.exec(t); return m ? { c: parseFloat(m[1]), said: m[0] } : null;
}
