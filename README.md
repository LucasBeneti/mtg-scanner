# MTG Scanner

MTG Scanner is a mobile app that identifies **Magic: The Gathering** cards from the card's printed footer and tracks their value in local lists.

Point the camera at the set code and collector number: OCR runs entirely on-device, the app looks up the printing on Scryfall, and you can add it to a list with its available finishes and market price. Lists, prices, and notes live in SQLite on the device — no account, no backend, no sync.

Android-first, built with Expo / React Native; the same native stack targets iOS.

## Features

### Scan cards with the camera

- **On-device OCR** with Google ML Kit Text Recognition (Latin) — photos never leave the device.
- **Guided framing** drawn from the same geometry used for cropping: the yellow frame marks the card and the collector window (set code, collector number, language).
- **Five-rung crop ladder** (`base`, `closer`, `farther`, `contrast`, `wide`) so cards slightly closer, farther, or smaller than the guide still read.
- **Consensus rules instead of guesses**: strict anchors (`SET • LANGUAGE`) are accepted immediately; loose readings require two crops to agree; unknown set codes are repaired against the bundled list of real sets before querying Scryfall; conflicting reads stop without a network call.
- **Title confirmation**: the card name is read in parallel and confirms or vetoes footer hypotheses. A local catalog of ~35k card names enables exact-name rescue without network.
- **Manual focus lock**: tap the preview to lock autofocus on that point (exposure and white balance stay automatic); taking a scan never changes focus. A short focus ring confirms the tap.
- **Blur detection** with automatic recapture when the shot is too shaky, plus a **manual entry** fallback pre-filled with the OCR reading.
- **Result sheet** listing normal/foil/etched finishes and prices, with quantity selection to add the card to a list or keep scanning.
- **Development-only OCR Debug panel** with crop previews, timings, focus state, and a photo corpus + replay tool to measure exact-printing accuracy.

### Lists and prices

- **Independent lists**: create, rename, and delete lists; Home shows the three most recent, and "All lists" shows everything. Lists can overlap freely.
- **One list item per Printing + Finish** with a quantity and a local card snapshot (image, name, type, rarity, finishes).
- **Scan straight into a list**: choose finish and quantity, add or skip.
- **Entry price frozen** at the last addition, **current price** updated manually, and **estimated value** computed from the effective price.
- **Manual price override** per item, with an optional note (up to 120 characters) and last-edited date. It takes precedence in totals but does not overwrite the market price, so you can still compare against Scryfall and remove the override later.
- **Manual batch price refresh** via `POST /cards/collection`: batches of 75, rate-limit friendly, partial-success reporting, preserving frozen entry prices and manual overrides.
- **USD / BRL toggle** with a daily-cached USD→BRL rate (Frankfurter, falling back to AwesomeAPI). Prices are stored canonically in USD cents.
- **Item detail modal** with large artwork, price breakdown (market, entry, override), note, and dates.
- **Everything local in SQLite**: no login, server, or sync.

### App experience

- Light and dark themes with a custom design system.
- Clash Display and Zen Kaku Gothic New typography, custom splash/icon assets, and haptic feedback.
- English (`en-US`) and Portuguese (`pt-BR`) localization, following the device language or an explicit preference.
- Anonymous product analytics via PostHog behind a single typed wrapper; session replay is recorded only outside the scanner and never captures the camera preview.

## How it works

```
photo (4:3)
  └─ single decode (maxWidth 2600)
      ├─ title crop ────────────────────────────────┐
      └─ 5-rung footer crop ladder                  │
            └─ ML Kit Text Recognition (Latin)      │
                  └─ parser + scoring               │
                        └─ set-code repair          │
                              └─ consensus rules ◄──┘ title confirmation
                                    └─ one POST /cards/collection (up to 6 hypotheses)
                                          └─ result sheet → list
```

If confidence is not reached, the scanner explains why and offers manual entry. All crops, enhancements, and resolution choices derive from one decoded photo, so OCR stays fast and memory-bounded.

Codebase map:

- `src/app/` — Expo Router routes (thin re-exports of screens)
- `src/screens/` — Home, Scanner, List Detail, All Lists, Preferences, About
- `src/components/` — scanner overlay/debug, result sheet, list modals/rows/header, motion primitives
- `src/hooks/` — list state + in-memory caches, FX/currency, haptics, scanner analytics
- `src/services/` — OCR pipeline, parser/scoring, set-code repair, Scryfall client, lists repository, price refresh, caches, analytics
- `src/db/` — SQLite schema/migrations and a serialized transaction queue (expo-sqlite's `withTransactionAsync` is not re-entrant)
- `src/i18n/` — i18next setup and locale resources
- `src/theme/` — tokens, light/dark themes, style and motion helpers
- `src/data/` — generated Scryfall catalogs (set codes, card names)
- `scripts/` — catalog generators and icon tooling

More detail:

- [`docs/ocr-pipeline.md`](docs/ocr-pipeline.md) — accuracy metric, flow, stop rules, geometry, title confirmation, edge cases, corpus/replay
- [`docs/release.md`](docs/release.md) — EAS profiles, app variants, env vars, release checklist, store publishing
- [`docs/adr/`](docs/adr) — architecture decision records (list/pricing model, refresh and override behavior, detail modal, optimistic updates, caches, error keys)
- [`CONTEXT.md`](CONTEXT.md) — domain glossary (Card, Printing, Set, Collector number, Finish, List item, prices, …)

## How it was built

- **Local-first by design**: SQLite is the source of truth; Scryfall and FX providers are only called on explicit actions (scan lookup, manual price refresh). There is no backend.
- **Decisions written down**: architecture choices are recorded as ADRs in `docs/adr/`, and the domain vocabulary is pinned in `CONTEXT.md` so code, docs, and UI use the same terms (Printing, Finish, Entry price, Price override, …).
- **Measured, not guessed, OCR**: the pipeline is driven by a single metric — *exact printing on the first attempt* — checked against a replayable corpus of real photos, with unit tests for geometry, parser, repair, ranking, and ladder rules.
- **Offline catalogs bundled at build time**: set codes and card names are generated from Scryfall by scripts (`npm run generate:data`), letting OCR validate codes and match titles without network.
- **Performance pass**: quantity edits are optimistic with serialized SQLite transactions (ADR 0007); list detail/header/rows are memoized and callbacks stabilized; FX context is split between data and status; list detail and summaries are served from an in-memory stale-while-revalidate cache (ADR 0008).
- **Custom native camera pipeline**: Vision Camera + ML Kit + nitro-image/expo-image-manipulator, with one geometry module (`shotGeometry`) shared by the on-screen guide and OCR crops, unit-tested in Node.
- **Expo Continuous Native Generation**: `android/` and `ios/` are generated from `app.json` + `app.config.js`; `APP_VARIANT` gives development, preview, and production builds distinct Android IDs so they coexist on one device.
- **Automated checks and cloud builds**: TypeScript strict mode, ESLint, `node --test` unit tests, and manual GitHub Actions workflows that trigger EAS preview/production Android builds.

## Stack and tools

| Area | Tools |
| --- | --- |
| App platform | Expo SDK 58, React Native 0.88, React 19.3, TypeScript 6 (strict), React Compiler enabled, Expo Router with typed routes |
| Camera & OCR | `react-native-vision-camera` 5, `@react-native-ml-kit/text-recognition`, `expo-image-manipulator`, `react-native-nitro-image`, `react-native-nitro-modules`, `expo-file-system` |
| Storage | `expo-sqlite` (app database + kv-store for small settings) |
| UI & motion | `react-native-reanimated` 4 + `react-native-worklets`, `react-native-safe-area-context`, `react-native-screens`, `expo-haptics`, `expo-font`, Clash Display + Zen Kaku Gothic New |
| Localization | `i18next`, `react-i18next`, `expo-localization` (en-US, pt-BR) |
| Data sources | [Scryfall API](https://scryfall.com/docs/api) (cards, sets, card names), Frankfurter + AwesomeAPI (USD→BRL) |
| Analytics | `posthog-react-native` + `@posthog/react-native-plugin` |
| Build & release | EAS Build, EAS environment variables, Expo CNG, GitHub Actions (manual `workflow_dispatch` preview/production builds), `expo-build-properties` |
| Dev tooling | ESLint 9 + `eslint-config-expo`, `tsc --noEmit`, `node --test`, `expo-doctor`, Node scripts for catalog generation and icon background removal |

## Running locally

Requires Node 20+, JDK 17, and the Android SDK; a physical Android device is recommended for camera/OCR testing.

The app uses custom native modules (Vision Camera, ML Kit, nitro-image, SQLite, PostHog), so it does **not** run in Expo Go. The first `npm run android` builds and installs a development client.

```bash
npm install
cp .env.example .env.local   # optional: add PostHog keys for dev analytics
npm run android              # build + install dev client (APP_VARIANT=development)
npm run start                # Metro server for day-to-day JS/TS work
```

Notes:

- The development build installs as **MTG Scanner (Dev)** (`com.mtgscanner.app.dev`, scheme `mtgscanner-dev`) and coexists with preview (`com.mtgscanner.app.preview`) and production (`com.mtgscanner.app`) builds. See [`docs/release.md`](docs/release.md) for variants and prebuild details.
- `npm run android` is only needed again after changing native modules, permissions, or app config; JS/TS changes use `npm run start` with Fast Refresh.
- The first native build is slow (Gradle downloads and compiles native code); later builds are faster.
- If `android/` was generated before the variant setup, run once `APP_VARIANT=development npx expo prebuild --clean`.
- `.env.example` documents the PostHog variables; `EXPO_PUBLIC_POSTHOG_DEV=1` enables analytics in development.

### Useful commands

```bash
npx tsc --noEmit          # typecheck
npx expo lint             # lint
npm test                  # unit tests (node --test)
npx expo-doctor           # dependency/config diagnosis
npm run generate:data     # regenerate set codes + card names from Scryfall
```

## Credits & legal

- Card data, prices, and images: [Scryfall](https://scryfall.com)
- Typography: Clash Display (Indian Type Foundry / Fontshare, ITF Free Font License) and Zen Kaku Gothic New (Google Fonts, SIL Open Font License)
- Magic: The Gathering is a trademark of Wizards of the Coast. This app is not affiliated with, endorsed or sponsored by Wizards of the Coast.
