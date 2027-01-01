// The page as a person meets it, without a browser: what is said, asked and kept, and what never changes the building (test/page.mjs).
import test from 'node:test'; import assert from 'node:assert/strict'; import { openPage } from './page.mjs';
const ROOM = [{ op: 'add_walls', closed: true, level: 'L0', t: 230, pts: [[0, 0], [5000, 0], [5000, 4000], [0, 4000]] }], note = (t) => (t.$('#note').hidden ? '' : t.$('#note').textContent), docOf = (t) => JSON.stringify(t.B.S.doc);
const ask = async (t, text) => { t.$('#q').value = text; t.$('#ask').dispatchEvent(Object.assign(new (class { constructor() { this.type = 'submit'; this.bubbles = true; } preventDefault() { /* stays */ } stopPropagation() { /* goes on */ } })())); await t.rest(150); };
const keyed = (reply) => openPage({ saved: { cfg: { provider: 'openai', key: 'k', sound: false } }, fetch: reply }), json = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

test('on the Sky page a drag over a wall turns the view: nothing moves, nothing is picked, and no step is offered', async () => {
  const t = await openPage({ saved: { cfg: { sound: false } } }), wall = t.at(2500, 0), to = t.at(2500, -1500); t.B.commit(ROOM); t.B.togglePlan(true);
  t.B.select(['w1']); t.drag(wall, to); assert.ok(t.B.S.doc.elements[0].a[1] < -1000, 'on the Model page the same drag moves the wall'); t.B.select(['w1']); t.B.page('sun'); const was = docOf(t), now = t.at(2500, t.B.S.doc.elements[0].a[1]);
  t.drag(now, t.at(2500, 2000)); assert.equal(docOf(t), was); t.pointer('pointermove', now); await t.rest(550); assert.equal(t.$('#over').hidden, true, 'no row over the wall'); t.pointer('pointerdown', now); t.pointer('pointerup', now); assert.deepEqual(t.B.S.sel, []); assert.equal(docOf(t), was); assert.equal(t.B.view.controls.enabled, true);
  t.B.page('model'); t.pointer('pointermove', now); await t.rest(550); assert.equal(t.$('#over').hidden, false, 'on the Model page it comes back'); assert.deepEqual(t.errors, []);
});

test('with no WebGL the building opens all the same: drawings, lists, File and a copy', async () => {
  const s = await openPage({ flat: true, saved: { doc: null } }); assert.equal(s.$('body').dataset.ready, '1'); assert.match(s.$('#flat').textContent, /No 3D view in this browser/); assert.equal(s.$('#wait').hidden, true); s.button('Two-storey house', '#flat').click(); await s.rest(60); const doc = JSON.parse(docOf(s)); assert.ok(doc.elements.length > 20);
  const t = await openPage({ flat: true, saved: { doc, cfg: { sound: false } } }); assert.equal(t.$('#p-draw').hidden, false, 'a saved building opens on its drawings'); assert.match(t.$('#sheet').getAttribute('aria-label'), /floor plan/); t.B.page('list'); assert.ok(t.$$('#p-list input').some((e) => e.value === 'Living')); t.button('File', '#top').click(); assert.ok(t.button('Save a copy.alloybuild', '.menu')); t.B.page('model'); assert.equal(t.$('#flat').hidden, false, 'the message stays'); t.button('Save a copy', '#flat').click(); await t.rest(20); assert.equal(JSON.parse(await t.files.at(-1).text()).name, doc.name);
  t.button('Export', '#top').click(); assert.ok(!t.$('.menu').textContent.includes('Picture of the view')); t.B.page('sun'); assert.match(t.$('#side').textContent, /Direct sun on the glass/); assert.deepEqual(t.errors.filter((e) => !/WebGL/.test(String(e))), []);
});

test('what is typed in millimetres in a building in metres is read as millimetres, and said', async () => {
  const t = await openPage({ saved: { cfg: { sound: false } } }); t.B.togglePlan(true); t.key('r'); t.type('4000x3000'); t.key('Enter'); assert.equal(Math.round(t.B.S.model.levels[0].rooms[0].area), 12); assert.match(note(t), /Read as 4000 mm × 3000 mm/);
  t.key('d'); t.type('900'); t.key('Enter'); assert.equal(t.B.tools.mode.size.door.w, 900); assert.match(note(t), /Read as 900 mm/); t.key('d'); t.type('12m'); t.key('Enter'); assert.equal(t.B.tools.mode.size.door.w, 900, 'a width no wall can take is not kept'); assert.match(note(t), /No wall on this level is long enough for a door 12\.00 m wide/); assert.deepEqual(t.errors, []);
});

test('a refusal inside a dialog is shown in the dialog, under the field it is about, and read out there', async () => {
  const t = await openPage({ saved: { cfg: { sound: false } } }); t.button('Settings', '#top').click(); const field = t.$$('#dlg input').find((e) => e.placeholder === 'bay = 3600'); t.fill(field, 'bay 3600'); const line = t.$('#dlg .dnote.near'); assert.match(line.textContent, /Give it a name and a size/); assert.equal(line.getAttribute('role'), 'alert'); assert.equal(line.parentNode.childNodes.indexOf(line), line.parentNode.childNodes.indexOf(field.closest('.f')) + 1, 'right under its field'); assert.equal(note(t), '', 'and not behind the dialog');
  t.fill(t.$$('#dlg input').find((e) => e.placeholder === 'bay = 3600'), 'bay = 3600'); assert.equal(t.$('#dlg .dnote.near'), null, 'gone with the next answer'); assert.equal(t.B.S.doc.params.length, 1); assert.equal(t.$('#dlg').getAttribute('aria-labelledby'), t.$('#dlg h2').id);
  const u = await openPage(); await ask(u, 'a room'); assert.equal(u.$('#dlg h2').textContent, 'Settings'); assert.match(u.$('#dlg .dnote').textContent, /add your key first/i); assert.equal(u.$('#q').value, 'a room', 'the request is kept'); assert.deepEqual([...t.errors, ...u.errors], []);
});

test('a request that fails says so in plain words, keeps what was asked and offers to try again', async () => {
  const cases = [[() => Promise.reject(new TypeError('Failed to fetch')), /Could not reach/, 'Try again'], [json(401, { error: { message: 'Incorrect API key provided: k.' } }), /refused the key/, 'Your key'], [json(502, '<html>bad gateway</html>'), /trouble|did not answer as it should/, 'Try again'], [json(200, { choices: [{ message: { content: 'Sorry, I can not.' } }] }), /could not be read as changes/, 'Try again'], [json(200, { choices: [{ message: { content: '{"explanation":"ok","ops":[{"op":"add","type":"door","wall":"w99","at":1000}]}' } }] }), /does not fit the building/, 'Try again']];
  for (const [reply, lead, act] of cases) { const t = await keyed(reply); t.B.commit(ROOM); const was = docOf(t); await ask(t, 'add a door'); const card = t.$('#reply'), words = t.$('#reply .lead').textContent; assert.equal(card.hidden, false); assert.match(words, lead); assert.doesNotMatch(words, /<|\{|TypeError|\b[wd]\d+\b|\(.*\)$|said:/, words); assert.ok(t.button(act, '#reply'), act); assert.equal(t.$('#q').value, 'add a door'); assert.equal(docOf(t), was); assert.ok(!t.$('#ask').classList.contains('busy')); assert.deepEqual(t.errors, []); }
});

test('an answer shows its first sentence, and the rest is there to open', async () => {
  const long = 'Added a door to w1. It opens inward. It is 900 mm wide, and stands in the middle of the wall so that there is room on both sides.', t = await keyed(json(200, { choices: [{ message: { content: JSON.stringify({ explanation: long, ops: [{ op: 'add', type: 'door', wall: 'w1', at: 2500 }] }) } }] })); t.B.commit(ROOM); await ask(t, 'add a door');
  assert.equal(t.$('#reply .lead').textContent, 'Added a door to wall 1'); const more = t.$('#reply details'); assert.equal(more.open, false); assert.match(more.textContent, /It opens inward/); assert.match(more.textContent, /1 change: Added door d1|1 change: Added door 1/); t.button('Undo', '#reply').click(); assert.equal(t.B.S.doc.elements.length, 4); assert.equal(t.$('#reply').hidden, true); assert.deepEqual(t.errors, []);
});

test('deleting says what went, by name; messages have the building\'s unit and no ids', async () => {
  const t = await openPage({ saved: { cfg: { sound: false } } }); t.B.commit([...ROOM, { op: 'add', type: 'window', wall: 'w1', at: 2500, w: 1500 }]); t.B.select(['w1']); t.key('Delete'); assert.match(note(t), /^Wall removed, with 1 opening/); t.button('Undo', '#note').click(); assert.equal(t.B.S.doc.elements.length, 5);
  t.B.commit([{ op: 'add', type: 'door', wall: 'w1', at: 100 }]); assert.match(note(t), /The door would run off the end of wall 1 \(5\.00 m long\)\. Its centre can be 0\.45 m to 4\.55 m from its start/); t.B.select(['w1', 'w2']); t.key('Delete'); assert.match(note(t), /^2 parts removed, with 1 opening/); assert.deepEqual(t.errors, []);
});

test('the theme is there before the app is, and the page says what it is doing until then', async () => {
  const { readFileSync } = await import('node:fs'), html = readFileSync(new URL('../index.src.html', import.meta.url), 'utf8'), boot = /<body class="light">\s*<script>([^]*?)<\/script>/.exec(html)[1]; for (const [kept, want] of [['{"theme":"dark"}', 'dark'], ['{"theme":"light"}', 'light'], [null, 'light'], ['not json', 'light']]) { const document = { body: { className: 'light' } }; new Function('document', 'localStorage', boot)(document, { getItem: () => kept }); assert.equal(document.body.className, want); }
  assert.match(html, /id="wait"[^>]*role="status"><span>Opening your building</); const t = await openPage({ saved: { cfg: { theme: 'dark' } } }); assert.ok(t.$('body').classList.contains('dark')); assert.equal(t.$('#wait').hidden, true);
});

test('a state that is off is said as off, and the level in hand is marked', async () => {
  const t = await openPage(); t.B.commit([...ROOM, { op: 'add_level' }]); t.B.page('model'); assert.deepEqual(t.$$('#levels .seg [aria-pressed]').map((b) => b.getAttribute('aria-pressed')), ['false', 'true']); assert.deepEqual(t.$$('#levels .lv button').map((b) => b.getAttribute('aria-current')), [null, 'true']); t.B.on.bar.view(); assert.ok(t.$$('.views [role=switch]').every((b) => /^(true|false)$/.test(b.getAttribute('aria-checked')))); assert.ok(t.$$('.views [aria-checked=false]').length > 0); assert.ok(t.$$('#tools [data-t]').every((b) => b.getAttribute('aria-pressed') != null)); assert.deepEqual(t.errors, []);
});

test('an answer that destroys something is red, never where the keyboard starts, and says what it does', async () => {
  const t = await openPage({ saved: { aside: [{ app: 'alloy-build', v: 999, name: 'Clinic' }] } }); assert.match(t.$('#dlg').textContent, /Clinic was set aside/); const go = t.button('Delete it', '#dlg'); assert.ok(go.classList.contains('danger')); assert.ok(!go.classList.contains('pri')); assert.equal(t.win.document.activeElement.textContent, 'Later'); t.button('Later', '#dlg').click(); assert.equal(t.saved('aside').length, 1);
  t.B.commit([...ROOM, { op: 'add_level' }]); t.B.page('model'); t.$('#levels .lv .on').click(); t.button('Remove this level', '#dlg').click(); assert.match(t.$('#dlg').textContent, /Remove Ground and everything on it\?/); assert.ok(t.$$('#dlg .answers .btn').filter((b) => /^Remove/.test(b.textContent)).every((b) => b.classList.contains('danger'))); assert.equal(t.win.document.activeElement.textContent, 'Take me back'); assert.equal(t.$('#dlg').getAttribute('role'), 'alertdialog'); assert.deepEqual(t.errors, []);
});

test('This sheet, SVG saves the sheet on screen, and a drawing saves that drawing', async () => {
  const t = await openPage({ saved: { cfg: { sound: false } } }), names = []; t.B.commit([...ROOM, { op: 'set_project', name: 'Shed' }]); const create = t.win.document.createElement; t.win.document.createElement = (k) => { const e = create(k); if (k === 'a') e.click = () => names.push(e.download); return e; }; t.B.page('draw'); t.button('South', '#dnames').click(); t.button('Export', '#top').click(); t.$$('.menu button').find((b) => /^This drawing/.test(b.textContent)).click(); await t.rest(20); t.button('Sheets', '#dnames').click(); t.button('Export', '#top').click(); t.$$('.menu button').find((b) => /^This sheet/.test(b.textContent)).click(); await t.rest(20);
  assert.match(names[0], /^Shed South/); assert.notEqual(names[1], names[0]); assert.match(names[1], /A2\.svg$/); assert.notEqual(await t.files[0].text(), await t.files[1].text()); assert.deepEqual(t.errors, []);
});

test('picking everything while a wall is being drawn drops the wall in hand and picks what is there', async () => {
  const t = await openPage({ saved: { cfg: { sound: false } } }); t.B.commit(ROOM); t.B.togglePlan(true); t.key('w'); t.pointer('pointermove', t.at(1000, 6000)); t.pointer('pointerdown', t.at(1000, 6000)); t.pointer('pointerup', t.at(1000, 6000)); t.pointer('pointermove', t.at(3000, 6000)); assert.ok(t.B.S.pre, 'a wall is shown that is not there yet'); t.key('a', { ctrlKey: true }); assert.deepEqual(t.errors, []); assert.equal(t.B.tools.tool, 'select'); assert.deepEqual(t.B.S.sel, ['w1', 'w2', 'w3', 'w4']); assert.equal(t.B.S.doc.elements.length, 4);
});

test('two windows: Not now keeps this building apart as it changes, offers the choice again, and the choice settles it', async () => {
  const t = await openPage({ saved: { cfg: { sound: false } } }); t.B.commit([...ROOM, { op: 'set_project', name: 'Mine' }]); await t.rest(350); t.keep('doc', { ...t.saved('doc'), name: 'Theirs' }); t.keep('tab', 'other.1'); t.B.commit([{ op: 'set_param', name: 'bay', expr: '3600' }]); await t.rest(350); assert.match(t.$('#dlg').textContent, /open in another window/); t.button('Not now', '#dlg').click();
  assert.equal(t.saved('doc').name, 'Theirs'); assert.deepEqual(t.saved('aside').map((x) => x.name), ['Mine']); t.B.commit([{ op: 'set_project', name: 'Mine, later' }]); await t.rest(350); assert.equal(t.$('#dlg').open, false, 'it does not ask at every change'); assert.deepEqual(t.saved('aside').map((x) => x.name), ['Mine, later'], 'one copy, as it is now');
  t.button('Choose', '#note').click(); t.button('Keep this one', '#dlg').click(); assert.equal(t.saved('doc').name, 'Mine, later'); assert.deepEqual(t.saved('aside').map((x) => x.name), ['Theirs']); assert.deepEqual(t.errors, []);
});

test('a tall building: its drawings are in one list, and every level is in the list of levels', async () => {
  const t = await openPage({ saved: { cfg: { sound: false } } }); t.B.commit(ROOM); for (let i = 0; i < 13; i++) t.B.commit([{ op: 'copy_level', from: t.B.S.doc.levels.at(-1).id }]); t.B.page('draw'); assert.ok(t.$('#dnames').classList.contains('many')); const pick = t.$('#dnames select.pick'); assert.ok(pick.options.length > 14); pick.value = pick.options[3].value; pick.dispatchEvent(Object.assign(new (class { constructor() { this.type = 'change'; this.bubbles = true; } stopPropagation() { /* goes on */ } preventDefault() { /* nothing */ } })())); assert.equal(t.B.S.drawing, pick.options[3].value); t.B.page('model'); assert.equal(t.$$('#levels .lv button').length, 14); assert.deepEqual(t.errors, []);
});
