// The letters of a text file, whatever wrote it. A DXF from before 2007 and many SVG files are not UTF-8: a DXF says in its header which
// code page it was written in ($DWGCODEPAGE), an XML file on its first line. Without a word on it, text that is not sound UTF-8 is read as
// Western European, as Windows does. No DOM.
const PAGES = { 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5' };
const decoder = (label, fatal = false) => { try { return new TextDecoder(label, { fatal }); } catch (_) { return null; } };
/** What a file says of its own letters, from its first bytes: a name a TextDecoder knows, or ''. */
export function namedEncoding(head) {
  const dwg = head.match(/\$DWGCODEPAGE\s+3\s+(?:ANSI_|DOS|CP)?(\d+)/i); if (dwg) { const k = Number(dwg[1]); return PAGES[k] || (k >= 1250 && k <= 1258 ? `windows-${k}` : ''); }
  const xml = head.match(/^\s*<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)["']/i); return xml ? xml[1] : '';
}
/** Bytes as text. */
export function readText(u8) {
  if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8); if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8);
  try { return decoder('utf-8', true).decode(u8); } catch (_) { /* not UTF-8 */ }
  let head = ''; for (let i = 0; i < Math.min(u8.length, 65536); i++) head += String.fromCharCode(u8[i]);
  const named = namedEncoding(head), d = named && !/^utf-?8$/i.test(named) && decoder(named); return (d || new TextDecoder('windows-1252')).decode(u8);
}
