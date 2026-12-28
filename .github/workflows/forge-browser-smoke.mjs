import { spawnSync } from 'node:child_process';

const smokeTests = [
  ['test_ui_point.mjs', /^ok test_ui_point:/m],
  ['test_ui_modelling.mjs', /^test_ui_modelling: ok$/m],
  ['test_ui_assembly.mjs', /^ok test_ui_assembly:/m],
  ['test_ui_phone.mjs', /^ok test_ui_phone:/m],
  ['test_ui_draft_sketch.mjs', /^ok test_ui_draft_sketch:/m],
];

for (const [file, completed] of smokeTests) {
  console.log(`Running ${file}`);
  const result = spawnSync(process.execPath, [file], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  process.stdout.write(output);
  process.stderr.write(stderr);

  let failure;
  if (result.error) {
    failure = result.error.message;
  } else if (result.signal) {
    failure = `terminated by ${result.signal}`;
  } else if (result.status !== 0) {
    failure = `exited with status ${result.status}`;
  } else if (!completed.test(output)) {
    // The existing browser scripts exit zero when Playwright cannot be imported.
    failure = 'missing completion message';
  } else {
    continue;
  }
  console.error(`${file}: ${failure}`);
  if (process.env.GITHUB_ACTIONS === 'true') {
    const detail = stderr.trim().slice(0, 2000);
    const message = [`${file}: ${failure}`, detail].filter(Boolean).join('\n');
    const escaped = message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
    console.log(`::error file=forge/${file}::${escaped}`);
  }
  process.exitCode = 1;
}
