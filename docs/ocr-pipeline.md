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

### Correção da sigla e consulta

1. `setCodeIndex.repair` valida a sigla contra as ~1.070 edições reais
   (`src/data/setCodes.ts`), corrigindo uma letra parecida (`BL8` → `blb`) —
   só quando existe **uma única** candidata.
2. `rankCandidates` ordena até 6 hipóteses (leitura exata, sigla corrigida,
   demais leituras).
3. `fetchFirstExistingCandidate` manda todas em **uma** `POST
/cards/collection` e usa a primeira que existir. Uma letra errada deixa de
   custar uma requisição e de virar "carta não encontrada".
4. Tiro rejeitado (consenso sem vencedor) ainda leva **uma** consulta de
   resgate, mas só quando as hipóteses que são edições reais apontam para uma
   única impressão (`pickRescueCandidate`) — discordância de verdade e lixo
   sozinho continuam sem consulta. É o caso de dois recortes lerem texto de
   regra e um ler o rodapé real. Sem card, o erro do tiro aparece com a dica do
   motivo.
5. Falhou tudo: o modal de digitação abre com o código lido pré-preenchido.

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

## Regenerar a lista de edições

```bash
node scripts/generate-set-codes.mjs
```

Rode a cada release (a lista vem de `GET https://api.scryfall.com/sets`).

## Limitações conhecidas

- Rodapé no formato antigo `SET-NÚMERO` (PLST) é rejeitado de propósito.
- Foil e cartas muito glossy ainda dependem do realce e do recorte amplo.
- A escada cobre carta entre 0,85× e 1,15× do guia; **carta pequena** só é
  coberta pelo recorte `wide`, o último degrau.
- iOS usa o mesmo ML Kit; uma troca por Apple Vision (melhor em texto pequeno,
  com correção de idioma desligada) é candidata se o corpus mostrar necessidade.
