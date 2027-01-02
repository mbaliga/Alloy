// The replies a person reads never show the names the program uses for its own steps ("set_part_type"), nor words written for the assistant
// ("Tell the user it needs unlocking"). Messages from the design model are also read by the assistant, which needs them exact, so they are
// turned into plain words here, on their way to the screen: say() in main.js, and what the rules answer (local-prompt.js, local-focus.js).

/** What each step is called in a sentence. */
export const STEP_WORDS = {
  add_button: 'adding a button', add_feature: 'adding a step', add_light_pipe: 'adding a light pipe', add_text: 'adding lettering', apply_style: 'applying the style', apply_template: 'adding the mount',
  clear_risk_history: 'clearing the risk history', delete_part: 'deleting the part', design_enclosure: 'designing the case', design_organic: 'making the organic shape', ext_set: 'saving the package\'s data',
  keep_from: 'keeping a piece of the original', move_feature: 'moving the step', move_part: 'moving the part', record_risk_revision: 'recording the risk check', remove_condition: 'removing the support or load',
  remove_feature: 'removing the step', remove_joint: 'removing the joint', remove_material: 'removing the material', remove_param: 'removing the parameter', remove_pcb_component: 'removing the part', remove_style: 'removing the style',
  remove_template: 'removing the mount', rename_body: 'renaming the body', rename_part: 'renaming the part', restore_part: 'bringing the part back', retype_feature: 'changing the kind of hole', rotate_part: 'turning the part',
  set_ambient: 'setting the surroundings', set_blend_primitive: 'changing the shape', set_body_color: 'colouring the body', set_body_material: 'setting the material', set_condition: 'setting a support or load', set_duty: 'setting the use',
  set_enclosure_stations: 'changing the case\'s cross-sections', set_extension: 'switching the package', set_joint: 'setting the joint', set_limit: 'setting the limit', set_material: 'setting the material', set_param: 'changing the parameter',
  set_part_clearance: 'giving the part more room', set_part_locked: 'locking the part', set_part_role: 'setting what the part is', set_part_shapes: 'reading the part\'s shape', set_part_type: 'setting the part\'s type', set_part_visible: 'showing or hiding the part',
  set_path_point: 'moving the path point', set_pcb_component: 'changing the part', set_port: 'changing the opening', set_section: 'changing the cross-section', set_setting: 'changing the setting', set_use: 'setting the use', set_warp: 'bending the body',
  split_part: 'splitting the part', update_feature: 'changing the step',
};
const NAMES = Object.keys(STEP_WORDS).sort((a, b) => b.length - a.length).join('|');
const ASIDE = new RegExp(`\\s*\\((?:run |use )?(?:${NAMES})\\b[^()]*\\)`, 'g'), LEAD = new RegExp(`(^|[:.!✕] ?)(${NAMES}): `, 'g'), ANY = new RegExp(`(?<![\\w"“])(${NAMES})(?![\\w"”])`, 'g');
const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// what the program says to itself when a step of its own fails ("x is not a function"): never on a card
const PROGRAM = /(^|✕ |[:;,.] )(?:(?:[\w$.()|[\]]+|\(.{0,80}?\)[\w$.]*) is not (?:a function|iterable|defined|a constructor)(?: \([^)]*\))?|Cannot (?:read|set) propert(?:y|ies) (?:of|'[^']*' of) (?:undefined|null)(?: \([^)]*\))?|[\w$.]+ (?:is undefined|is null)(?=\.|$)|Maximum call stack size exceeded|Invalid array length|null is not an object(?: \([^)]*\))?|undefined is not an object(?: \([^)]*\))?)/g;
/** The same message in words for a person. */
export function plainReply(text) {
  if (typeof text !== 'string') return text;
  return text.replace(PROGRAM, (m, lead) => `${lead}${/[.!✕]\s*$|^$/.test(lead) ? 'T' : 't'}hat did not work`)
    .replace(/\blocked by the user(?: \([^)]* lock\))?(?:(?: —|:|,) (?:cannot|and this)\b[^.\n]*)?(?:\. ?Tell the user it needs unlocking)?(?=\.|$)/g, 'locked: unlock it first')
    .replace(/\blocked by the user\b/g, 'locked')
    .replace(ASIDE, '')
    .replace(LEAD, '$1')
    .replace(ANY, (m, n, i, all) => (i === 0 || /[.!✕] $/.test(all.slice(0, i)) ? cap1(STEP_WORDS[n]) : STEP_WORDS[n]));
}
/** A plan's answer in words for a person. */
export const plainPlan = (r) => (r && r.say ? { ...r, say: plainReply(r.say) } : r);
