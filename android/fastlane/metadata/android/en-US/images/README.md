# images/

Nothing is ready to upload. No store screenshot, feature graphic or Play icon exists.

## What exists in the repo (not copied here)

| File | What it is | Use in the listing |
|---|---|---|
| `android/branding/alloy-logo.png` | The supplied Alloy wordmark, 1100 x 1100 RGBA, also the launcher icon source | Cannot be the Play icon as is: Play wants 512 x 512, 32-bit PNG, no transparency. The repo does not record who made it or under what terms beyond the folder's AGPL-3.0 licence, so the owner must confirm before it is reused outside the app. |
| `android/marketing/alloy-a1-mini-plates-light.png`, `...-night.png` | Two captures from the app's renderer showing presentation-only plates | Not store screenshots (wrong shape, not a real screen flow, contain presentation geometry that is not in the printable scene). Licence not stated separately. Do not use. |

## Still needed

- `icon.png` 512 x 512, 32-bit PNG, no alpha
- `featureGraphic.png` 1024 x 500, no alpha
- `phoneScreenshots/` 2 to 8 images, taken on a real phone: the model library or an imported model in the viewport, the Prepare screen, the layer inspector, the export step, and the "unverified" warnings. Use only the Alloy-authored example models in `app/src/main/assets/models/`.

Never use the owner-supplied reference meshes (the private visual-review build) or any third-party model in a screenshot: this repository is public and those files have no redistribution rights.

Do not show a printer, a Bambu logo or Bambu Handy in any graphic. It would imply endorsement.
