# Alloy learning-asset manifest

## `learn/first-layer-hotend-v1.webp`

- **Asset ID:** `scene-first-layer-hotend-v1`
- **Used by:** `start-inspect`, `first-layer`, `symptom-plate-residue`, and
  `faq-slicing`
- **Type:** existing bundled explanatory illustration, offline WebP
- **SHA-256:** `814259fb4e79320196dfa79bd185c2124d083510247f66f20514b8fda995ca4c`
- **Size:** 955 × 1024 px, RGBA WebP, 85,356 bytes
- **Alt text:** “A generic hotend lays a single orange filament line on a dark
  build plate.”
- **Review status:** visually inspected; image is illustrative, not a slice,
  safety check, diagnosis, or print-success prediction
- **Rights/provenance:** source/master and usage-rights record are not present
  in the repository; confirm before release claims about ownership

## `learn/material-feed-route-v1.webp`

- **Asset ID:** `scene-material-feed-route-v1`
- **Used by:** `start-recipe`, `start-material`, `materials-basics`,
  `symptom-feed-route`, `symptom-runout`, `symptom-moisture`, and
  `faq-spools`
- **Type:** existing bundled explanatory illustration, offline WebP
- **SHA-256:** `85172a3c8e17be7a05dd5089ca2d5cf51d47c01acffe7b4db986abc9d3c0f00b`
- **Size:** 853 × 1024 px, RGB WebP, 43,592 bytes
- **Alt text:** “An orange filament spool feeds a generic hotend above a
  dark grid.”
- **Review status:** visually inspected; illustration cannot prove spool
  compatibility, material condition, feed route, or printer readiness
- **Rights/provenance:** source/master and usage-rights record are not present
  in the repository; confirm before release claims about ownership

## `learn/build-plate-boundary-v1.webp`

- **Asset ID:** `scene-build-plate-boundary-v1`
- **Used by:** `start-place`, `concept-model`, `faq-import-printable`, and
  `faq-printer-profile`
- **Type:** original generated explanatory illustration, offline WebP
- **Source/master:** built-in Image Generation output, generated 2026-10-07;
  original retained in the Codex generated-image store
- **SHA-256:** `1f0c3a5ca48dbd3c8c2805f2c51af955a5baef01c7ad939b5dbbb34724d5ec81`
- **Size:** 512 × 512 px, RGB WebP, 11,222 bytes
- **Alt text:** “An orange sample model centered within the printable boundary
  on a dark build plate.”
- **Review status:** conceptual artwork; it does not prove physical fit,
  clearance, adhesion, printer identity, or print success
- **Rights/provenance:** Alloy-owned generated artwork; no third-party brand,
  logo, UI, or reference image was used

### Generation brief

> Square offline learning illustration of a small generic desktop 3D-printer
> build plate in three-quarter view, with a simple orange cube centered within
> the printable outline. Premium precise friendly 3D product rendering, warm
> ivory background, matte charcoal plate, restrained bright orange accent,
> subtle contact shadow and no text, labels, logos, or watermark. Conceptual
> only; staying inside the outline does not prove print safety.

### Acceptance constraints

- Native article copy retains the caveat that visual fit does not prove
  physical clearance, adhesion, or print success.
- The image must never be used as evidence that an object fits a selected
  printer profile; the app's measured bounds and profile remain authoritative.


This manifest records project-bound learning artwork. It is deliberately kept
separate from printer qualification evidence: an illustration may clarify a
boundary, but it never proves a printer state, material condition, or print.

## `learn/printer-phone-recovery-v1.webp`

- **Asset ID:** `scene-printer-phone-recovery-v1`
- **Used by:** `connection-not-confirmed`, `symptom-export-rejected`,
  `symptom-printer-busy`, `symptom-app-interrupted`, `faq-send-share`, and
  `faq-unsafe`
- **Type:** original generated explanatory illustration, offline WebP
- **Source/master:** built-in Image Generation output, generated 2026-09-29;
  non-project exploratory master remains in the Codex generated-image store
- **SHA-256:** `07d5dfa751a57f24762c4b738891abd5304c797a6cb8a9153b07ecec8ec51843`
- **Size:** 1024 × 1024 px, RGB WebP, 34,086 bytes
- **Alt text:** “A generic idle 3D printer and a blank phone separated by
  teal wireless arcs, showing that connection state needs review.”
- **Review status:** visual/source review pending a named human reviewer;
  shipped only as explanatory artwork, never as a printer-state assertion
- **Light/dark treatment:** light original; dark mode uses the native card
  surface and this image must retain a 4.5:1 surrounding text contrast
- **Reduced motion:** static; the image contains no implied motion requirement
- **Rights/provenance:** Alloy-owned generated artwork; no third-party brand,
  logo, UI, or reference image was used

### Generation brief

> A single square premium 3D illustration of a generic unbranded desktop FDM
> printer and a blank unbranded smartphone, standing apart on a smooth
> warm-white boundaryless stage, connected only by three soft teal wireless
> arcs and a localized faint grid/bloom below them. The printer is idle and
> safe, with a small neutral printed cube on its plate. No writing, letters,
> numbers, checkmarks, crosses, app UI, logos, recognizable device brands,
> watermarks, characters, hands, smoke, fire, or unsafe maintenance depiction.

### Acceptance constraints

- Native UI copy states `Printer state not confirmed`; the picture may not be
  used as a connected/paired success indicator.
- The blank phone is intentional. It must not acquire generated or baked UI.
- A future dark asset may replace this file only as a new version with its own
  checksum, review record, and explicit contrast check.


## `learn/first-layer-adhesion-v1.webp`

- **Asset ID:** `scene-first-layer-adhesion-v1`
- **Used by:** `symptom-not-sticking`
- **Type:** original generated explanatory illustration, offline WebP
- **Source/master:** built-in Image Generation output, generated 2026-10-13;
  original master remains in the Codex generated-image store
- **SHA-256:** `9744de32cf9ca8a1de6df8d0bd00fe824c9a4df1d276574c58194be10c1149ae`
- **Size:** 512 × 512 px, RGB WebP, 31,020 bytes
- **Alt text:** “Two orange first-layer test patches on a dark textured plate:
  one continuous and evenly spaced, the other separated and lifting at an edge.”
- **Review status:** generated artwork visually inspected; technical/source
  review remains pending a named human reviewer. The image illustrates
  symptoms, not a remote diagnosis or guaranteed cause.
- **Light/dark treatment:** warm ivory field with dark plate and orange
  filament; keep the image at native aspect ratio and maintain surrounding
  text contrast in both app themes
- **Reduced motion:** static
- **Rights/provenance:** Alloy-owned generated artwork; no third-party brand,
  logo, UI, or reference image was used

### Generation brief

> Square 3D educational render comparing a successful first layer and an
> early failed first layer on one dark charcoal PEI plate. On the left, bright
> orange extrusion lines are continuous, gently flattened, evenly spaced and
> fully adhered. On the right, lines are visibly separated and one edge curls
> slightly upward. Warm near-white studio background, subtle plate grid,
> soft shadow, crisp phone-card composition. No words, labels, logos, UI,
> watermark, hands, printer parts, or extra objects.

### Acceptance constraints

- Article copy must say that the illustration shows possible symptoms, not a
  cause Alloy can diagnose remotely.
- The illustration cannot replace inspection of the selected printer, plate,
  material and recipe, and it never qualifies a profile or predicts success.
- Do not depict touching a hot plate/nozzle or prescribe temperature changes.
- Any replacement must be versioned, re-reviewed, and re-hashed.


## `learn/first-layer-symptoms-v1.webp`

- **Asset ID:** `scene-first-layer-symptoms-v1`
- **Used by:** `symptom-first-layer-gaps`, `symptom-first-layer-bunched`, and
  `symptom-warping`
- **Type:** original generated explanatory illustration, offline WebP
- **Source/master:** built-in Image Generation output, generated 2026-10-18;
  original retained in the Codex generated-image store
- **SHA-256:** `fb8823a477bc4f7a142d6a8bbf6933aaf4c7286bc46d2e680cd541484f16730a`
- **Size:** 768 × 512 px, RGB WebP, 86,334 bytes
- **Alt text:** “Four close-up first-layer outcomes on a dark build plate:
  smooth attached lines, separated lines, material bunched at the nozzle, and
  a patch curling up at one corner.”
- **Review status:** visually inspected; technical/source review remains
  pending a named human reviewer. It illustrates possible symptoms, not causes
  Alloy can identify remotely.
- **Light/dark treatment:** warm-white studio surround, dark plate, orange
  filament; preserve native aspect ratio in both themes
- **Reduced motion:** static
- **Rights/provenance:** Alloy-owned generated artwork; no third-party brand,
  logo, UI, or reference image was used

### Generation brief

> A premium photorealistic 3D-rendered 2×2 visual guide showing four distinct
> FDM first-layer outcomes: smooth attached orange lines, gaps between lines,
> filament bunching beneath a nozzle, and one patch corner curling from a dark
> textured PEI plate. Warm-white background, charcoal plate, orange PLA and
> restrained blue nozzle, no labels, text, arrows, logos, or watermark.

### Acceptance constraints

- The article copy identifies possible visual patterns but does not diagnose
  the cause or prescribe hotend, plate, or temperature changes.
- Never present this artwork as a slice, proof of profile compatibility, or
  predictor of print success.
- Any replacement must be versioned, reviewed, and re-hashed.


## `learn/support-styles-v1.webp`

- **Asset ID:** `scene-support-styles-v1`
- **Used by:** `concept-supports`, `symptom-bridge-droop`, and `faq-supports`
- **Type:** original generated explanatory illustration, offline WebP
- **Source/master:** built-in Image Generation output, generated 2026-10-13;
  original master remains in the Codex generated-image store
- **SHA-256:** `b8534d7406bcbfce69420f68825b8c89a2e532362fb54b357320b7e300272a4c`
- **Size:** 512 × 512 px, RGB WebP, 10,496 bytes
- **Alt text:** “A simple orange overhang shown on two plates, held up by gray
  straight-grid supports on one and a branched tree support on the other.”
- **Review status:** visually inspected; technical/source review remains
  pending a named human reviewer. This is a conceptual comparison, not a
  claim that either support mode is available or qualified in Alloy.
- **Light/dark treatment:** warm ivory field, charcoal plates, orange model,
  muted gray supports; preserve native aspect ratio in both themes
- **Reduced motion:** static
- **Rights/provenance:** Alloy-owned generated artwork; no third-party brand,
  logo, UI, or reference image was used

### Generation brief

> Square 3D educational render comparing two support styles beneath an orange
> FDM overhang: neat gray straight support pillars with a sparse lattice on
> one fully visible charcoal PEI plate, and one smooth gray branched tree
> support under the same orange part on a second fully visible plate. Warm
> near-white background, subtle grid, soft shadows, generous margin, no text,
> labels, logos, UI, watermark, hands, tools, or printer parts.

### Acceptance constraints

- The accompanying article must state that the image explains a concept; it
  is not a slicer output or compatibility/qualification indicator.
- Never infer that Alloy can produce either support type or that a pictured
  style will work for a specific model, material, plate, or printer.
- Any replacement must be versioned, re-reviewed, and re-hashed.
