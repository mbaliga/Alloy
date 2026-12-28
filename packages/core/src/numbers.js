// The one reader of a number as people write it: 2.5, 2,5, 1.234,5, 1,234.5, 12 500. The app itself writes and stores a point. A number that can be read two ways ("1,500" is one and a
// half in Berlin and fifteen hundred in Boston) is never guessed: whoever asks gets the question to put, and changes nothing. Pure text functions, no units in here.
const GAP = '\\u00a0\\u202f\\u2009'; // the spaces that only ever stand inside a number
const RUN = new RegExp(`\\d(?:[\\d.,${GAP}]*\\d)?`, 'g');

/** One number as it was typed -> { v: '2.5' } | { ask: ['1500', '1.5'] } | null (a list, a version, no number). */
export function oneNumber(run) {
  const s = String(run).replace(new RegExp(`(?<=\\d)[${GAP}](?=\\d{3}(?!\\d))`, 'g'), ''), v = (t) => ({ v: t });
  if (/^\d+(?:\.\d+)?$/.test(s)) return v(s);
  if (/^\d{1,3}(?:,\d{3})+\.\d+$/.test(s) || /^\d{1,3}(?:,\d{3}){2,}$/.test(s)) return v(s.replace(/,/g, '')); // 1,234.5 and 1,234,567
  if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(s)) return v(s.replace(/\./g, '').replace(',', '.')); // 1.234,5
  if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(s)) return v(s.replace(/\./g, '')); // 1.234.567
  if (/^[1-9]\d{0,2},\d{3}$/.test(s)) return { ask: [s.replace(',', ''), String(+s.replace(',', '.'))] }; // 1,500
  if (/^\d+,\d+$/.test(s)) return v(s.replace(',', '.')); // 2,5 and 0,125
  return null;
}
const either = (s, [a, b]) => `"${s}" can be ${a} or ${b}. Write ${a} or ${b}, without the comma.`;

/**
 * The numbers in a sentence, written with a point: { text } or { ask: a question }. Words in quotes are left as they are, and so are names with digits in them ("J1,2") and the parts
 * of a list ("hide parts 1,2").
 */
export function sentenceNumbers(text) {
  const src = String(text ?? '').replace(/(?<![\w.,]|\d\s)([1-9]\d{0,2}) (0\d\d)(?=\s*(?:mm|cm|in|ft)\b)/gi, '$1$2'); let ask = null; const kept = [], t = src.replace(/"[^"]*"|“[^”]*”/g, (q) => { kept.push(q); return `\u0001${kept.length - 1}\u0002`; });
  if (!/\d[,\u00a0\u202f\u2009 ]\d|\d\.\d{3}\.\d{3}/.test(t)) return { text: src };
  const LIST = /\b(?:parts?|sides?|holes?|rows?|steps?|pins?|bodies|numbers|nos?|layers?|vents|and|or)\.?\s+$/i;
  const WRITES = /\b(?:engrave|emboss|write|label|text|lettering|call|name|rename)(?:d|s)?\b/i.test(t); // the words to put on a case, or a new name: only a size among them is read
  const out = t.replace(RUN, (run, at) => {
    const before = t.slice(0, at), after = t.slice(at + run.length); if (/[a-ln-wyz_#\u0001]$/i.test(before) && !/\b\d+(?:mm|cm|in)?\s*x$/i.test(before)) return run; // J1,2: the end of a name (M2,5 is a screw, 80x10,5 a size)
    const unit = /^\s*(?:mm|cm|m|in|inch|ft|w|kg|g|n|v|a|deg|°|%|"|percent|watts?|millimet\w*|centimet\w*|degrees?)\b|^\s*[°%"]/i.test(after), r = oneNumber(run);
    if (WRITES && !/^\s*(?:mm|cm|in|inch|millimet\w*|centimet\w*)\b/i.test(after)) return run;
    if (/^\d+(?:\.\d+)?$/.test(run)) {
      const three = /^ (\d{3})(?!\d)(?=\s*(?:mm|cm|in|ft)\b)/i.exec(after); if (three && /^[1-9]\d{0,2}$/.test(run) && !/[\w.,]$|\d\s+$/.test(before)) ask ||= `"${run} ${three[1]}" can be ${run}${three[1]} or ${run} of ${three[1]}. Write ${run}${three[1]}, or "${run} x ${three[1]}".`; // 1 500 mm
      return run;
    }
    if (LIST.test(before) && !unit && !/^(?:0|[1-9]\d{0,2}(?:,\d{3})+$)/.test(run)) return run;
    if (!r) { if (run.includes(',')) ask ||= `"${run}" can be read more than one way. Write sizes as 100 x 50 x 30, and a part of a millimetre with a point, like 2.5.`; return run; }
    if (r.ask) { ask ||= either(run, r.ask); return run; }
    if (!unit && /,/.test(run) && /\b(?:at|point|position|coordinates?|from)\s+$/i.test(before)) { ask ||= `"${run}" can be ${r.v} or two numbers. Write ${r.v}, or the two with a space between them.`; return run; } // a hole at 10,20
    return r.v;
  });
  return ask ? { ask } : { text: out.replace(/\u0001(\d+)\u0002/g, (m, i) => kept[+i]) };
}

/**
 * What was typed in a field: a number, or an expression whose commas may stand between the arguments of a function: { text } or { ask }. "2,5" -> "2.5", "wall + 1,5" -> "wall + 1.5",
 * "max(2,5)" stays: inside the brackets of a function a comma parts two values.
 */
export function fieldNumbers(text) {
  const src = String(text ?? '').replace(/^\s+|\s+$/g, ''); if (!/[,\u00a0\u202f\u2009]/.test(src) && !/\d\.\d{3}\.\d{3}/.test(src)) return { text: src };
  const open = []; const args = new Uint8Array(src.length); for (let i = 0; i < src.length; i++) { if (src[i] === '(') open.push(/[A-Za-z_]\w*\s*$/.test(src.slice(0, i))); else if (src[i] === ')') open.pop(); args[i] = open.some(Boolean) ? 1 : 0; }
  let ask = null; const out = src.replace(RUN, (run, at) => {
    if (/^\d+(?:\.\d+)?$/.test(run) || args[at] || /[A-Za-z_]$/.test(src.slice(0, at))) return run; const r = oneNumber(run);
    if (!r) { ask ||= `"${run}" is not one number. Write it with a point, like 2.5.`; return run; } if (r.ask) { ask ||= either(run, r.ask); return run; } return r.v;
  });
  return ask ? { ask } : { text: out };
}
