# PL-2 · Alloy Plan, stage P1 "Trust it"

Branch `claude/alloy-plan-start-2acb6d` (draft #94), now on `main`. Asked for by the owner on 23 Dec 2026: "Put both under Forge's paid licence and start the next stage".

## Done list

| Done item | Status | Proof |
| --- | --- | --- |
| `plan/` under the Alloy Paid Commercial Licence | MET | `plan/LICENSE`, `check-licences.py`, `LICENSING.md`, `README.md` |
| Better give-way model | MET | Set to the HCM gap figures for joining, crossing and turning off. Against SUMO, trips through a busy crossing are now 4 to 22 % faster, from 13 to 34 %. Agreement on already jammed streets fell a little: `plan/validation/RESULTS.md` |
| Tuning from a user's own counts | MET on a made-up truth | `plan/validation/recover.mjs`, "tuning finds hidden traffic and drivers again". Only a person can enter a count; the assistant cannot |
| Second source for buildings | MET with made-up files, **no real download opened** | `plan/test/count.test.mjs`. This sandbox cannot reach Google, Microsoft or Overture. The user opens a file; nothing is fetched |
| One-page counting sheet | MET | `plan/docs/counting-sheet.html`, prints on one A4 page |
| One real junction within GEH 5 on 85 % of turns, published either way | **NOT MET** | Waits for a count from a real junction |

## Commands

From `plan/`: `npm test` (46 pass), `npm run validate` (15 figures inside their bands), `node validation/recover.mjs`, `npm run test:ui` (7 pass).

## Known limits

- A count tunes one junction at a time. A second count at another junction is kept, and tuning to it replaces the first tuning.
- U-turns are not modelled. The sheet asks to count them as right turns.
- Google's files cover large squares and can be very big. They are read as a stream and only the open area is kept, but a full one has not been tried on a phone.
