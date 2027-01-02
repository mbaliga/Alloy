// The words on a label are the ones that were said: an apostrophe does not end a text in quotes, and "my name MADHAV" is MADHAV. Words that are only spoken of ("my name") are asked for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { cleanText, textSegments } from '../packages/core/src/stroke-font.js';
import { planFocus } from './src/local-focus.js';
import { localPlan } from './src/local-prompt.js';
import { labelWords, quotesIn, splitRequests } from './src/read-words.js';
import { starterProject } from './src/starter.js';
import { IDF_BOARDS, idfProject } from './tools/varied-boards.mjs';
import Module from 'manifold-3d';

const P = applyOps(starterProject(), [{ op: 'design_enclosure' }], { actor: 'user' }).project, plan = (t, Q = P) => localPlan(t, Q, { bodies: [] });
const text = (t) => { const r = plan(t), o = r.ops.filter((x) => x.op === 'add_text'); assert.equal(o.length, 1, `${t}: ${r.say}`); applyOps(P, r.ops, { actor: 'user' }); return o[0].text; };

test('a text in quotes ends at its closing quote, not at an apostrophe', () => {
  const Q = [["\"Madhav's lamp\"", "Madhav's lamp"], ["'Madhav's lamp'", "Madhav's lamp"], ['“Madhav’s lamp”', 'Madhav’s lamp'], ['‘Madhav’s lamp’', 'Madhav’s lamp'], ["'the boys' room'", "the boys' room"], ["'Rock 'n' Roll'", "Rock 'n' Roll"], ["\"rock 'n' roll\"", "rock 'n' roll"]];
  for (const [q, want] of Q) { assert.deepEqual(quotesIn(`put ${q} here`).map((x) => [x.text, x.whole]), [[want, q]], q); assert.equal(text(`engrave ${q} on the top`), want); assert.equal(text(`write the text ${q} on the bottom`), want); assert.equal(text(`label the usb data port ${q}`), want); }
  assert.deepEqual(quotesIn("'ON' and 'OFF'").map((x) => x.text), ['ON', 'OFF']); for (const t of ["the boys' room", "Madhav's and Ria's lamp", "it isn't 5' long"]) assert.deepEqual(quotesIn(t), [], t);
  assert.equal(text("engrave Madhav's lamp on the top"), "Madhav's lamp"); assert.equal(text("engrave Rock 'n' Roll on the top"), "Rock 'n' Roll"); assert.match(plan("engrave 'ON' and 'OFF' on the top").say, /One label at a time/);
  assert.deepEqual(splitRequests("make it red, engrave 'cut and add' on the top"), ['make it red', "engrave 'cut and add' on the top"]); assert.match(plan('engrave "a text that is far too long for it" on the top').say, /24 characters at most/);
});
test('the letters have an apostrophe, straight or curly, and it is one short stroke at the top', () => {
  assert.equal(cleanText('Bob’s'), "BOB'S"); const [[a, b], ...more] = textSegments("'", 6); assert.equal(more.length, 0); assert.equal(Math.max(a[1], b[1]), 3); assert.ok(Math.min(a[1], b[1]) > 1); assert.throws(() => cleanText('é'), /not in the label font/);
  const r = plan('engrave "Bob’s" on the top'), Q = applyOps(P, r.ops, { actor: 'user' }).project, f = Q.features.at(-1); assert.match(r.say, /Engraved "BOB'S"/); for (const t of ['remove the text "Bob\'s"', "delete the text 'bob's'"]) assert.deepEqual(plan(t, Q).ops, [{ op: 'remove_feature', id: f.id }], t);
});
test('what the words are is not engraved with them', () => {
  for (const [t, want] of [['my name MADHAV', 'MADHAV'], ['my name, MADHAV,', 'MADHAV'], ['my name is MADHAV', 'MADHAV'], ['my name (MADHAV)', 'MADHAV'], ['our company name ACME', 'ACME'], ["my dog's name REX", 'REX'], ['the serial number 0042', '0042'], ['the initials MB', 'MB'], ['the word HELLO', 'HELLO'], ['name ACME', 'ACME'], ['my name "MADHAV B"', 'MADHAV B'],
    ['part number 42', 'part number 42'], ['my lamp', 'my lamp'], ['NAME', 'NAME'], ['the text "my name"', 'my name'], ['HELLO', 'HELLO'], ['The Nameless', 'The Nameless']]) { assert.equal(labelWords(t), want, t); assert.equal(text(`engrave ${t} on the bottom`), want, t); }
  assert.equal(text('label the top my name MADHAV'), 'MADHAV'); assert.equal(text('put my name MADHAV on the top'), 'MADHAV');
  for (const t of ['engrave my name on the top', 'write the name on the lid', 'put our company name on the bottom']) { const r = plan(t); assert.deepEqual(r.ops, [], t); assert.match(r.say, /say the words to put there, like \w+ "ACME" on the /, t); }
});
test('the same where a face was pointed at', () => {
  const f = { kind: 'point', body: 'Shell', face: '+y', point: [0, 10, 0], normal: [0, 1, 0] }, at = (t) => planFocus(t, f, P, { bodies: [] });
  for (const [t, want] of [['engrave "Bob\'s" here', "Bob's"], ["label this 'Bob's'", "Bob's"], ['write my name MADHAV here', 'MADHAV'], ['write the word HELLO here', 'HELLO'], ['write my name MADHAV 4 mm tall here', 'MADHAV']]) assert.equal(at(t).ops[0]?.text, want, t);
  const r = at('engrave my name here'); assert.deepEqual(r.ops, []); assert.match(r.say, /say the words to put here/);
});

const wasm = await Module(); wasm.setup(); const B = {}; for (const n of Object.keys(IDF_BOARDS)) B[n] = applyOps(await idfProject(wasm, n), [{ op: 'design_enclosure' }], { actor: 'user' }).project;
const J = B['five things to reach, in mm'], made = (t, Q = J) => { const r = localPlan(t, Q, { bodies: [] }); if (r.ops.length) applyOps(Q, r.ops, { actor: 'user' }); return { say: r.say, all: r.ops.filter((o) => o.op === 'add_text').map((o) => [o.port || '', o.text, o.face || '', o.size || 0]) }; };
test('a label on a connector that has only a number: the word port after the name is no label, and neither are sizes, places and colours', () => {
  for (const [t, ...want] of [['label the J1 port J1', ['J1', 'J1', '', 0]], ['label the J2 connector 12V', ['J2', '12V', '', 0]], ['label the port J1 IN', ['J1', 'IN', '', 0]], ['label the J3 socket VIDEO', ['J3', 'VIDEO', '', 0]], ['label J1 IN and J2 OUT', ['J1', 'IN', '', 0], ['J2', 'OUT', '', 0]], ['label J1, J2 and J3', ['J1', 'J1', '', 0], ['J2', 'J2', '', 0], ['J3', 'J3', '', 0]],
    ['label J1 LAN in 6 mm letters', ['J1', 'LAN', '', 6]], ['label J1 LAN 5 mm high', ['J1', 'LAN', '', 5]], ['label J1 LAN on the top', ['J1', 'LAN', '+y', 0]], ['label J1 on the top', ['J1', 'J1', '+y', 0]], ['write HELLO in red on the top', ['', 'HELLO', '+y', 0]],
    ['label J2 "LAN" and J1 "LOAD"', ['J2', 'LAN', '', 0], ['J1', 'LOAD', '', 0]], ['label J1 "IN AND OUT"', ['J1', 'IN AND OUT', '', 0]], ['label J1 "on the top"', ['J1', 'on the top', '', 0]]]) assert.deepEqual(made(t).all, want, `${t}: ${made(t).say}`);
  assert.match(made('write HELLO in red on the top').say, /"red" was not used/); const none = made('label J9 LAN'); assert.deepEqual(none.all, []); assert.match(none.say, /no part is called "J9"/); assert.deepEqual(made('write the date on the top').all, []);
});
test('every sentence that a refusal suggests for a label is taken, and engraves the words it shows', () => {
  let n = 0; for (const [name, Q] of [...Object.entries(B), ['the starter', P]]) for (const ask of ['label all the ports', 'label the ports', 'label every connector', 'label it', 'write the date on the top', 'engrave my name on the top']) {
    const r = made(ask, Q); assert.deepEqual(r.all, [], `${name}, ${ask}`);
    for (const m of r.say.matchAll(/(?:label "?[^"]+?(?="(?: or|\.|,|$))|(?:engrave|write) "[^"]+" on the \w+)/g)) { const t = m[0], back = made(t, Q); n++; assert.equal(back.all.length, 1, `${name}, ${ask} -> ${t}: ${back.say}`); assert.ok(t.replace(/"/g, '').replace(/ on the \w+$/, '').endsWith(back.all[0][1]), `${t} engraves ${back.all[0][1]}`); assert.doesNotMatch(back.all[0][1], /port|connector/i); }
  }
  assert.ok(n >= 12, `${n} sentences tried`);
});
