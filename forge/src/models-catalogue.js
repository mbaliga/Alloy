// The model inventory: open-weight chat models in GGUF form, from the shared catalogue kept in the Nooz repository
// (ai-catalogue/models.json, https://github.com/mbaliga/nooz). A snapshot ships with Forge so the list works offline and on first run;
// "Update list" fetches the current file from GitHub only when the person presses it (Forge makes no other network call than the model
// endpoint they configured, and never one in the background). Only official, policy-safe releases are listed. Provenance (repository,
// file) is shown; sizes and filenames are the catalogue's, and a download should be verified by its own checksum.
import snapshot from './models-snapshot.json' with { type: 'json' };

export const CATALOGUE_URL = snapshot.rawUrl;
export const bundled = () => normalise(snapshot);

function normalise(j) {
  const models = (j.models || []).filter((m) => (m.kind === undefined || m.kind === 'LLM_GGUF') && m.policySafe !== false && m.id && m.name)
    .map((m) => ({ id: String(m.id), name: String(m.name), family: m.family || '', params: m.params || '', quant: m.quant || '', context: m.contextWindow || null, bytes: Number(m.sizeBytes) || 0,
      url: m.downloadUrl && /^https:\/\//.test(m.downloadUrl) ? m.downloadUrl : null, repo: m.hfRepo || '', file: m.hfFile || '', sha256: m.sha256 || null, verifiedAt: m.verifiedAt || '', note: m.note || '' }));
  return { updated: j.lastUpdated || '', source: j.source || CATALOGUE_URL, models };
}
/** Fetch the current catalogue. Call only from a button press. */
export async function fetchCatalogue(fetchFn = fetch) {
  const r = await fetchFn(CATALOGUE_URL, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error(`the catalogue answered ${r.status}`);
  const j = await r.json(); if (!j || !Array.isArray(j.models)) throw new Error('the catalogue file is not in the expected format');
  return normalise(j);
}
export const sizeText = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.round(b / 1e6) + ' MB');
/** The command that runs this model in Ollama (hf.co repositories are pulled by name and quantisation), or '' when the catalogue has no repository. */
export const ollamaCommand = (m) => (m.repo ? `ollama run hf.co/${m.repo}${m.quant ? ':' + m.quant : ''}` : '');
/** A rough fit for a device with `gb` of memory: a Q4 model needs about its file size plus ~1.5 GB. */
export const fits = (m, gb) => !gb || m.bytes + 1.5e9 <= gb * 1e9 * 0.8;
