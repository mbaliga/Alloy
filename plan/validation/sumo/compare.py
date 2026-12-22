"""Runs SUMO (Eclipse, EPL-2.0, installed separately: pip install eclipse-sumo) on the network and trips export.mjs wrote, and prints both results.
SUMO is only a yardstick here: Plan does not contain or ship any of it. Usage: python compare.py <dir> [<sumo bin dir>]"""
import json, os, subprocess, sys, statistics as st, xml.etree.ElementTree as ET
d = sys.argv[1]; b = sys.argv[2] + '/' if len(sys.argv) > 2 else ''
plan = json.load(open(f'{d}/plan.json')); f = lambda n: os.path.join(d, n)
q = lambda *a: subprocess.run(a, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
q(b + 'netconvert', '-n', f('n.nod.xml'), '-e', f('n.edg.xml'), '-x', f('n.con.xml'), '-o', f('net.xml'), '--no-turnarounds', '--offset.disable-normalization', '--tls.default-type', 'static', '--junctions.join', 'false', '--no-warnings', *(['--lefthand'] if plan['left'] else []))
# the same signal plans as Plan's
plans = {p['id']: p for p in json.load(open(f('plans.json')))}; links = {}
for c in ET.parse(f('net.xml')).getroot().iter('connection'):
    if c.get('tl'): links.setdefault(c.get('tl'), {})[int(c.get('linkIndex'))] = (c.get('from'), c.get('to'))
with open(f('tl.add.xml'), 'w') as o:
    o.write('<additional>\n')
    for j, p in plans.items():
        L = links.get(j)
        if not L: continue
        far = {tuple(x) for x in p['far']}; o.write(f'<tlLogic id="{j}" type="static" programID="plan" offset="{-p["offset"]}">\n')
        for ph in p['phases']:
            g = ''.join(('g' if L[i] in far else 'G') if L[i][0] in ph['links'] else 'r' for i in sorted(L)); o.write(f'<phase duration="{ph["green"]}" state="{g}"/><phase duration="{p["amber"]}" state="{g.replace("G", "y").replace("g", "y")}"/><phase duration="{p["red"]}" state="{"r" * len(g)}"/>\n')
        o.write('</tlLogic>\n')
    o.write(f'<edgeData id="e" file="{os.path.abspath(f("edges.xml"))}" begin="{plan["warm"]}" end="{plan["secs"]}"/>\n</additional>')
q(b + 'sumo', '-n', f('net.xml'), '-r', f('r.rou.xml'), '-a', f('tl.add.xml'), '--tripinfo-output', f('trips.xml'), '--tripinfo-output.write-unfinished', '-e', str(plan['secs']), '--no-step-log', '--no-warnings', '--time-to-teleport', '300', '--statistic-output', f('stat.xml'))
done = [t for t in ET.parse(f('trips.xml')).getroot() if float(t.get('depart')) - float(t.get('departDelay')) >= plan['warm'] and float(t.get('arrival')) >= 0]
tt = st.mean(float(t.get('duration')) + float(t.get('departDelay')) for t in done); n = len(done) / ((plan['secs'] - plan['warm']) / 3600)
fl = [0.0] * len(plan['flows']); sp = [0.0] * len(fl); h = (plan['secs'] - plan['warm']) / 3600; dist = sec = 0
for e in ET.parse(f('edges.xml')).getroot().iter('edge'):
    i = int(e.get('id')[1:]); fl[i] = (float(e.get('entered', 0)) + float(e.get('departed', 0))) / h; sp[i] = float(e.get('speed', 0) or 0) * 3.6; s = float(e.get('sampledSeconds')); sec += s; dist += s * float(e.get('speed', 0) or 0)
a, c = plan['flows'], fl; k = [i for i in range(len(a)) if a[i] + c[i] > 20]; geh = [((2 * (a[i] - c[i]) ** 2) / (a[i] + c[i])) ** 0.5 for i in k]
tele = ET.parse(f('stat.xml')).getroot().find('teleports').get('total')
print(json.dumps(dict(asked=round(plan['asked']), trips=[round(plan['trips']), round(n)], time_s=[round(plan['time'], 1), round(tt, 1)], speed_kmh=[round(plan['speed'], 1), round(dist / sec * 3.6, 1)], left=[plan['gaveUp'], int(tele)], geh_under_5=round(sum(g < 5 for g in geh) / max(1, len(geh)), 3), links=len(k))))
