// The drawing on this device, and everything that can go wrong with keeping it: a store that cannot be read, a drawing this version cannot
// open, a browser that has run out of room, a second window of Draft, and a page that closes in the middle of work. Nothing is ever saved
// over work that was not read or not put away first. No DOM and no words for the screen: the page asks the questions and shows the state.
//
//   const work = createWork({ keep, tabs, read, text, onState });
//   const got = await work.open();          { doc, put: entry or null, why } (why: '' | 'unread' | 'damaged')
//   work.changed();                         after every change: saved soon, and at least every two seconds while changes go on
//   await work.flush();                     before the page goes away
//   work.state                              '' | 'unread' | 'damaged' | 'behind' | 'quota' | 'blocked': anything but '' means not saved

export const SOON = 400, AT_LEAST = 2000;

/**
 * keep: createKeep() of packages/pwa. tabs: createTabs(). read(text) gives a document or throws in words; text() is the open document as
 * text. onState(state) is called when it changes. label(text) names a drawing for the shelf: { name, info }.
 */
export function createWork({ keep, tabs, read, text, label, onState = () => {}, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout }) {
  let hold = 'loading', state = '', timer = null, since = 0, saved = null, dirty = false, saving = null, edits = 0;
  const show = () => { const s = hold === 'loading' ? '' : hold || keep.state.error || ''; if (s !== state) { state = s; onState(s); } return s; };
  const shelve = async (t) => (t ? keep.shelf.put(label(t), t) : null);
  async function write() {
    clearTimer(timer); timer = null; if (hold) { show(); return false; }
    if (!tabs.clear()) { hold = 'behind'; show(); return false; }
    const t = text(), n = edits, done = () => { if (edits === n) dirty = false; }; since = 0; if (t === saved && !keep.state.error) { done(); show(); return true; } // until it is on disk it counts as unsaved: a window that hears of another one meanwhile must not drop it
    const ok = await keep.save(t, { mine: true }); // the stamp of another window can be a moment late, so the store itself looks whether it holds what this window knows
    if (ok === true && tabs.clear()) { saved = t; done(); tabs.wrote(); } else { dirty = true; if (ok) hold = 'behind'; } show(); return ok === true && !hold;
  }
  const save = () => (saving = Promise.resolve(saving).then(write, write));
  return {
    get state() { return state; }, get dirty() { return dirty; }, get hold() { return hold; },
    /** The drawing kept here. One that cannot be opened goes to the shelf, whole, before anything is saved in its place. */
    async open({ wait = 4000 } = {}) {
      tabs.start(); const got = await keep.load({ wait });
      if (!got) { hold = keep.state.unread ? 'unread' : ''; show(); return { doc: null, put: null, why: hold }; }
      try { const doc = read(got.text); hold = ''; saved = got.text; show(); return { doc, put: null, why: '' }; }
      catch (e) { const put = await shelve(got.text); hold = put || (await keep.setAside(got.text)) ? '' : 'damaged'; show(); return { doc: null, put, why: 'damaged', words: e.message, text: got.text }; }
    },
    /** After a failed read: try again, slowly. The drawing made meanwhile, mine(), goes to the shelf first; `room: false` when it does not fit there. */
    async again({ wait = 20000, mine = () => null } = {}) {
      if (hold !== 'unread') return { doc: null, why: '' };
      tabs.start(); const got = await keep.load({ wait }); if (!got) { if (!keep.state.unread) { hold = ''; show(); } return { doc: null, why: keep.state.unread ? 'unread' : '' }; }
      const own = mine(), put = own ? await shelve(own) : null; if (own && !put) return { doc: null, why: 'room', room: false };
      let doc; try { doc = read(got.text); } catch (e) { const kept = await shelve(got.text); if (kept) hold = ''; show(); return { doc: null, put: kept, why: 'damaged', words: e.message }; }
      hold = ''; saved = got.text; show(); return { doc, put, why: '' };
    },
    changed() {
      dirty = true; edits++; if (hold) { show(); return; } const t = now(); if (!since) since = t; clearTimer(timer);
      timer = setTimer(save, Math.max(0, Math.min(SOON, since + AT_LEAST - t)));
    },
    /** Save now: the page is being hidden, closed or reloaded. */
    flush() { if (!dirty) return Promise.resolve(!show()); return save(); },
    /** Another window has saved since this one did: nothing is saved here until one of the two is chosen. True when that is so. */
    behind() { if (hold === 'behind') return true; if (hold || tabs.clear()) return false; hold = 'behind'; clearTimer(timer); show(); return true; },
    /** This window's drawing stays; what the other one saved goes to the shelf first. False when there is no room for it. */
    async takeOver() {
      const mine = text(), got = await keep.load(); if (!got && keep.state.unread) return false; if (got && got.text !== mine && !(await shelve(got.text))) return false;
      tabs.start(); hold = ''; saved = null; dirty = true; return save();
    },
    /** The other window's drawing opens here; this one goes to the shelf first when it holds anything. */
    async giveWay(mine) {
      const put = mine ? await shelve(mine) : null; if (mine && !put) return { doc: null, room: false };
      tabs.start(); const got = await keep.load(); if (!got) return { doc: null, room: true };
      try { const doc = read(got.text); hold = ''; saved = got.text; dirty = false; show(); return { doc, put, room: true }; } catch (e) { return { doc: null, room: true, words: e.message }; }
    },
    /** Put the open drawing on the shelf because another takes its place. Resolves the entry, or null when it does not fit. */
    shelve,
    /** The person has this text as a file of their own. It is only kept here as the saved drawing when this window may save at all. */
    async exported(t) { if (hold || !tabs.clear()) return; if ((await keep.exported(t, { mine: true })) === 'other') { hold = 'behind'; dirty = true; } else if (!keep.state.error) { saved = t; tabs.wrote(); } show(); },
    /** The person let go of what could not be put away, so saving may go on. */
    release() { if (hold === 'damaged' || hold === 'unread') { hold = ''; dirty = true; show(); return save(); } return Promise.resolve(false); },
  };
}

/** Whether a drawing holds something a person would miss. */
export const hasWork = (d) => !!d && (d.pages.length > 1 || d.pages.some((p) => p.nodes.length || p.guides.length) || !!(d.params && d.params.length) || (d.name !== 'Untitled' && !!d.name));
/** What a drawing on the shelf is called, and how much is in it. */
export function shelfLabel(text, count) {
  try { const d = JSON.parse(text), n = (d.pages || []).reduce((s, p) => s + count(p.nodes || []), 0), pages = (d.pages || []).length; return { name: String(d.name || 'Untitled').slice(0, 80), info: `${n} ${n === 1 ? 'layer' : 'layers'}${pages > 1 ? `, ${pages} pages` : ''}` }; }
  catch (_) { return { name: 'A drawing that could not be read', info: 'Save it as a file' }; }
}
