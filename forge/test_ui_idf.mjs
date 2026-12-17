// Build Forge before running. PLAYWRIGHT and CHROME can point to external browser tools.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { serveDist } from './tools/demo-drive.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const { srv, url } = serveDist();
const fixture = (ext) => fileURLToPath(new URL(`./fixtures/idf/demo.${ext}`, import.meta.url));
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url + '?start=box');
  const ready = () => page.waitForFunction(() => document.body.classList.contains('ready'));
  await ready();
  const project = () => page.evaluate(() => window.__af.S.project);
  const before = await project();
  const chooseBoard = async (files) => {
    await page.locator('#imp').click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: /PCB assembly/ }).click();
    const input = await chooser;
    assert.equal(input.isMultiple(), true);
    await input.setFiles(files);
  };

  await chooseBoard(fixture('emn'));
  await page.getByText(/Select one IDF .emn and its .emp companion together/).waitFor({ state: 'visible' });
  assert.deepEqual(await project(), before);
  await chooseBoard([fixture('emn'), fixture('emp')]);
  await page.getByText(/Read IDF board Sensor board with 1 mounting hole/).waitFor({ state: 'visible' });
  const imported = await project();
  const [id] = Object.keys(imported.assets);
  const preview = () => page.waitForFunction((id) => window.__af?.view.asmInfo().some((info) => info.id === id && info.visible && info.parts === 4), id);
  await preview();
  assert.deepEqual(imported.assets[id].parts.map((part) => part.tag), ['board', 'component', 'component', 'keepout']);
  assert.equal(imported.pcb.board.holes[0].mounting, true);
  assert.equal(imported.pcb.board.keepouts[0].side, 'TOP');

  await page.reload();
  await ready();
  await preview();
  const saved = await project();
  assert.deepEqual(saved.pcb.board, imported.pcb.board);
  assert.deepEqual(errors, []);
  console.log('IDF file chooser, incomplete-pair recovery, tagged board preview and saved-project reload passed');
} finally {
  await browser.close();
  await new Promise((resolve) => srv.close(resolve));
}
