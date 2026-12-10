import { spawnSync } from 'node:child_process';

const smokeTests = [
  ['test_ui_point.mjs', /^ok test_ui_point:/m],
  ['test_ui_modelling.mjs', /^test_ui_modelling: ok$/m],
  ['test_ui_assembly.mjs', /^ok test_ui_assembly:/m],
  ['test_ui_phone.mjs', /^ok test_ui_phone:/m],
];

for (const [file, completed] of smokeTests) {
  console.log(`Running ${file}`);
  const result = spawnSync(process.execPath, [file], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const output = result.stdout ?? '';
  process.stdout.write(output);

  if (result.error) {
    console.error(`${file}: ${result.error.message}`);
  } else if (result.signal) {
    console.error(`${file}: terminated by ${result.signal}`);
  } else if (result.status !== 0) {
    console.error(`${file}: exited with status ${result.status}`);
  } else if (!completed.test(output)) {
    // The existing browser scripts exit zero when Playwright cannot be imported.
    console.error(`${file}: missing completion message`);
  } else {
    continue;
  }
  process.exitCode = 1;
}
