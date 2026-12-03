# Modal de detalhe do List item

O row da lista é denso: miniatura, preço, quantidade e remoção. Para ver a carta com clareza, tocar na imagem/nome abre um modal centrado (`AnimatedModal`) com a imagem em largura total, identidade da Printing, quantidade e todos os dados de preço — mercado, entrada, override, observação, última adição e atualização.

O modal é somente leitura e usa o snapshot local: não busca oracle text nem consulta a Scryfall. O botão "Editar preço" fecha o detalhe e abre o `PriceOverrideModal` existente; ao fechar o editor, o usuário volta para a lista. Isso evita empilhar dois `Modal` nativos, padrão que o app ainda não usa.

A imagem grande vem de `imageUriLarge`, novo campo opcional do snapshot. Listas antigas continuam com `imageUriNormal` até o próximo "Atualizar preços", que já recebe as cartas completas da Scryfall e passa a gravar apenas as URIs no JSON do snapshot, preservando nome, tipo, raridade e acabamentos (ADR 0004). O row continua usando a imagem normal, menor.

## Consequências

- O detalhe passa a ser o lugar de leitura dos dados de preço antes exclusivos do modal de edição (ADR 0005).
- O chip de preço do row continua abrindo a edição diretamente.
- O bloco imagem+nome ganha um chevron e um único label de acessibilidade.
- O modal herda a moeda ativa da lista; não duplica o `CurrencyToggle`.
- A resolução maior só aparece em itens novos ou após um refresh de preços.

## Alternativas consideradas

- **Bottom sheet arrastável como o `CardResultSheet`**: duplicaria o gesto e o estado do scanner; o modal centrado reutiliza o shell dos modais já usados na lista.
- **Empilhar o editor de preço sobre o detalhe**: melhor continuidade, mas dois `Modal` nativos simultâneos sem precedente no app e com risco no iOS.
- **Buscar oracle text ou a carta completa ao abrir**: introduce rede, loading e falha offline num fluxo local-first.
- **Reconstruir o snapshot inteiro no refresh**: descongelaria nome, tipo e raridade sem necessidade; o backfill fica restrito às imagens.
