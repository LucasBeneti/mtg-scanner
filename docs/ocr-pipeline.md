# Scanner OCR pipeline

How the app turns a card photo into `set + collector number` and which
invariants must be respected when changing it.

## Metric

**Exact printing on the first attempt**, measured on a corpus of real photos:
the app is only right if it returns exactly the `set + collector_number` of the
photographed card.

| Result                 | Counts as    | Note                                        |
| ---------------------- | ------------ | ------------------------------------------- |
| got the printing right | ✅ exact     | this is what we want                        |
| read nothing           | ❌ empty     | recoverable: the user tries again           |
| returned another card  | ❌ **wrong** | worst case: the user may add the wrong card |

Targets: **≥ 90% exact** on the corpus and **p50 ≤ 2 s** per photo. Production
guardrail: ratio of `manual entry opened` to scan attempts.

## Flow

```
photo (UHD 4:3)
  └─ single decode with maxWidth 2600        imageOps.loadPhoto
      ├─ title crop                          shotGeometry.titleBandRect
      │   └─ ML Kit Text Recognition (Latin) → cardTitle.extractTitleText
      │       (runs in parallel with the footer ladder)
      └─ crop ladder                        shotGeometry.buildShotVariants
          ├─ base       (card in the guide, no enhancement)
          ├─ closer     (card 15% larger)
          ├─ farther    (card 15% smaller)
          ├─ contrast   (base + contrast on raw pixels)
          └─ wide       (lower half, safety net)
              └─ ML Kit Text Recognition (Latin)
                  └─ collectorParser.parseCollectorShot
                      └─ ocrLadder.evaluateAttempts   (accept / continue / reject)
```

### Camera focus

- Triggering a Scan **never changes focus** (nor exposure): the photo is taken
  with the camera's current state. Without a tap, the default continuous AF
  applies.
- Tapping the preview creates a **User focus lock**
  (`focusTo(point, { adaptiveness: 'locked', autoResetAfter: null, modes: ['AF'] })`):
  focus locks on the tapped point until the next tap, without re-metering
  AE/AWB. A transient ring (~800 ms) confirms the tap; the native tap-to-focus
  gesture is disabled.
- Capture uses `qualityPrioritization: 'balanced'` (avoids CameraX's 3A
  pre-capture sequence) and `quality: 0.95` — decode shrinks to 2600 px anyway.
- The debug panel shows `focus locked` / `focus auto`, and the `scan shot` event
  records `focus_locked`.

### Stop rules (`src/services/ocrLadder.ts`)

- **Strict anchor** (`SET • LANGUAGE` on the whole line) is accepted immediately.
- **Loose reading** (set code and number on the same line, or set code on the
  line below) is only accepted when **two rungs agree** on the same code.
- A set code that **does not match any real set** (`repair` fails) does not
  vote: rules text from the card body ("equip 1") repeats across crops as much
  as a real footer, and cannot fabricate a majority.
- **Single-reading rescue:** an **exact** real-set code wins alone when
  everything else is likely garbage (a corrected, non-exact reading still
  requires confirmation).
- Two different loose readings → `disagreement`: no Scryfall query is made.
- A loose reading without confirmation → `unconfirmed`.
- Deadline: no new rung starts after **1.2 s** of OCR stage.

The idea is simple: a footer invented by OCR varies across crops; a real reading
repeats — and repeated rules text does not become a set.

### Geometry

`src/services/shotGeometry.ts` is the **only** source for the card frame, the
footer box, and the crops. The crop uses exactly the rectangle that draws the
yellow guide — not a fixed fraction of the photo.

Assumption: the preview (`resizeMode='cover'`) and the photo have the same 4:3
aspect ratio, which makes the on-screen frame map linearly to the photo.
Vision-camera does not expose the preview stream size, so **verification is
visual**: with the debug panel open, the photo appears with the rectangles of
each crop drawn on it. If the box does not land on the footer, the mapping is
wrong on that device.

> When changing the frame, the crops, or the camera resolution, run the
> `shotGeometry.test.ts` tests: they guarantee that the footer window fits in
> the base crop for 1.0×/1.15×/0.85× of the frame and that a small card falls in
> the wide crop.

### Image choices

- **JPEG 0.70** for the crop. PNG is 5–10× slower to encode and does not help
  ML Kit; 0.92 was just extra encode cost.
- **Next rung's crop prepared in parallel** with the current ML Kit run
  (`ocrPipeline.ts`): encoding/saving uses the recognition wait window.
- **`maxWidth: 2600`** on decode: we never load 12 MP into memory, and the
  footer still has ~26 px character height (ML Kit's recommended minimum is
  16 px).
- **No binarization.** Enhancement is grayscale + percentile stretch + unsharp
  (`src/services/ocrPreprocess.ts`), which preserves glyph antialiasing.

### Title and name confirmation

The title is the largest text on the card (~3–4× the footer) and ML Kit reads it
with much more confidence. It acts as confirmation/veto for the footer
hypotheses, never as the primary reading of the number:

- **Crop:** `titleBandRect` is the union of the title band across ±15% scales —
  a single crop covers a card in the guide, larger or smaller.
- **Extraction:** `cardTitle.extractTitleText` picks the line with the largest
  glyph (height × letters) — mana cost and noise are left out.
- **Matching:** `cardNameMatchesTitle` normalizes case/accents/punctuation and
  compares by edit distance (≥ 0.6); DFCs test each face.
- **Local catalog:** `src/data/cardNames.ts` (~35.6k names, ~0.7 MB, generated
  by `scripts/generate-card-names.mjs`) + a token index
  (`cardTitle.createNameMatcher`) resolve the canonical name without network.
- **Cache:** a cache hit only answers if the name matches the title (or if it is
  the first candidate without a title) — a stale wrong-reading cache does not
  get ahead of a better uncached candidate.
- **Selection:** among cards that exist, the first whose `name` matches the
  title wins; if none match, the result is marked `titleMismatch`.
- **Name rescue:** on `titleMismatch` (or no card), the catalog's canonical name
  goes to `GET /cards/named?exact=<name>&set=<code>` — resolves `HOB 14` read
  instead of `HOB 114` when the title is "Thorin, Mountain-king".

### Special treatments and title edge cases

The title crop assumes the name is in the card's top band (`TITLE_BOX`: 5%–83%
of width, 3.5%–13% of height, union across ±15% scale). The title is only
**confirmation/veto**: when the top reading fails, the flow falls back to the
previous behavior (footer wins). Behavior per case:

- **Borderless / showcase / extended-art** (only HOB has 92 special
  printings): the name is still in the top band, but with different typography/
  art and noisier OCR. `createNameMatcher` (tokens + edit distance) fixes common
  errors; if it still does not match, the footer hit prevails. Residual risk: a
  garbage title that matches another card's name in the catalog (≥ 0.75) can
  trigger the wrong name rescue.
- **DFC / split cards** (`Front // Back`): the band reads the front title;
  `cardNameMatchesTitle` splits `card.name` on `//` and tests each face. DFC
  backs (180°) are not read — a general pipeline limitation.
- **Textless / full-art without a name:** `titleText = null` → footer-only flow.
  If the art has large letters inside the band, they become garbage title: the
  catalog does not match, the name rescue does not run, and the footer hit
  prevails.
- **Rotated / landscape cards** (Aftermath, battles, inverted backs): neither the
  title band nor the footer crop covers them — a limitation older than title
  confirmation.
- **Non-English cards:** Scryfall's `name` is in English and the printed card
  carries a localized `printed_name`; similarity fails and the flow falls back
  to the footer. Title confirmation only works on English cards for now.
- **Variants with the same name in the same set** (normal × borderless): the
  title does not distinguish them; what distinguishes them is the
  `collector_number`.
- **Cache side effect:** with a title present, a cache hit whose `name` does not
  match the title is ignored and the scan does an extra POST before falling back
  to the hit — correct, but slower on shots with a bad title.

### Set code repair and lookup

1. `setCodeIndex.repair` validates the set code against the ~1,070 real sets
   (`src/data/setCodes.ts`), fixing one similar letter (`BL8` → `blb`) — only
   when there is **a single** candidate.
2. `rankCandidates` orders up to 6 hypotheses (exact reading, repaired code,
   other readings).
3. `fetchFirstExistingCandidate` sends all of them in **one**
   `POST /cards/collection` and picks the first that exists **whose name matches
   the read title**. A wrong letter no longer costs a request and turns into
   "card not found".
4. A rejected shot (consensus without a winner) still gets **one** rescue query,
   but only when the hypotheses that are real sets point to a single printing
   (`pickRescueCandidate`) — true disagreement and garbage alone still get no
   query. This is the case where two crops read rules text and one reads the
   real footer. With no card, the shot error appears with the reason hint.
5. Title contradicts every hypothesis (or nothing existed): name rescue on
   `/cards/named?exact&set` (item above). If that also fails, the first existing
   candidate wins (previous behavior).
6. If everything fails: the manual-entry modal opens with the read code
   pre-filled.

## Corpus and replay (development only)

The full-resolution photo is the only thing that needs to come from the camera:
all crops, formats, and enhancements are derivable from the same photo.

1. Open the **OCR Debug** panel, align the card, and tap **SCAN CARD**.
2. Type the ground truth (`BLB 64`) and tap **Save**.
3. Repeat on 10 cards × 4 conditions (aligned, 20% farther, ~10° tilted, with
   glare/flashlight).
4. Tap **Replay** to run the whole ladder on every photo and see
   `exact / wrong / no read / errors`.

Photos stay in `ocr-corpus/` in the app sandbox and **are not** committed to the
repo.

## Regenerating the Scryfall lists

```bash
npm run generate:sets
npm run generate:cards
# or: npm run generate:data
```

Run on every release (sets come from `GET https://api.scryfall.com/sets`; names
from `GET https://api.scryfall.com/catalog/card-names`).

## Known limitations

- Legacy `SET-NUMBER` footer format (PLST) is rejected on purpose.
- Foil and very glossy cards still depend on enhancement and the wide crop.
- The ladder covers cards between 0.85× and 1.15× of the guide; a **small card**
  is only covered by the `wide` crop, the last rung.
- Rotated/landscape cards and DFC backs (180°) are not covered by any crop.
- Title confirmation/veto only works on English cards and assumes the name is in
  the top band; special treatments and edge cases are in
  [Special treatments and title edge cases](#special-treatments-and-title-edge-cases).
- iOS uses the same ML Kit; swapping to Apple Vision (better on small text, with
  language correction off) is a candidate if the corpus shows the need.
