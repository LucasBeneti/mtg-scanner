# Release de produção (EAS / App Store / Play Store)

Referência para gerar e publicar o build de produção. O projeto usa **CNG**
(`android/` e `ios/` são gerados e ficam no `.gitignore`): o EAS roda `prebuild`
no servidor a partir do `app.json` + `app.config.js`. Nunca edite pastas nativas à mão.

## Estado atual da configuração

| Item | Onde | Situação |
| --- | --- | --- |
| Perfis de build (`development`, `preview`, `production`) | `eas.json` | ✅ `production` usa `environment: "production"`, `distribution: "internal"` e `android.buildType: "apk"` (APK instalável via link/QR) |
| Projeto linkado ao EAS | `app.json` → `extra.eas.projectId` | ✅ |
| Identificadores | `app.json` + `app.config.js` → variantes por `APP_VARIANT` (ver abaixo) | ✅ |
| CI que dispara build | `.github/workflows/eas-preview.yml`, `.github/workflows/eas-production.yml` | ✅ Perfis `preview` e `production` (ambos Android) |
| Env vars no EAS | ambiente `production` do EAS | ❌ Configurar no primeiro release (ver abaixo) |
| `versionCode` / `buildNumber` | `app.json` / `eas.json` | ❌ Não definidos; decidir `appVersionSource` antes do primeiro release |
| Credenciais de assinatura | cofre remoto do EAS (padrão) | ⚠️ Keystore Android é gerado no primeiro build; iOS exige conta Apple Developer |
| Bloco `submit` | `eas.json` | ❌ Não existe; configurar na primeira publicação |

## Variantes do app (dev / preview / produção)

`app.config.js` lê `APP_VARIANT` e sobrescreve `android.package`, `scheme` e o
nome exibido, para que builds de desenvolvimento, preview e produção possam
ficar instalados ao mesmo tempo no mesmo aparelho (cada um com seu banco SQLite):

| Variante | `APP_VARIANT` | `android.package` | `scheme` | Nome | `ios.bundleIdentifier` |
| --- | --- | --- | --- | --- | --- |
| Development (local e perfil EAS `development`) | `development` | `com.mtgscanner.app.dev` | `mtgscanner-dev` | MTG Scanner (Dev) | `com.mtgscanner.app` |
| Preview (perfil EAS `preview`) | `preview` | `com.mtgscanner.app.preview` | `mtgscanner-preview` | MTG Scanner (Preview) | `com.mtgscanner.app` |
| Produção (perfil EAS `production`) | não definido | `com.mtgscanner.app` | `mtgscanner` | MTG Scanner | `com.mtgscanner.app` |

- `eas.json` define `env.APP_VARIANT` nos perfis `development` e `preview`;
  `production` não define nada e mantém o identificador de loja.
- Os scripts locais (`npm run start`, `npm run android`, `npm run ios`) já rodam
  com `APP_VARIANT=development`.
- Só o Android é separado por variante; `ios.bundleIdentifier` continua o mesmo
  para todas (preview e produção iOS ainda colidem entre si).
- `com.mtgscanner.app.dev` e `com.mtgscanner.app.preview` são **application IDs
  novos**: o EAS cria um keystore Android próprio para cada um no primeiro build
  (rode o primeiro build interativo ou `eas credentials --platform android`).
  O keystore e a identidade de loja de `com.mtgscanner.app` (produção) não mudam.
- `android/` e `ios/` locais são gerados com o `APP_VARIANT` do momento: se a
  pasta `android/` já existia antes das variantes, rode uma vez
  `APP_VARIANT=development npx expo prebuild --clean`.
- No aparelho, um build **preview** e um **production** (ambos
  `com.mtgscanner.app`, mesma chave do EAS) substituem um ao outro; o build local
  de dev (`com.mtgscanner.app.dev`) convive com ambos. Se sobrou o app antigo
  `com.mtgscanner.app` assinado em debug, remova uma vez:
  `adb uninstall com.mtgscanner.app`.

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
  Cada application ID de variante (`com.mtgscanner.app.dev` no perfil
  `development`, `com.mtgscanner.app.preview` no `preview`) tem o seu próprio
  keystore, gerado no primeiro build daquele perfil.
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
No aparelho, builds `preview` e `production` usam o mesmo `com.mtgscanner.app` e
a mesma chave do EAS, então um substitui o outro; o app local de dev
(`com.mtgscanner.app.dev`) não é afetado. Se ainda houver um app antigo
`com.mtgscanner.app` assinado em debug, remova uma vez:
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
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` no device | Mesmo `package` assinado com chave diferente. Dev local usa `com.mtgscanner.app.dev` (convive com preview/produção); se sobrou o app antigo `com.mtgscanner.app` em debug, rode `adb uninstall com.mtgscanner.app`. Ver Variantes do app. |
| Build iOS pede login/2FA | Normal no primeiro build: credenciais Apple ainda não estão no cofre do EAS. |
| EAS CLI avisa sobre `appVersionSource` | Config `cli.appVersionSource` ausente no `eas.json` — vai se tornar obrigatória. |

## Referências

- [Configuração do eas.json](https://docs.expo.dev/eas/json/)
- [App config](https://docs.expo.dev/workflow/configuration/)
- [Múltiplas variantes do app](https://docs.expo.dev/tutorial/eas/multiple-app-variants/)
- [Environment variables no EAS](https://docs.expo.dev/eas/environment-variables/)
- [App version management](https://docs.expo.dev/build-reference/app-versions/)
- [App signing](https://docs.expo.dev/app-signing/introduction/)
- [Submit to app stores](https://docs.expo.dev/submit/introduction/)
