# Alloy Forge client demo: script and known gaps

Flow: import a PCB assembly STEP (with the old case) → see it → design the enclosure in a chosen style, keeping the old case's clamp → checks → heat with per-part temperatures → printable report → 3MF for a Bambu A1 mini. The same flow runs headless as `forge/test_ui_golden.mjs` (desktop and phone) on a file built in code; use your own STEP only on your own machine and never commit it.

## Ten-line script
1. Open forge.asystemofcells.com. Say: nothing leaves the browser; no AI is needed for any step below.
2. Import → Assembly STEP: pick the board-plus-case file. Layers lists every solid separately; the old case is tagged as the case and drawn faint.
3. Click the old case's lid in Layers. Rename, hide, move and delete are on its row; the part highlights in the view.
4. Open Design enclosure, choose the style (monolith, bullet or cell), press design. The shell and cap appear around the board with connector openings.
5. Select the old case's lid, press Keep a region…, set the box over the clamp so it overlaps the new wall by about 1 mm, press Keep it. A locked "Kept from …" feature appears; the shell now carries the clamp. Undo removes it.
6. Open Check: the exact scorecard, kept region included. Say: sampled rows are advisory, the exact rows decide.
7. Analyze → Heat 3D, quality normal (not draft), Run. Show per-part temperatures (hottest first) and the mount warnings if any. Say: estimate, and board power is labelled assumed unless you set it.
8. Optional, with a model configured: prompt "make it smaller" or point at a part (Point at a part) and say what to change; the AI only returns typed ops and locks hold.
9. Export → Report (.html): renders, scorecard, size against the old case, heat result with its label. Print → Save as PDF.
10. Export → 3MF (print plate): the reply lists each body and its orientation (shell rear face down); open in Bambu Studio for the A1 mini. On a phone, Export is behind the header's overflow button.

## Known gaps (say these out loud)
- Heat numbers are built-in estimates, not validated. Board power is assumed (1 W) unless you set it. Draft quality (3 mm voxels) can lose a thin board's heat source and show a flat 25 °C with a warning: use normal.
- The kept clamp is a copy of the old geometry, not re-fitted; the box must overlap the new wall by about 1 mm, otherwise it floats free (a warning appears). The box is in the enclosure frame, not the STEP frame, and is not re-mapped if you turn the assembly afterwards. The AI cannot see sub-features of the old case, so for a precise clamp adjust the box by hand.
- Hand edits to enclosure stations are dropped by the next design_enclosure.
- Insert direction (top or bottom) and click-a-face-to-add-a-mount are not built. Connectors on top or bottom faces get no opening; rear and side connectors do.
- The report is HTML (print to PDF). The 3MF is plain core 3MF: no slicer profile, supports or Bambu plate settings; parts are packed by bounding box, so check orientation before printing. Mass is plastic volume times density, with no infill or slicer walls.
- The loop sees pictures only with Anthropic, Alloy credits or OpenAI-compatible providers; other providers get text. The first loop round has no picture.
- Per-part temperatures treat each part as one lumped block; limits are shown only if the part has one set, and there is no UI to set it yet.
- Split of a single-solid part is refused; a STEP that fuses the board and parts into one solid cannot be separated.
- Tabs (Design / Analysis / Loops) are not built; the page keeps the current layout.
- The golden-path test and screenshots use a generated file, not a real board. Run the real file once before the demo.
