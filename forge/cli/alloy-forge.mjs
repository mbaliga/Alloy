#!/usr/bin/env node
import { main } from './run.mjs';
main(process.argv.slice(2)).then((code) => process.exit(code), (e) => { console.error('alloy-forge: ' + ((e && e.message) || e)); process.exit(2); });
