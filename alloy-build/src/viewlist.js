// Everything that changes how the building is shown and not what it is, in one place: the View button. A part of the app adds a switch with
// viewSwitch({ id, label, group: 'Building' | 'Ground' | 'Sky', on(), set(v), tip, more() }) and it is listed; `more` gives fields shown while it is on.
const list = []; let told = () => {};
export function viewSwitch(s) { const i = list.findIndex((x) => x.id === s.id); if (i < 0) list.push(s); else list[i] = s; told(); }
export const viewSwitches = () => ['Building', 'Ground', 'Sky'].map((g) => [g, list.filter((s) => (s.group || 'Building') === g && (!s.when || s.when()))]).filter(([, l]) => l.length);
export const onViewChange = (f) => { told = f; };
