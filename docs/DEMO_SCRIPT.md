# Alloy Forge client demo: script and known gaps

Flow: import a PCB assembly STEP (with the old case) → see it → design the enclosure in a chosen style, keeping the old case's clamp → checks → heat with per-part temperatures → printable report → 3MF for a Bambu A1 mini. The same flow runs headless as `forge/test_ui_golden.mjs` (desktop and phone) on a file built in code; use your own STEP only on your own machine and never commit it.

## Ten-line script
0. Before the audience arrives, set the model (Settings is the gear at the right end of the bottom status bar; on a phone it sits behind the bar's "..." button). AI provider, one of: **Claude (built in)**, hosted page only, no key (the default for the demo on forge.asystemofcells.com); **Anthropic**, paste your API key into "API key" and tick "Remember key on this device" if you want it kept (it stays in this browser and goes only to the endpoint shown); **Alloy credits**, type the access code; **No model**, which reads plain words by rules. Check the model name, press Done, and run one throwaway prompt to see a reply. Every step below except 6 (the prompt) works with No model.
1. Open forge.asystemofcells.com. Say: nothing leaves the browser except the model call you configured; every step except the prompt works with no AI.
2. Import → Assembly STEP: pick the board-plus-case file. Layers lists every solid separately; the old case is tagged as the case and drawn faint. Click its lid: rename, hide, move and delete are on its row.
3. Open Design enclosure, choose the style (monolith, bullet or cell), press design. The shell and cap appear around the board with connector openings.
4. Select the old case's lid, press Keep a region…, set the box over the clamp so it overlaps the new wall by about 1 mm, press Keep it. A locked "Kept from …" feature appears and the shell carries the clamp. Undo removes it.
5. Open Check: the exact scorecard, kept region included. Say: sampled rows are advisory, the exact rows decide.
6. With a model set, type "make it smaller" or press Point at a part and say what to change. The AI only returns typed ops; locks hold.
7. Heat 3D needs no setup. In the reply card tap More analyses (or open the Analysis tab) and pick Heat 3D from the picker; it switches itself on ("Switching on Heat 3D…"), then choose quality draft for a quick pass (normal for the real thing) and Run. Heat is the quick estimate; Heat 3D is slower and more detailed, and after a Heat run the reply offers See it in 3D. Show per-part temperatures, hottest first, and any mount warnings. Say: estimate; board power is assumed unless you set it.
8. Export → Report (.html): renders, scorecard, size against the old case, heat result with its label. Print → Save as PDF.
9. Export → 3MF (print plate): the reply lists each body and its orientation (shell rear face down).
10. Open the 3MF in Bambu Studio for the A1 mini and check the orientation. Export is the up-arrow in the top-right cluster; on a phone it sits behind the cluster's "..." button.

## Layout in one breath (so you can find things on stage)
- Top left: name. Top right: undo, redo, new, template, analyze, export, import, kernel. Left card: Layers, Params, Check (one fixed size on Model and Analysis). Right edge, middle: navigation bar (orbit, pan, zoom, centre). Bottom right, one gap above the page bar: the axes triad (click ISO for the default view). Bottom: prompt and tools, then the page bar: MODEL, LOOPS, ANALYSIS on the left, status items (units, projection, grid, snap, kernel, theme, sound, settings) on the right. Hover an icon, or long-press on touch, for its name.
- Press ? for the Shortcuts dialog: search, rebind, reset, export. Settings can switch the vignette edges, the orientation triad and the Loops glow off.
- Select any object and press Move or Rotate: it gets a gizmo, or a one-line reason why not (locked, hidden, reference only) with an Unlock or Show button.
- Pop-out: drag an unselected tab (say ANALYSIS) up out of the bar: it becomes a window over the current page and the tab shows a dot. Pop in docks it back; selecting the tab makes it the main page. Shift+Enter on a tab does the same from the keyboard.
- LOOPS tab: the loop graph on a dot grid, the model in a window (the MODEL tab popped out), a Canvas | List switch (newest first).

## Known gaps (say these out loud)
- Heat numbers are built-in estimates, not validated. Board power is assumed (1 W) unless you set it. Draft quality (3 mm voxels) can lose a thin board's heat source and show a flat 25 °C with a warning: use normal.
- The kept clamp is a copy of the old geometry, not re-fitted; the box must overlap the new wall by about 1 mm, otherwise it floats free (a warning appears). The box is in the enclosure frame, not the STEP frame, and is not re-mapped if you turn the assembly afterwards. The AI cannot see sub-features of the old case, so for a precise clamp adjust the box by hand.
- Hand edits to enclosure stations are dropped by the next design_enclosure.
- Insert direction (top or bottom) and click-a-face-to-add-a-mount are not built. Connectors on top or bottom faces get no opening; rear and side connectors do.
- The report is HTML (print to PDF). The 3MF is plain core 3MF: no slicer profile, supports or Bambu plate settings; parts are packed by bounding box, so check orientation before printing. Mass is plastic volume times density, with no infill or slicer walls.
- The loop sees pictures only with Anthropic, Alloy credits or OpenAI-compatible providers; other providers get text. The first loop round has no picture.
- Per-part temperatures treat each part as one lumped block; limits are shown only if the part has one set, and there is no UI to set it yet.
- Split of a single-solid part is refused; a STEP that fuses the board and parts into one solid cannot be separated.
- Airflow does not give a usable answer within 30 s (several minutes on the starter, and an invalid dead-air result on an imported enclosure); do not demo it live. Heat is 1-5 s, Heat 3D about 10 s, Strength about 40 s.
- The simple Heat and Heat 3D can disagree on the same design (Heat may say 'looks fine' where Heat 3D says too hot); say which one you are showing.
- With no key set, free-form requests are read by simple rules and may do nothing; Settings opens on provider 'Anthropic' with an empty key even though the app is running with no AI.
- The golden-path test and screenshots use a generated file, not a real board. Run the real file once before the demo.
- Every edit rebuilds the whole model: on the real board with honeycomb vents and the clamp a rebuild can take minutes (measured 5-25 s on the generated file under load). Do not edit live while a build is running; wait for "building" to clear.
- Dragging a gizmo on a B-rep body does not show a live preview; the shape updates when you let go.
- A part you rotate with the gizmo is approximated by a box for keep-outs; redesign the enclosure afterwards. Parts kept by tag cannot be rotated.
- The Loops page keeps its run activity in this browser only, not in the project file; a reload keeps summaries, not the outcome models.
