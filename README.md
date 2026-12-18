# MTG Scanner

Aplicativo mobile (Android-first, preparado para iOS) para identificar cartas de **Magic: The Gathering** pela câmera e exibir seus preços instantaneamente.

> 📌 O roadmap técnico completo (decisões, arquitetura e fases) está em [`PLAN.md`](./PLAN.md).

---

## Stack

- **Expo SDK 58** (React Native 0.88, TypeScript, New Architecture)
- **Expo Router** (navegação e rotas tipadas)
- **`react-native-vision-camera`** (câmera + captura de frames)
- **`@react-native-ml-kit/text-recognition`** (OCR on-device via Google ML Kit, modelo Latin bundled)
- **`expo-image-manipulator`** (recorte da região do código da carta)
- **`expo-sqlite`** (cache local de cartas e listas)
- **Scryfall API** (identificação, preços e refresh em lote via `/cards/collection`)

---

## Listas de cartas

- CRUD local de listas: criar, renomear e excluir.
- Home com as 3 listas mais recentes e tela “Ver todas”.
- Fluxo de scan em modo lista: escolher acabamento, quantidade, adicionar ou pular.
- Detalhe com miniatura, total da linha, ajuste de quantidade e remoção.
- Modal de detalhe do item com imagem ampliada, quantidade, preços, observação e data da última adição.
- Preço de entrada congelado na última adição e preço atual atualizado manualmente.
- Preço manual (override) por item, com observação opcional e data da edição; sobrevive ao refresh e pode ser removido para voltar à cotação da API.
- Refresh em lote com sucesso parcial, lotes de 75 e respeito ao rate limit da Scryfall.
- Dados somente locais; sem conta, backend ou sync.
- Decisões registradas em [`docs/adr`](./docs/adr).

---

## Observabilidade (PostHog)

- Analytics anônimo via `posthog-react-native`, enviado direto para o PostHog Cloud (US) — sem backend próprio.
- Configuração em `.env.local` (modelo em `.env.example`):

  ```bash
  EXPO_PUBLIC_POSTHOG_API_KEY=phc_...
  EXPO_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
  EXPO_PUBLIC_POSTHOG_DEV=0
  ```

- `EXPO_PUBLIC_POSTHOG_DEV=1` libera o envio em desenvolvimento. Sem isso, builds de dev não enviam nada.
- A Project API Key `phc_...` é pública e write-only: pode ficar no bundle. Nunca use uma Personal API Key.
- O wrapper fica em `src/services/analytics.ts`. Importe `track`/`screen` de lá; não importe `posthog-react-native` direto nas telas.
- Session replay grava apenas telas fora do scanner e em ~20% dos launches; a câmera é sempre excluída. Requer "Record user sessions" ligado no projeto do PostHog.
- `posthog-react-native` e `@posthog/react-native-plugin` têm código nativo: após instalar, rode `npm run android` de novo.

---

## Pré-requisitos (Mac)

- Node LTS (20+)
- JDK 17 (Zulu) — já instalado em `/Library/Java/JavaVirtualMachines/zulu-17.jdk`
- Android Studio + Android SDK em `~/Library/Android/sdk`
- Um **aparelho Android físico** (recomendado para testar câmera/OCR de verdade)

O `~/.zshrc` já exporta:

```bash
export ANDROID_HOME=$HOME/Library/Android/sdk
export PATH=$PATH:$ANDROID_HOME/emulator
export PATH=$PATH:$ANDROID_HOME/platform-tools
```

---

## Como rodar no aparelho físico Android

> ⚠️ Este app usa `react-native-vision-camera` e `@react-native-ml-kit/text-recognition` (módulos nativos customizados). **Ele não roda no Expo Go da Play Store.** É preciso gerar um _development build_ (um "Expo Go" próprio com esses binários embutidos) — o passo 4 abaixo faz isso automaticamente.

### Passo 1 — Preparar o celular (só uma vez)

1. **Configurações → Sobre o telefone**.
2. Toque **7 vezes** em "Número da versão" até aparecer _"Você agora é um desenvolvedor"_.
3. **Configurações → Sistema → Opções do desenvolvedor**.
4. Ative **Depuração USB**.

> **Fabricantes:**
>
> - **Xiaomi/Redmi/POCO (MIUI/HyperOS):** ative também **"Instalar via USB"** e faça login na conta Mi se pedir. Pode ser preciso desligar "Otimização MIUI".
> - **Samsung:** ative "Depuração USB"; "Instalação via USB" libera após conectar o cabo.
> - **Motorola/Asus:** só a depuração USB.

### Passo 2 — Conectar por cabo USB

1. Use um **cabo de dados** (cabo só-carga não funciona).
2. Na notificação USB do celular, escolha **"Transferência de arquivos / MTP"**.
3. Aceite o popup **"Permitir depuração USB?"** marcando _"Sempre permitir deste computador"_.

### Passo 3 — Confirmar que o Mac enxerga o aparelho

Abra um **terminal novo** e rode:

```bash
adb devices
```

Esperado:

```
List of devices attached
R58M123456A     device
```

- **`unauthorized`** → aceite o popup no celular.
- **lista vazia** → verifique cabo/modo USB.
- **`adb: command not found`** → `source ~/.zshrc` ou use `~/Library/Android/sdk/platform-tools/adb devices`.

### Passo 4 — Buildar e instalar no aparelho

```bash
cd <caminho-do-projeto>/mtg-scanner
npm run android
```

O que acontece na primeira vez:

1. Compila o app nativo com Gradle **já com `vision-camera` + ML Kit** embutidos.
2. Instala o APK de desenvolvimento no celular via `adb install`.
3. Sobe o Metro bundler e abre o app.

> 🧩 **Variantes do app:** o script `npm run android` roda com `APP_VARIANT=development`, então o app local é instalado como **MTG Scanner (Dev)** (`com.mtgscanner.app.dev`, scheme `mtgscanner-dev`). Ele convive no aparelho com os builds de preview (`com.mtgscanner.app.preview`) e produção (`com.mtgscanner.app`) — cada variante tem seu próprio banco SQLite.
> Se a pasta `android/` já foi gerada antes da configuração de variantes (`app.config.js`), rode uma vez `APP_VARIANT=development npx expo prebuild --clean`.
> Se o app antigo `com.mtgscanner.app` assinado em debug ainda estiver instalado (de antes das variantes), remova uma vez com `adb uninstall com.mtgscanner.app` — ele conflita com o APK de preview/produção.
>
> ⏳ **A primeira build demora** (5–15 min): o Gradle baixa dependências e compila o C++ do vision-camera/Nitro + ML Kit. Builds seguintes são rápidas.
> Com mais de um aparelho/emulador: `npm run android -- --device`.
> **Dica:** feche o emulador antes para ele não aparecer na lista.

### Passo 5 — No dia a dia (após instalar uma vez)

Para mudanças de JavaScript/TypeScript **não é preciso recompilar**:

```bash
cd <caminho-do-projeto>/mtg-scanner
npm run start
```

Escaneie o QR Code com o app **MTG Scanner (Dev)** (ou pressione `a`). Cada `Ctrl+S` atualiza na hora (Fast Refresh).

> Rode `npm run android` de novo **somente** quando mudar algo nativo (nova lib nativa, permissão no `app.json`, ícone/splash).

### Opcional — Sem cabo (Wireless debugging, Android 11+)

1. Celular e Mac na **mesma rede Wi-Fi**.
2. Celular: **Opções do desenvolvedor → Depuração sem fio → Emparelhar dispositivo com código**.
3. No Mac:
   ```bash
   adb pair <IP>:<PORTA_EMPAREILHAMENTO>   # código de 6 dígitos do celular
   adb connect <IP>:<PORTA_DEPURACAO>
   adb devices
   ```

---

## Solução de problemas

| Sintoma                                    | Causa / Solução                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE`       | Mesmo `package` assinado com chave diferente. Dev local usa `com.mtgscanner.app.dev`, então convive com preview/produção. Se sobrou o app antigo `com.mtgscanner.app` em debug, rode `adb uninstall com.mtgscanner.app`. Preview e produção compartilham `com.mtgscanner.app` e a mesma chave do EAS: um substitui o outro. |
| App abre e fecha / "Unable to load script" | Metro não está rodando. Rode `npm run start` e reconecte.                            |
| Build falha com erro de Java               | Confirme `java -version` → deve ser 17 (Zulu).                                       |
| `device offline`                           | Reconecte o cabo e rode `adb kill-server && adb start-server`.                       |
| Xiaomi: `INSTALL_FAILED_USER_RESTRICTED`   | Ative "Instalar via USB" nas opções de desenvolvedor.                                |

---

## Comandos úteis

```bash
npx tsc --noEmit    # typecheck
npx expo lint       # lint
npm test            # testes de unidade (node --test)
npx expo-doctor     # diagnostica dependências/config
```

## Release (produção)

Passo a passo de build e publicação na Play Store / App Store (EAS, env vars,
credenciais, versionamento): [`docs/release.md`](./docs/release.md).

## OCR

O ML Kit não é o gargalo: o pipeline de imagem era. A foto é recortada na
mesma região do guia amarelo (moldura × escala), em até cinco variantes, com
JPEG e decodificação limitada; leituras frouxas só são aceitas quando dois
recortes concordam; a sigla é validada contra a lista real de edições e todas
as hipóteses vão numa única chamada à Scryfall.

- Documentação do pipeline, métrica e limitações: [`docs/ocr-pipeline.md`](docs/ocr-pipeline.md)
- Corpus de fotos + replay (só em dev): painel **Debug OCR** → **Salvar** / **Replay**
- Regenerar as listas da Scryfall: `npm run generate:sets` e
  `npm run generate:cards` (ou `npm run generate:data` para as duas)

Antes de mudar recorte, resolução ou parser, rode `npm test` e o replay do
corpus: a métrica é "impressão exata na primeira tentativa", não "achou texto".

# TODOs

- [x] ajustar fonte
  - a combinação de fontes não está muito boa para o que o app quer passar
  - tem que ser algo mais amigável, mais de jogo e que combine um com outro
  - tem basicamente 2 fontes, a mais título e a que é usada para o resto
- [x] criar um dark mode (bem contrastado com o quemos no momento de light mode)
  - o esquema de cores está legal
- [ ] gerar novo build do app para fazer um release de verdade (seguir [`docs/release.md`](./docs/release.md))
