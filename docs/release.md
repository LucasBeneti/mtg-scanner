# Production release (EAS / App Store / Play Store)

Reference for building and publishing production builds. The project uses
**CNG** (`android/` and `ios/` are generated and gitignored): EAS runs `prebuild`
on the server from `app.json` + `app.config.js`. Never edit native folders by
hand.

## Build profiles and app variants

`eas.json` defines three profiles:

| Profile       | Distribution          | Environment   | Variant                   | Android output |
| ------------- | --------------------- | ------------- | ------------------------- | -------------- |
| `development` | internal (dev client) | `development` | `APP_VARIANT=development` | APK            |
| `preview`     | internal              | `preview`     | `APP_VARIANT=preview`     | APK            |
| `production`  | internal              | `production`  | none (store identity)     | APK            |

`app.config.js` reads `APP_VARIANT` and overrides `android.package`, `scheme`,
and displayed name, so development, preview, and production builds can be
installed side by side on the same device (each with its own SQLite database):

| Variant                                           | `APP_VARIANT` | `android.package`            | `scheme`             | Name                  | `ios.bundleIdentifier` |
| ------------------------------------------------- | ------------- | ---------------------------- | -------------------- | --------------------- | ---------------------- |
| Development (local and EAS `development` profile) | `development` | `com.mtgscanner.app.dev`     | `mtgscanner-dev`     | MTG Scanner (Dev)     | `com.mtgscanner.app`   |
| Preview (EAS `preview` profile)                   | `preview`     | `com.mtgscanner.app.preview` | `mtgscanner-preview` | MTG Scanner (Preview) | `com.mtgscanner.app`   |
| Production (EAS `production` profile)             | unset         | `com.mtgscanner.app`         | `mtgscanner`         | MTG Scanner           | `com.mtgscanner.app`   |

- Local scripts (`npm run start`, `npm run android`, `npm run ios`) already run
  with `APP_VARIANT=development`.
- Only Android is split per variant; `ios.bundleIdentifier` stays the same for
  all of them (preview and production iOS collide).
- `com.mtgscanner.app.dev` and `com.mtgscanner.app.preview` are **new
  application IDs**: EAS creates a dedicated Android keystore for each on its
  first build (run an interactive first build or
  `eas credentials --platform android`). The store identity and keystore of
  `com.mtgscanner.app` (production) are unchanged.
- Local `android/` and `ios/` folders are generated with the `APP_VARIANT` of
  the moment: if `android/` already existed before the variants, run once
  `APP_VARIANT=development npx expo prebuild --clean`.
- On the device, a **preview** and a **production** build (both
  `com.mtgscanner.app`, same EAS key) replace each other; the local dev build
  (`com.mtgscanner.app.dev`) coexists with both. If an old debug-signed
  `com.mtgscanner.app` app is still installed, remove it once:
  `adb uninstall com.mtgscanner.app`.

## EAS configuration

### Environment variables

`.env*.local` is gitignored, and EAS only uploads versioned files — so
production builds **do not read** `.env.local`. Without the key, analytics is
silently disabled (`src/services/analytics.ts` checks
`Boolean(EXPO_PUBLIC_POSTHOG_API_KEY)`).

The `production` profile points to the EAS `production` environment; populate
it:

```bash
npx eas-cli@latest env:create --environment production \
  --name EXPO_PUBLIC_POSTHOG_API_KEY --value phc_... --visibility plaintext

npx eas-cli@latest env:create --environment production \
  --name EXPO_PUBLIC_POSTHOG_HOST --value https://us.i.posthog.com --visibility plaintext

npx eas-cli@latest env:list --environment production   # verify
```

- The `phc_` key is public/write-only: `plaintext` is correct. Never use a
  Personal API Key here.
- Do not set `EXPO_PUBLIC_POSTHOG_DEV` in production (in release `__DEV__` is
  `false`, so the flag has no effect anyway).
- Optional: replicate the variables in the `preview` environment to measure
  preview builds.

### Versioning

`eas.json` sets `cli.appVersionSource: "remote"` and enables `autoIncrement` on
the `production` profile: EAS manages `versionCode`/`buildNumber` remotely and
increments them on each production build. The user-visible `expo.version` in
`app.json` remains manual — bump it on each release (e.g., `1.0.0` → `1.1.0`).

### Credentials

- **Android:** with no local `credentials.json`, the default is the EAS remote
  vault. The first build generates the production keystore. To resolve before
  (or run CI without interaction):
  `npx eas-cli@latest credentials --platform android`. Each variant application
  ID (`com.mtgscanner.app.dev` in the `development` profile,
  `com.mtgscanner.app.preview` in `preview`) has its own keystore, generated on
  the first build of that profile.
- **iOS:** requires an active **Apple Developer Program** and the app created in
  App Store Connect with bundle `com.mtgscanner.app`. The first iOS build is
  interactive (Apple login + 2FA).

### CI

`.github/workflows/eas-preview.yml` and
`.github/workflows/eas-production.yml` are manual `workflow_dispatch` workflows
that trigger Android builds in EAS (`--no-wait`). They require an `EXPO_TOKEN`
secret in GitHub (create it in Expo account settings). Environment variables
come from the EAS environment, not from the secret.

## Release checklist

```bash
npx tsc --noEmit            # typecheck
npx expo lint               # lint
npm test                    # unit tests
npx expo-doctor             # dependency/config diagnosis
npx expo install --check    # SDK-compatible versions (do not --fix blindly)
npx expo config --type public  # check resolved app.json
git status                  # ideally: clean tree before the build
```

Then bump `version` in `app.json` (if it changed), commit, and build:

```bash
npx eas-cli@latest build --platform android --profile production   # internal APK
npx eas-cli@latest build --platform ios --profile production       # ad hoc (requires Apple Dev + device:create)
# or --platform all
```

The production profile is currently `distribution: "internal"` (installable
APK, not a store artifact). To install a build: open the build page in the Expo
dashboard → **Build artifact** → **Install** / QR code / share link, or download
the `.apk` and run `adb install path/to/file.apk`.

## Publishing to stores

To publish an actual store artifact, switch the `production` profile to
`distribution: "store"` and `android.buildType: "app-bundle"` (or create a
dedicated store profile), and add a `submit` block to `eas.json`
(`android.track`, `ios.appleTeamId`). The Android app must already exist in the
Play Console and the first upload is manual; iOS needs Apple credentials
(`appleId`/`ascAppId`/`appleTeamId` or an ASC API key). After that:

```bash
npx eas-cli@latest submit --platform android --profile production
npx eas-cli@latest submit --platform ios --profile production
```

## Project-specific decisions

- **`buildArchs: ["arm64-v8a"]`** (`app.json`, `expo-build-properties`): AAB/APK
  contains only 64-bit ARM binaries. Fine for Play (64-bit is mandatory) and
  modern devices, but the artifact does not run on x86_64 emulators or 32-bit
  devices.
- **`enableMinifyInReleaseBuilds: false`**: release has no R8 → larger AAB,
  no obfuscation. Not blocking, but consider `true` and validating in a
  `preview` APK first: vision-camera, Nitro, and ML Kit sometimes need extra
  ProGuard rules.
- **`expo-dev-client` in `dependencies`**: inert in release, but it is a dev
  dependency — move it to `devDependencies` when time allows.
- **No OTA configured**: no `updates`/`runtimeVersion`/`channel` in `app.json`
  and no `channel` in profiles. If `eas update` is ever used, configure all
  three (and review the `runtimeVersion` policy).

## Common problems

| Symptom                                        | Cause / fix                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App installed but no PostHog events            | `EXPO_PUBLIC_POSTHOG_API_KEY` missing from the EAS `production` environment (`.env.local` does not go into the build). Check `env:list`.                                                                                                                                                                          |
| Play rejects duplicate `versionCode`           | Ensure `appVersionSource: "remote"` and `production.autoIncrement: true` (both set in `eas.json`); bump `expo.version` in `app.json` manually per release.                                                                                                                                                        |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` on device | Same `package` signed with a different key. Local dev uses `com.mtgscanner.app.dev` (coexists with preview/production); if an old debug `com.mtgscanner.app` app remains, run `adb uninstall com.mtgscanner.app`. Preview and production share `com.mtgscanner.app` and the same EAS key: one replaces the other. |
| iOS build asks for login/2FA                   | Normal on the first build: Apple credentials are not in the EAS vault yet.                                                                                                                                                                                                                                        |

## References

- [eas.json configuration](https://docs.expo.dev/eas/json/)
- [App config](https://docs.expo.dev/workflow/configuration/)
- [Multiple app variants](https://docs.expo.dev/tutorial/eas/multiple-app-variants/)
- [Environment variables in EAS](https://docs.expo.dev/eas/environment-variables/)
- [App version management](https://docs.expo.dev/build-reference/app-versions/)
- [App signing](https://docs.expo.dev/app-signing/introduction/)
- [Submit to app stores](https://docs.expo.dev/submit/introduction/)
