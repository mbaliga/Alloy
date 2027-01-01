// Kinds of mark. The shape says what it is; colour only helps. Aid is a white plus on green, the ISO first-aid sign: the red cross is protected in law.
export const MARKS = {
  post: { name: 'Control post', c: '#2f6f9f', d: 'M7 20V4h10l-2.5 4L17 12H7' }, aid: { name: 'Aid post', c: '#1d8a56', d: 'M12 5v14M5 12h14' }, water: { name: 'Water point', c: '#2a86a8', d: 'M12 4c4 5 5.5 7.500 5.500 10a5.500 5.500 0 0 1-11 0C6.500 11.500 8 9 12 4z' },
  shelter: { name: 'Shelter', c: '#8a6a3b', d: 'M4 12l8-7 8 7M7 11v8h10v-8' }, stores: { name: 'Stores', c: '#7a5fa8', d: 'M5 8l7-4 7 4v8l-7 4-7-4zM5 8l7 4 7-4M12 12v8' }, meet: { name: 'Meeting point', c: '#c06a2c', d: 'M4 5l6 6M10 6v5H5M20 5l-6 6M14 6v5h5M4 19l6-6M5 13h5v5M20 19l-6-6M19 13h-5v5' },
  land: { name: 'Helicopter landing site', c: '#4c5f6b', d: 'M8 6v12M16 6v12M8 12h8' }, check: { name: 'Checkpoint', c: '#9a4f74', d: 'M5 9l7-4 7 4M5 14l7-4 7 4M5 19l7-4 7 4' }, note: { name: 'Note', c: '#566', d: 'M6 7h12M6 12h12M6 17h7' },
};
export const rgb = (h) => (h.length === 4 ? [1, 2, 3].map((i) => parseInt(h[i] + h[i], 16)) : [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))).map((v) => v / 255);
