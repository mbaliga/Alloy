// Every refusal is a sentence for the person who opened the file: what is wrong with it and what to do.
export class FileError extends Error {}
/** Files come from anyone, so each reader stops at these. */
export const LIMIT = { file: 200e6, out: 400e6, corners: 600000, features: 60000, columns: 200, rows: 200000, picture: 60e6 };
