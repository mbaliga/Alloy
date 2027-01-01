// The panel tabs (Layers, Params, Check, Inspect) as a keyboard and a screen reader know tabs: the arrows, Home and End move between them, one stop of the Tab key takes the
// strip, and each tab names the panel it opens. Which one is on is marked by src/spoken.js markOn.

/** The tab a key leads to, or -1 when the key is not for tabs. Goes round at both ends. */
export function nextTab(key, i, n) {
  if (!n) return -1;
  return key === 'ArrowRight' ? (i + 1) % n : key === 'ArrowLeft' ? (i + n - 1) % n : key === 'Home' ? 0 : key === 'End' ? n - 1 : -1;
}
/** One stop for the Tab key: the tab that is on, or the first when none is. */
export function oneStop(tabs) { const on = tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0]; for (const t of tabs) t.tabIndex = t === on ? 0 : -1; }

export function mountTabStrips(root = document) {
  root.querySelectorAll('.ptabs[role=tablist]').forEach((strip, s) => {
    const tabs = [...strip.querySelectorAll('[role=tab]')], seen = () => tabs.filter((t) => !t.hidden && t.offsetParent);
    for (const t of tabs) {
      const name = t.dataset.pane || t.dataset.sec, panel = root.querySelector(t.dataset.pane ? `#p-${name}` : '#insp'); t.id = t.id || `tab-${s ? 'i-' : ''}${name}`;
      if (panel) { t.setAttribute('aria-controls', panel.id); if (!panel.hasAttribute('role')) { panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', t.id); } }
    }
    strip.addEventListener('keydown', (e) => {
      const list = seen(), i = list.indexOf(e.target), n = i < 0 || e.ctrlKey || e.metaKey || e.altKey ? -1 : nextTab(e.key, i, list.length); if (n < 0) return;
      e.preventDefault(); list[n].click(); const to = seen().includes(list[n]) ? list[n] : [...root.querySelectorAll('.ptabs [role=tab][aria-selected=true]')].find((t) => t.offsetParent); if (to) to.focus(); // on a phone Inspect opens its own sheet, with a strip of its own
    });
    oneStop(tabs);
  });
}
