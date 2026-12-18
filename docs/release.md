# Release de produção (EAS / App Store / Play Store)

Referência para gerar e publicar o build de produção. O projeto usa **CNG**
(`android/` e `ios/` são gerados e ficam no `.gitignore`): o EAS roda `prebuild`
no servidor a partir do `app.json`. Nunca edite pastas nativas à mão.

## Estado atual da configuração

| Item | Onde | Situação |
| --- | --- | --- |
| Perfis de build (`development`, `preview`, `production`) | `eas.json` | ✅ `production` usa `environment: "production"`, `distribution: "internal"` e `android.buildType: "apk"` (APK instalável via link/QR) |
| Projeto linkado ao EAS | `app.json` → `extra.eas.projectId` | ✅ |
| Identificadores | `app.json` → `android.package` / `ios.bundleIdentifier` (`com.mtgscanner.app`) | ✅ |
| CI que dispara build | `.github/workflows/eas-preview.yml`, `.github/workflows/eas-production.yml` | ✅ Perfis `preview` e `production` (ambos Android) |
| Env vars no EAS | ambiente `production` do EAS | ❌ Configurar no primeiro release (ver abaixo) |
| `versionCode` / `buildNumber` | `app.json` / `eas.json` | ❌ Não definidos; decidir `appVersionSource` antes do primeiro release |
| Credenciais de assinatura | cofre remoto do EAS (padrão) | ⚠️ Keystore Android é gerado no primeiro build; iOS exige conta Apple Developer |
| Bloco `submit` | `eas.json` | ❌ Não existe; configurar na primeira publicação |

## Setup único (só na primeira vez)

### 1. Env vars de produção no EAS

`.env*.local` está no `.gitignore`, e o EAS só envia arquivos versionados —
portanto o build de produção **não lê** o `.env.local`. Sem isso, o analytics
fica desligado em silêncio (`src/services/analytics.ts` checa
`Boolean(EXPO_PUBLIC_POSTHOG_API_KEY)`).

O perfil `production` já aponta para o ambiente `production` do EAS; basta
populá-lo:

```bash
npx eas-cli@latest env:create --environment production \
  --name EXPO_PUBLIC_POSTHOG_API_KEY --value phc_... --visibility plaintext

npx eas-cli@latest env:create --environment production \
  --name EXPO_PUBLIC_POSTHOG_HOST --value https://us.i.posthog.com --visibility plaintext

npx eas-cli@latest env:list --environment production   # conferir
```

- A chave `phc_` é pública/write-only: `plaintext` é o correto. Nunca colocar
  Personal API Key aqui.
- Não definir `EXPO_PUBLIC_POSTHOG_DEV` em produção (em release `__DEV__` é
  `false`, então o flag nem teria efeito).
- Opcional: replicar as variáveis no ambiente `preview` para medir builds de
  preview.

### 2. Versionamento

O `eas.json` não tem `cli.appVersionSource` nem `autoIncrement`. Fluxo
recomendado (oficial do EAS): versão de desenvolvedor gerenciada remotamente.

```jsonc
{
  "cli": { "appVersionSource": "remote" },
  "build": {
    // development / preview sem mudanças
    "production": {
      "distribution": "internal",
      "environment": "production",
      "autoIncrement": true,
      "android": { "buildType": "apk" }
    }
  }
}
```

Com `remote`, o EAS inicia o `versionCode`/`buildNumber` em `1` e incrementa a
cada build — evita o clássico rejeição por versionCode duplicado. A `version`
visível ao usuário (`app.json` → `expo.version`) continua manual: suba-a a cada
release (ex.: `1.0.0` → `1.1.0`).

### 3. Credenciais

- **Android:** sem `credentials.json` local, o padrão é o cofre remoto do EAS.
  No primeiro build ele gera o keystore de produção. Para resolver antes
  (ou rodar CI sem interação): `npx eas-cli@latest credentials --platform android`.
- **iOS:** exige **Apple Developer Program** ativo e o app criado no
  App Store Connect com o bundle `com.mtgscanner.app`. O primeiro build iOS é
  interativo (login + 2FA na Apple).

### 4. Bloco `submit` (na hora de publicar)

> Hoje o perfil `production` é **internal** (APK + link/QR de instalação), não
> um artefato de loja. Para publicar de fato no Play/App Store, troque o perfil
> `production` de volta para `distribution: "store"` e
> `android.buildType: "app-bundle"` (ou crie um perfil separado para loja).

Adicionar ao `eas.json` quando for publicar de fato:

```jsonc
"submit": {
  "production": {
    "android": { "track": "internal" },
    "ios": { "appleTeamId": "XXXXXXXXXX" }
  }
}
```

- **Android:** app precisa existir no Play Console com o mesmo package, e o
  primeiro upload precisa ser manual pela UI (a API do Play não cria app novo).
  Depois disso `eas submit` funciona com service account key ou credenciais no
  cofre do Expo.
- **iOS:** `appleId` + `ascAppId` + `appleTeamId`, ou uma ASC API Key (.p8).

## Checklist por release

```bash
npx tsc --noEmit            # typecheck
npx expo lint               # lint
npm test                    # testes de unidade
npx expo-doctor             # diagnóstico de dependências/config
npx expo install --check    # versões compatíveis com o SDK (não usar --fix às cegas)
npx expo config --type public  # conferir o app.json resolvido
git status                  # ideal: árvore limpa antes do build
```

Depois, subir a `version` no `app.json` (se mudou), commitar e buildar:

```bash
npx eas-cli@latest build --platform android --profile production   # gera .apk interno
npx eas-cli@latest build --platform ios --profile production       # ad hoc (exige Apple Dev + device:create)
# ou --platform all
```

Instalar build interno (`production` é `internal`): abra a página do build no
Expo dashboard → seção **Build artifact** → **Install** / QR code / link
compartilhável, ou baixe o `.apk` e rode `adb install caminho/arquivo.apk`.
Antes de instalar num aparelho que já tem o app, se a assinatura for diferente:
`adb uninstall com.mtgscanner.app`.

Publicar (somente com perfil de loja — ver aviso na seção 4):

```bash
npx eas-cli@latest submit --platform android --profile production
npx eas-cli@latest submit --platform ios --profile production
```

Para CI sem interação: criar um token em expo.dev → secret `EXPO_TOKEN` no
GitHub e um workflow análogo ao `eas-preview.yml` trocando o perfil para
`production`. As env vars continuam vindo do ambiente `production` configurado
no EAS, não do secret.

## Decisões específicas deste projeto (revisar antes do release)

- **`buildArchs: ["arm64-v8a"]`** (`app.json`, `expo-build-properties`): o AAB/APK
  só tem binário 64-bit ARM. Ok para a Play (64-bit é obrigatório; o Play gera
  os splits) e para aparelhos modernos, mas o artefato não roda em emulador
  x86_64 nem em aparelhos 32-bit.
- **`enableMinifyInReleaseBuilds: false`**: release sem R8 → AAB maior e sem
  ofuscação. Não bloqueia, mas considerar `true` e validar num build `preview`
  (`apk`) antes: vision-camera, Nitro e ML Kit às vezes exigem regras de
  ProGuard extras.
- **`expo-dev-client` em `dependencies`**: inerte em release, mas é dependência
  de dev — mover para `devDependencies` quando sobrar tempo.
- **Sem OTA configurado**: não há `updates`/`runtimeVersion`/`channel` no
  `app.json` nem `channel` nos perfis. Se um dia usar `eas update`, configurar
  os três (e revisar a política de `runtimeVersion`).

## Problemas comuns

| Sintoma | Causa / Solução |
| --- | --- |
| App instalado mas sem eventos no PostHog | Env var `EXPO_PUBLIC_POSTHOG_API_KEY` ausente no ambiente `production` do EAS (`.env.local` não vai para o build). Ver `env:list`. |
| Rejeição do Play por `versionCode` duplicado | Sem `autoIncrement`/`appVersionSource: remote`. Ver seção Versionamento. |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` no device | Assinatura diferente (build de loja vs. dev local). `adb uninstall com.mtgscanner.app`. |
| Build iOS pede login/2FA | Normal no primeiro build: credenciais Apple ainda não estão no cofre do EAS. |
| EAS CLI avisa sobre `appVersionSource` | Config `cli.appVersionSource` ausente no `eas.json` — vai se tornar obrigatória. |

## Referências

- [Configuração do eas.json](https://docs.expo.dev/eas/json/)
- [Environment variables no EAS](https://docs.expo.dev/eas/environment-variables/)
- [App version management](https://docs.expo.dev/build-reference/app-versions/)
- [App signing](https://docs.expo.dev/app-signing/introduction/)
- [Submit to app stores](https://docs.expo.dev/submit/introduction/)
