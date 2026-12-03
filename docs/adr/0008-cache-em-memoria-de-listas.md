# Cache em memória do detalhe e dos resumos de listas

Reabrir uma lista (ou a Home / "Todas as listas") nesta sessão pinta no primeiro frame: os hooks hidratam o estado sincronamente de um cache em memória antes de qualquer I/O, e o efeito de foco valida contra o SQLite logo em seguida, aplicando só o que mudou. O padrão é stale-while-revalidate com o banco local como fonte da verdade — a validação usa `listDetailsEqual` (comparação estrutural que ignora `lastAccessedAt`) no detalhe, e o merge canônico nos resumos.

O cache dos resumos guarda um único array canônico ordenado por recência (igual ao `ORDER BY` do SQL). A Home pede os 3 mais recentes, que são por definição o topo do array; o merge do refetch de "N recentes" recoloca as entradas na frente e deduplica pelo id, preservando a ordem do restante. "Todas as listas" refaz o array inteiro.

Escrita sempre passa pelo mesmo ponto: `applyDetail` e `applySummaries` atualizam estado e cache juntos, então o cache nunca diverge do estado em tela. Exclusão de lista invalida os dois caches explicitamente — é o único caminho de mutation que não recarrega (a tela sai da navegação).

Os caches são voláteis por design: morrem com o processo, e o app é local-first — o "servidor" está a milissegundos de distância, e qualquer inconsistência residual é corrigida pelo refetch do foco seguinte.

## Consequências

- Reabrir lista, Home ou "Todas as listas" não mostra mais o estado de carregamento; a primeira abertura da sessão continua com carregamento legítimo (nada para hidratar).
- Dados alterados fora da tela (ex.: scanner adiciona cartas) aparecem no padrão stale-while-revalidate: linhas velhas por dezenas de milissegundos até o refetch do foco.
- Detalhe tem limite de 24 listas (evita memória crescer sem freio com listas grandes); resumos, 100 entradas. Evicted volta a recarregar do banco na próxima abertura.
- Nenhuma dependência nova; a interface dos hooks não mudou (`detail/summaries, isLoading, error, reload`), então telas e componentes não foram tocados — exceto a invalidação pós-exclusão.
- Se o app passar a ter estado de servidor de verdade (rede lenta, retries, invalidação entre muitas telas), o mesmo contrato de hooks permite trocar a implementação por TanStack Query sem tocar nas telas.

## Alternativas consideradas

- **TanStack Query (`@tanstack/react-query`)**: traria cache, refetch on focus e `useMutation` prontos, mas a maioria da maquinaria (retry/backoff, estados de rede, dedupe de rede) é redundante para um banco local de milissegundos; exigiria dependência nova e provider. Descartado por enquanto — o contrato dos hooks mantém a porta aberta.
- **Passar o `ListSummary` pela rota para pintar o header na primeira abertura**: melhora só o primeiro acesso e acopla telas via params; o cache cobre o caso comum (reabertura) sem esse acoplamento.
- **Sem cache (status quo)**: todo retorno à tela pisca carregamento de tela inteira, apesar dos dados já estarem no dispositivo.
