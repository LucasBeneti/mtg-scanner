# MTG Scanner

Contexto do app que identifica impressões de cartas de Magic: The Gathering pela câmera e exibe preços.

## Language

**Card**:
O objeto abstrato de Magic (nome, texto oracle, tipo), independente de edição e acabamento.
_Avoid_: carta genérica

**Printing**:
Uma edição específica de um Card, identificada por Set + Collector number. É o que tem preço e imagem próprios.
_Avoid_: versão, variante

**Set**:
A coleção editorial à qual uma Printing pertence (ex.: FDN, BLB).
_Avoid_: edição, coleção

**Collector number**:
O identificador de uma Printing dentro do Set (ex.: 125, 125a, 125★).
_Avoid_: número da carta, código

**Card face**:
Uma das faces de um Card de duas faces; nome, texto oracle e imagem podem variar por face.
_Avoid_: lado, verso

**Finish**:
O acabamento físico de uma Printing: normal, foil ou etched.
_Avoid_: tipo, variante

**Scan**:
Uma foto tirada pelo usuário a partir da qual o app tenta extrair o Set e o Collector number.
_Avoid_: captura, leitura

**Scan attempt**:
Um recorte da mesma foto, processado pelo OCR e pelo parser. Um Scan tem até cinco Scan attempts (a escada de OCR).
_Avoid_: tentativa, rung, passada

**Confirmation**:
A regra que aceita o resultado de um Scan. Uma âncora estrita (`SET • IDIOMA` completo) é aceita de imediato; uma leitura frouxa (sigla e número na mesma linha, ou sigla na linha de baixo) só vira Confirmation quando dois Scan attempts concordam com o mesmo código. Sem concordância não há consulta à Scryfall.
_Avoid_: match, detecção, voto

**Collector window**:
A região da Printing, no canto inferior esquerdo impresso, onde ficam o Set, o Collector number e o código de idioma. É a mesma região desenhada como guia amarelo e a base de todos os recortes do OCR.
_Avoid_: caixa amarela, recorte, sub-caixa

**User focus lock**:
A trava de foco definida pelo usuário ao tocar na pré-visualização: o foco da câmera desloca para o ponto tocado e fica travado ali (só AF; exposição e balanço de branco continuam automáticos) até o próximo toque. O disparo do Scan nunca altera o foco; sem trava, a câmera usa o AF contínuo padrão.
_Avoid_: autofoco do app, foco automático

**Focus ring**:
Indicador visual temporário que aparece no ponto tocado da pré-visualização ao definir uma User focus lock.
_Avoid_: anel de foco, marca de foco

**List**:
Um agrupamento nomeado de cartas que o usuário possui. Listas são independentes e podem se sobrepor.
_Avoid_: coleção, inventário

**List item**:
Uma Printing + Finish dentro de uma List, com uma quantidade.
_Avoid_: carta, cópia

**Entry price**:
A cotação de mercado de um Finish no momento da última adição do List item à List. Fica congelada até uma nova adição.
_Avoid_: preço do scan, preço de compra

**Current price**:
A cotação mais recente obtida para o Finish de um List item.
_Avoid_: preço de hoje, preço de venda

**Price override**:
Um preço unitário definido manualmente pelo usuário para um List item, com observação opcional e data da última edição. Tem precedência sobre Current price e Entry price no Estimated value, mas não substitui o Current price no banco.
_Avoid_: preço manual, preço corrigido, preço pago

**Estimated value**:
O valor de uma List calculado como `quantity × (Price override ?? Current price ?? Entry price)`.
_Avoid_: valor da coleção

**Last accessed**:
A última abertura ou modificação de uma List; é o critério de ordenação da Home.
_Avoid_: última edição

**Copy**:
Uma instância física individual de uma carta. Não é modelada no MVP; `quantity` é apenas uma contagem no List item.
_Avoid_: unidade
