// Excel workbooks (.xlsx): the values of a sheet as rows. Formulas are never run; the value Excel last saved is read. Macros are never opened.
import { FileError, LIMIT } from './err.js';
import { decode, parseXml, walkXml, unescape, find } from './text.js';

export const isXlsx = (z) => z.has('xl/workbook.xml');
/** [{ name, rows() }]: the sheets people can see, in order. */
export async function readXlsx(z) {
  const xml = async (n) => decode(await z.get(n)), wb = parseXml(await xml('xl/workbook.xml')), rel = z.has('xl/_rels/workbook.xml.rels') ? new Map(find(parseXml(await xml('xl/_rels/workbook.xml.rels')), 'Relationship').map((r) => [r.a.Id, r.a.Target])) : new Map();
  const words = []; if (z.has('xl/sharedStrings.xml')) { let on = false, cur = '', skip = 0; walkXml(await xml('xl/sharedStrings.xml'), { open(n) { if (n === 'si') cur = ''; else if (n === 'rPh') skip++; else if (n === 't') on = !skip; }, text(t, raw) { if (on) cur += raw ? t : unescape(t); }, close(n) { if (n === 'si') words.push(cur); else if (n === 'rPh') skip--; else if (n === 't') on = false; } }); }
  const dates = new Set(); if (z.has('xl/styles.xml')) { const st = parseXml(await xml('xl/styles.xml')), own = new Map(find(st, 'numFmt').map((f) => [f.a.numFmtId, f.a.formatCode || ''])), xf = find(st, 'cellXfs')[0]; xf?.c.forEach((x, i) => { const id = Number(x.a.numFmtId); if ((id >= 14 && id <= 17) || id === 22 || /[dy]/i.test((own.get(String(id)) || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))) dates.add(String(i)); }); }
  const base1904 = /^(1|true)$/.test(find(wb, 'workbookPr')[0]?.a.date1904 || ''), sheets = find(wb, 'sheet').filter((s) => !/hidden/i.test(s.a.state || '')).map((s) => { let p = rel.get(s.a.id) || ''; p = p.startsWith('/') ? p.slice(1) : 'xl/' + p.replace(/^\.\//, ''); return { name: s.a.name || 'Sheet', path: p }; }).filter((s) => z.has(s.path)); if (!sheets.length) throw new FileError('There is no sheet with cells in this workbook.');
  return sheets.map(({ name, path }) => ({ name, rows: async () => {
    const rows = []; let row = null, c = null, v = '', on = false, cells = 0; walkXml(await xml(path), {
      open(n, a) { if (n === 'row') { row = []; } else if (n === 'c' && row) { c = { k: colOf(a.r) ?? row.length, t: a.t, s: a.s }; v = ''; } else if (n === 'v' || (n === 't' && c)) on = true; }, text(t, raw) { if (on) v += raw ? t : unescape(t); },
      close(n) { if (n === 'v' || n === 't') on = false; else if (n === 'c' && c && row) { if (v !== '' && c.k < LIMIT.columns) { if (++cells > 4e6) throw new FileError('This sheet is too large. Copy the part you need to a new one.'); row[c.k] = c.t === 's' ? (words[Number(v)] ?? '').trim() : c.t === 'b' ? v === '1' : c.t === 'e' ? null : c.t === 'str' || c.t === 'inlineStr' || c.t === 'd' ? v.trim() : dates.has(c.s) ? day(Number(v), base1904) : Number(v); } c = null; } else if (n === 'row' && row) { if (row.length) { for (let i = 0; i < row.length; i++) row[i] ??= ''; rows.push(row); if (rows.length > LIMIT.rows) throw new FileError(`This sheet has more than ${LIMIT.rows.toLocaleString('en')} rows. Cut it to your area first.`); } row = null; } },
    }); return rows;
  } }));
}
const colOf = (r) => { const m = /^([A-Z]{1,3})\d/.exec(r || ''); return m ? [...m[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : null; };
const day = (n, b) => { if (!Number.isFinite(n) || n < 1 || n > 2958465) return n; const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n + (b ? 1462 : 0)) * 864e5); return d.toISOString().slice(0, 10); };
