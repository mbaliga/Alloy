// The Models dialog: how prompts are read (cloud key, local server, the device's own model, or no model) and the inventory of open
// GGUF models. On the web a model is used through a local server (Ollama, LM Studio, llama.cpp); in the iOS and Android app it can
// also be downloaded and run on the device (src/device-model.js). Opens from Settings.
import { confirmDialog } from './confirm.js';
import { bundled, fetchCatalogue, sizeText, ollamaCommand, fits } from './models-catalogue.js';
import { deviceModel } from '../../packages/core/src/device-model.js';
import { PROVIDERS } from '../../packages/core/src/ai.js';

export function mountModels({ h, $, S, say, applyCfg, blip }) {
  const dlg = $('#modelsdlg'); if (!dlg) return { open() {} };
  let cat = bundled(), note = '', dev = null, devStatus = null, busy = '', ram = (navigator.deviceMemory || 0), progress = {};
  const body = $('#models-body');

  async function refreshDevice() {
    dev = deviceModel(); devStatus = null;
    if (dev) { try { devStatus = await dev.status(); } catch (e) { devStatus = { error: String(e.message || e) }; } }
    render();
  }
  const deviceBlock = () => {
    if (!dev) return h('p', { class: 'note' }, 'Not available in the browser. In the iOS and Android apps this lists the model your phone already has and the models you download.');
    if (!devStatus) return h('p', { class: 'note' }, 'Checking…');
    if (devStatus.error) return h('p', { class: 'note' }, devStatus.error);
    const sys = devStatus.system || {};
    return h('div', { class: 'mrows' },
      h('div', { class: 'mrow' }, h('div', { class: 'mn' }, h('b', {}, sys.name || 'Built-in model'), h('small', {}, sys.available ? 'The model that comes with this phone' : (sys.reason || 'Not available on this device'))),
        h('button', { class: 'chip', type: 'button', disabled: !sys.available, onclick: () => { applyCfg({ provider: 'device', model: 'system', base: '', key: '' }); say('Using the model built into this device.'); blip(900); render(); } }, S.cfg.provider === 'device' && S.cfg.model === 'system' ? 'In use' : 'Use')));
  };
  const rowFor = (m) => {
    const got = devStatus && (devStatus.downloaded || []).some((d) => d.id === m.id), pr = progress[m.id];
    const use = h('button', { class: 'chip', type: 'button', onclick: () => { applyCfg({ provider: 'device', model: m.id, base: '', key: '' }); say(`Using ${m.name} on this device.`); blip(900); render(); } }, S.cfg.provider === 'device' && S.cfg.model === m.id ? 'In use' : 'Use');
    const acts = [];
    if (dev && got) acts.push(use, h('button', { class: 'chip', type: 'button', onclick: async () => { if (!await confirmDialog({ title: 'Remove model', confirmLabel: 'Remove', lose: [`${m.name} from this device`], note: 'You can download it again.' })) return; try { await dev.remove({ id: m.id }); } catch (e) { note = String(e.message || e); } await refreshDevice(); } }, 'Remove'));
    else if (dev && m.url) acts.push(h('button', { class: 'chip', type: 'button', disabled: busy === m.id, onclick: async () => { busy = m.id; render(); try { await dev.download({ id: m.id, url: m.url, sha256: m.sha256 }); note = ''; } catch (e) { note = String(e.message || e); } busy = ''; await refreshDevice(); } }, busy === m.id ? (pr ? Math.round(pr * 100) + '%' : 'Downloading…') : 'Download'));
    const cmd = ollamaCommand(m);
    if (cmd) acts.push(h('button', { class: 'chip', type: 'button', title: cmd, onclick: async () => { try { await navigator.clipboard.writeText(cmd); note = `Copied: ${cmd}`; } catch (_) { note = cmd; } render(); } }, 'Copy Ollama command'));
    if (!dev && m.url) acts.push(h('a', { class: 'chip', href: m.url, target: '_blank', rel: 'noopener noreferrer' }, 'GGUF file'));
    return h('div', { class: 'mrow' + (fits(m, ram) ? '' : ' big') },
      h('div', { class: 'mn' }, h('b', {}, m.name), h('small', {}, [m.params, m.quant, sizeText(m.bytes), m.context ? `${m.context / 1024}k context` : ''].filter(Boolean).join(' · ') + (fits(m, ram) ? '' : ' · may be too big for this device'))),
      h('div', { class: 'macts' }, ...acts));
  };
  function render() {
    body.textContent = '';
    const cur = PROVIDERS[S.cfg.provider] ? PROVIDERS[S.cfg.provider].label : S.cfg.provider;
    body.append(
      h('p', { class: 'note' }, 'In use: ', h('b', {}, cur + (S.cfg.model && ['local', 'device'].includes(S.cfg.provider) ? ' · ' + S.cfg.model : ''))),
      h('div', { class: 'chips' },
        h('button', { class: 'chip', type: 'button', onclick: () => { applyCfg({ provider: 'rules', model: '', base: '', key: '' }); say('No model: your words are read by rules. Analyses never need a model.'); render(); } }, 'No model'),
        h('button', { class: 'chip', type: 'button', onclick: () => { applyCfg({ provider: 'local', base: 'http://localhost:11434/v1', model: S.cfg.model && S.cfg.provider === 'local' ? S.cfg.model : '', key: '' }); render(); } }, 'Ollama'),
        h('button', { class: 'chip', type: 'button', onclick: () => { applyCfg({ provider: 'local', base: 'http://localhost:1234/v1', model: S.cfg.provider === 'local' ? S.cfg.model : '', key: '' }); render(); } }, 'LM Studio'),
        h('button', { class: 'chip', type: 'button', onclick: () => { applyCfg({ provider: 'local', base: 'http://localhost:8080/v1', model: S.cfg.provider === 'local' ? S.cfg.model : '', key: '' }); render(); } }, 'llama.cpp server')),
      h('p', { class: 'note' }, 'A local server needs its model name in Settings > Model. Any OpenAI-compatible endpoint works.'),
      h('h3', {}, 'This device'), deviceBlock(),
      h('h3', {}, 'Open models (GGUF)'),
      h('p', { class: 'note' }, `List from the Nooz catalogue, updated ${cat.updated || 'unknown'}. Official releases only. Check a download against its own checksum.`),
      h('div', { class: 'mrows' }, cat.models.map(rowFor)),
      h('div', { class: 'dact' }, h('button', { class: 'chip', type: 'button', disabled: busy === 'cat', onclick: async () => { busy = 'cat'; render(); try { cat = await fetchCatalogue(); note = `Updated: ${cat.models.length} models.`; } catch (e) { note = 'Could not update the list: ' + String(e.message || e); } busy = ''; render(); } }, 'Update list from GitHub')),
      note ? h('p', { class: 'note', role: 'status' }, note) : null);
  }
  if (deviceModel() && deviceModel().onProgress) { try { deviceModel().onProgress((e) => { progress[e.id] = e.total ? e.done / e.total : 0; render(); }); } catch (_) { /* optional */ } }
  return { open() { note = ''; render(); dlg.showModal(); refreshDevice(); } };
}
