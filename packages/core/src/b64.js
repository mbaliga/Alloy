// Base64 of raw bytes, in the browser (atob/btoa) and under Node (Buffer). Used by the document (assets, STEP bytes) and the kernel.
export function b64ToBytes(b64) {
  if (typeof atob === 'function') { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}
export function bytesToB64(u8) {
  if (typeof btoa === 'function') { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  return Buffer.from(u8).toString('base64');
}
