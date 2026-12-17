# Pipeline de OCR do scanner

Como o app transforma uma foto de carta em `set + collector number` e quais
invariantes precisam ser respeitadas ao mexer nisso.

## Métrica

**A impressão exata na primeira tentativa**, medida em um corpus de fotos
reais: o app só acerta se devolver exatamente o `set + collector_number` da
carta fotografada.

| Resultado            | Conta como   | Observação                                         |
| -------------------- | ------------ | -------------------------------------------------- |
| acertou a impressão  | ✅ exato     | é isso que queremos                                |
| não leu nada         | ❌ vazio     | recuperável: o usuário tenta de novo               |
| devolveu outra carta | ❌ **errou** | pior caso: o usuário pode adicionar a carta errada |

Metas: **≥ 90 % de exatos** no corpus e **p50 ≤ 2 s** por foto. Guardrail de
produção: razão entre `manual entry opened` e tentativas de scan.

## Fluxo

```
foto (UHD 4:3)
  └─ decode único com maxWidth 2600        imageOps.loadPhoto
      ├─ recorte do título                 shotGeometry.titleBandRect
      │   └─ ML Kit Text Recognition (Latin) → cardTitle.extractTitleText
      │       (roda em paralelo à escada do rodapé)
      └─ escada de recortes                shotGeometry.buildShotVariants
          ├─ base       (carta no guia, sem realce)
          ├─ closer     (carta 15 % maior)
          ├─ farther    (carta 15 % menor)
          ├─ contrast   (base + contraste nos pixels crus)
          └─ wide       (metade inferior, rede de segurança)
              └─ ML Kit Text Recognition (Latin)
                  └─ collectorParser.parseCollectorShot
                      └─ ocrLadder.evaluateAttempts   (aceitar / continuar / rejeitar)
```

### Foco da câmera

- O disparo do Scan **nunca mexe no foco** (nem em exposição): a foto sai com
  o estado atual da câmera. Sem toque, vale o AF contínuo padrão.
- Tocar na pré-visualização cria uma **User focus lock**
  (`focusTo(point, { adaptiveness: 'locked', autoResetAfter: null, modes: ['AF'] })`):
  o foco trava no ponto tocado até o próximo toque, sem re-medir AE/AWB. Um
  anel transitório (~800 ms) confirma o toque; o gesto nativo de toque para
  focar fica desligado.
- A captura usa `qualityPrioritization: 'balanced'` (evita a sequência 3A de
  pré-captura do CameraX) e `quality: 0.95` — o decode reduz para 2600 px de
  qualquer forma.
- O painel de debug mostra `focus locked` / `focus auto`, e o evento
  `scan shot` registra `focus_locked`.

### Regras de parada (`src/services/ocrLadder.ts`)

- **Âncora estrita** (`SET • IDIOMA` na linha inteira) aceita na hora.
- **Leitura frouxa** (sigla e número na mesma linha, ou sigla na linha de
  baixo) só é aceita quando **dois degraus concordam** com o mesmo código.
- Sigla que **não corresponde a nenhuma edição real** (`repair` falha) não
  vota: texto de regra do corpo da carta ("equip 1") se repete entre recortes
  tanto quanto um rodapé real, e não pode fabricar maioria.
- **Resgate de leitura única:** uma sigla **exata** de edição real vence
  sozinha quando todo o resto é lixo provável (leitura corrigida, não exata,
  continua exigindo confirmação).
- Duas leituras frouxas diferentes → `disagreement`: nenhuma consulta à
  Scryfall é feita.
- Uma leitura frouxa sem confirmação → `unconfirmed`.
- Deadline: nenhum degrau novo começa depois de **1,2 s** de estágio de OCR.

A ideia é simples: rodapé inventado pelo OCR varia entre recortes; leitura
real se repete — e texto de regra repetido não vira edição.

### Geometria

`src/services/shotGeometry.ts` é a **única** fonte da moldura da carta, da
caixa do rodapé e dos recortes. O recorte usa exatamente o retângulo que
desenha o guia amarelo — não uma fração fixa da foto.

Premissa: o preview (`resizeMode='cover'`) e a foto têm a mesma proporção 4:3,
o que faz a moldura da tela mapear linearmente para a foto. Vision-camera não
expõe o tamanho do stream de preview, então **a verificação é visual**: com o
painel de debug aberto, a foto aparece com os retângulos de cada recorte
desenhados. Se a caixa não cair sobre o rodapé, o mapeamento está errado
naquele aparelho.

> Ao mexer na moldura, nos recortes ou na resolução da câmera, rode os testes
> de `shotGeometry.test.ts`: eles garantem que a janela do rodapé cabe no
> recorte base para 1,0×/1,15×/0,85× da moldura e que a carta pequena cai no
> recorte amplo.

### Escolha de imagem

- **JPEG 0,70** no recorte. PNG é 5–10× mais lento de encodar e não ajuda o
  ML Kit; 0,92 era só custo extra de encode.
- **Recorte do próximo degrau preparado em paralelo** ao ML Kit do atual
  (`ocrPipeline.ts`): encode/gravação aproveitam a janela de espera do
  reconhecimento.
- **`maxWidth: 2600`** no decode: nunca carregamos 12 MP na memória, e o
  rodapé continua com ~26 px de altura de caractere (o mínimo recomendado pelo
  ML Kit é 16 px).
- **Sem binarização.** O realce é cinza + estiramento de percentis + unsharp
  (`src/services/ocrPreprocess.ts`), o que preserva o antialiasing dos glifos.

### Título e confirmação por nome

O título é o maior texto da carta (~3–4× o rodapé) e o ML Kit o lê com muito
mais confiança. Ele entra como confirmação/veto das hipóteses do rodapé, nunca
como leitura principal do número:

- **Recorte:** `titleBandRect` é a união da faixa do título nas escalas
  ±15 % — um único recorte cobre carta no guia, maior ou menor.
- **Extração:** `cardTitle.extractTitleText` escolhe a linha de maior glifo
  (altura × letras) — custo de mana e ruído ficam de fora.
- **Casamento:** `cardNameMatchesTitle` normaliza caixa/acento/pontuação e
  compara por distância de edição (≥ 0,6); DFCs testam cada rosto.
- **Catálogo local:** `src/data/cardNames.ts` (~35,6 mil nomes, ~0,7 MB,
  gerado por `scripts/generate-card-names.mjs`) + índice por tokens
  (`cardTitle.createNameMatcher`) resolvem o nome canônico sem rede.
- **Cache:** um acerto em cache só responde se o nome bater com o título (ou
  se for o primeiro candidato sem título) — cache de leitura errada antiga
  não passa na frente de um candidato melhor não cacheado.
- **Seleção:** entre as cartas que existem, vence a primeira cujo `name` bate
  com o título; se nenhuma bater, o resultado é marcado `titleMismatch`.
- **Resgate por nome:** com `titleMismatch` (ou sem card), o nome canônico do
  catálogo vai para `GET /cards/named?exact=<nome>&set=<sigla>` — resolve
  `HOB 14` lido no lugar de `HOB 114` quando o título é
  "Thorin, Mountain-king".

### Tratamentos especiais e casos de borda do título

O recorte do título assume que o nome está na faixa superior da carta
(`TITLE_BOX`: 5 %–83 % da largura, 3,5 %–13 % da altura, união de ±15 % de
escala). O título é só **confirmação/veto**: quando a leitura do topo falha,
o fluxo cai no comportamento antigo (rodapé manda). Comportamento por caso:

- **Borderless / showcase / extended-art** (só HOB tem 92 impressões
  especiais): o nome continua na faixa do topo, mas com tipografia/arte
  diferentes e OCR mais ruidoso. O `createNameMatcher` (tokens + distância de
  edição) corrige erros comuns; se ainda não casar, o hit do rodapé prevalece.
  Risco residual: um título-lixo que coincida com o nome de outra carta do
  catálogo (≥ 0,75) pode disparar o resgate por nome errado.
- **DFC / cartas divididas** (`Frente // Verso`): a faixa lê o título da
  frente; `cardNameMatchesTitle` quebra `card.name` em `//` e testa cada rosto.
  Verso de DFC (180°) não é lido — limitação geral da pipeline.
- **Textless / full-art sem nome:** `titleText = null` → fluxo só de rodapé.
  Se a arte tiver letras grandes dentro da faixa, viram título-lixo: o
  catálogo não casa, o resgate por nome não roda e o hit do rodapé prevalece.
- **Cartas giradas / landscape** (Aftermath, batalhas, verso invertido): nem a
  faixa do título nem o recorte do rodapé cobrem — limitação anterior à
  confirmação por nome.
- **Cartas não-inglesas:** o `name` da Scryfall é em inglês e a carta impressa
  traz o `printed_name` localizado; a similaridade falha e o fluxo cai no
  rodapé. A confirmação por título só funciona em inglês por ora.
- **Variantes com o mesmo nome na mesma edição** (normal × borderless): o
  título não distingue; quem distingue é o `collector_number`.
- **Efeito colateral em cache:** com título presente, um acerto em cache cujo
  `name` não bate com o título é ignorado e o scan faz um POST extra antes de
  cair no hit — correto, mas mais lento em tiros com título ruim.

Possíveis correções (não implementadas, anotadas para quando doer):

1. **Segunda chance de faixa do título:** se a faixa atual não devolver nada,
   tentar uma faixa mais alta (topo ~30 %) só no caminho de falha — pega
   tratamentos com o nome mais baixo/na arte, sem custo no caminho comum.
2. **Nomes localizados:** comparar também com `printed_name` (e
   `card_faces[].printed_name`) — exige buscar a impressão no idioma lido
   (`/cards/:set/:number/:lang`) ou empacotar um catálogo localizado.
3. **Endurecer o resgate por nome:** exigir similaridade maior com o catálogo
   e/ou comprimento mínimo do título, e opcionalmente validar o
   `collector_number` devolvido contra os dígitos lidos — reduz o risco de
   título-lixo virar outra carta.
4. **Orientação:** detectar/rodar recortes em 90°/180° quando o OCR não
   devolver nada (ou usar a orientação reportada pelo ML Kit) — cobre giradas,
   landscape e verso de DFC.
5. **Consciência de tratamento via metadados Scryfall:** `full_art`,
   `border_color`, `frame`, `frame_effects` e `promo_types` só chegam depois
   do lookup; podem informar regras para pular veto/resgate em tratamentos
   estilizados ou alimentar o cache.
6. **Realce no título:** para foil/glossy, tentar o recorte do título com o
   mesmo realce do `saveEnhancedCrop` como segunda tentativa.

### Correção da sigla e consulta

1. `setCodeIndex.repair` valida a sigla contra as ~1.070 edições reais
   (`src/data/setCodes.ts`), corrigindo uma letra parecida (`BL8` → `blb`) —
   só quando existe **uma única** candidata.
2. `rankCandidates` ordena até 6 hipóteses (leitura exata, sigla corrigida,
   demais leituras).
3. `fetchFirstExistingCandidate` manda todas em **uma** `POST
/cards/collection` e escolhe a primeira que existir **cujo nome bata com o
   título lido**. Uma letra errada deixa de custar uma requisição e de virar
   "carta não encontrada".
4. Tiro rejeitado (consenso sem vencedor) ainda leva **uma** consulta de
   resgate, mas só quando as hipóteses que são edições reais apontam para uma
   única impressão (`pickRescueCandidate`) — discordância de verdade e lixo
   sozinho continuam sem consulta. É o caso de dois recortes lerem texto de
   regra e um ler o rodapé real. Sem card, o erro do tiro aparece com a dica do
   motivo.
5. Título desmente todas as hipóteses (ou nada existiu): resgate por nome no
   `/cards/named?exact&set` (item acima). Falhou também, vale o primeiro
   candidato existente (comportamento antigo).
6. Falhou tudo: o modal de digitação abre com o código lido pré-preenchido.

## Corpus e replay (somente em desenvolvimento)

A foto em resolução cheia é a única coisa que precisa vir da câmera: todos os
recortes, formatos e realces são deriváveis da mesma foto.

1. Abra o painel **Debug OCR**, alinhe a carta e toque em **Ler carta**.
2. Digite o gabarito (`BLB 64`) e toque em **Salvar**.
3. Repita em 10 cartas × 4 condições (alinhada, 20 % mais longe, ~10° torta,
   com reflexo/lanterna).
4. Toque em **Replay** para rodar a escada inteira em todas as fotos e ver
   `exatos / errados / sem leitura / erros`.

As fotos ficam em `ocr-corpus/` no sandbox do app e **não** vão para o repo.

## Regenerar as listas da Scryfall

```bash
node scripts/generate-set-codes.mjs
node scripts/generate-card-names.mjs
```

Rode a cada release (edições vêm de `GET https://api.scryfall.com/sets`; nomes
de `GET https://api.scryfall.com/catalog/card-names`).

## Limitações conhecidas

- Rodapé no formato antigo `SET-NÚMERO` (PLST) é rejeitado de propósito.
- Foil e cartas muito glossy ainda dependem do realce e do recorte amplo.
- A escada cobre carta entre 0,85× e 1,15× do guia; **carta pequena** só é
  coberta pelo recorte `wide`, o último degrau.
- Cartas giradas/landscape e versos de DFC (180°) não são cobertos por nenhum
  recorte.
- Confirmação/veto por título só funciona em cartas em inglês e assume o nome
  na faixa superior; tratamentos especiais e possíveis correções estão em
  [Tratamentos especiais e casos de borda do título](#tratamentos-especiais-e-casos-de-borda-do-título).
- iOS usa o mesmo ML Kit; uma troca por Apple Vision (melhor em texto pequeno,
  com correção de idioma desligada) é candidata se o corpus mostrar necessidade.
