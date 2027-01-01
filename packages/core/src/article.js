// "a" or "an", by how the word is said: an opening, a USB port, an LED, an 8 mm hole.
const VOWEL = /^(?:(?!us[be]|uni[^nm]|eu|one\b)[aeiou]|led\b|8|1[18](?!\d))/i;
const SPELT = /^(?!SIM|LAN|RAM|ROM)[FHLMNRSX][A-Z0-9]/; // said letter by letter: an HDMI port, an M3 screw
/** an('opening') -> "an opening"; an('slot', true) -> "A slot", to open a sentence. */
export const an = (words, first = false) => `${first ? 'A' : 'a'}${VOWEL.test(words) || SPELT.test(words) ? 'n' : ''} ${words}`;
