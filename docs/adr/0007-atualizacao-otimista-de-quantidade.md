# Atualização otimista de quantidade e fluxo de dados do detalhe da lista

A quantidade de um item da lista (+/−) é editada com atualização otimista: o patch local troca apenas o item tocado e recalcula os totais na hora, enquanto a escrita no SQLite roda em paralelo. Em falha de escrita, um reload completo do detalhe reverte o estado e a mensagem de erro aparece no header — o banco vence, a UI nunca mente por mais de um ciclo.

O indicador de pendência do row (opacidade reduzida, spinner no lugar do botão remover e a trava global que impedia toques em qualquer linha durante uma escrita) deixa de existir. Com o número atualizando instantaneamente, o indicador só piscaria por milissegundos e a trava global eliminaria o benefício de toques rápidos; o feedback fica por conta do número, do pulso de quantidade que já existia e do botão − desabilitado naturalmente em quantidade 1.

A recência da lista (`lists.last_accessed_at`, que ordena a home) passa a ser escrita uma única vez por abertura, no efeito de foco. Nem o reload, nem os toques de quantidade escrevem nesse campo: "última acessada" volta a significar a última lista aberta, não a última com um toque no stepper.

## Consequências

- Tocar +/− custa uma única escrita em `list_items` (não há mais o `UPDATE lists` por toque nem o reload completo de todos os rows).
- Os callbacks das linhas recebem o `CardListItem` inteiro e ficam estáveis para a vida da tela; com o `React.memo` da `ListItemRow`, só a linha efetivamente alterada re-renderiza.
- O foco que volta sem mudanças (ex.: abrir o scanner e voltar sem escanear) não troca o estado da lista: a comparação estrutural (`listDetailsEqual`, em `utils/listPrice`) ignora `lastAccessedAt` de propósito e evita a troca de identidade de todos os objetos.
- O header (`ListHeader`) é memoizado e dono do fluxo completo de "Atualizar preços" (estado, progresso e execução): cada tick de progresso do Scryfall re-renderiza só o header, não a lista.
- Os modais vivem em um único estado discriminado na tela (`ListModal`), renderizados pelo host sem estado `ListModals`; no máximo um modal fica aberto por vez e os hand-offs (detalhe → editar preço → remover override) viram uma única troca de estado.
- O contexto de cotação é dividido em dados (`rate`, `currency`, `setCurrency`) e status (flags/erro/refresh): as linhas consomem só dados via `useMoney` e não re-renderizam quando o spinner da cotação liga e desliga.
- Em lista com centenas de itens, `initialNumToRender` e `maxToRenderPerBatch` reduzem o custo de montagem inicial; `windowSize` e `removeClippedSubviews` ficam para depois de medir em dispositivo real.
- Falha de escrita de quantidade exibe `errors.updateQuantity` e recarrega o detalhe do banco — caminho raro e auto-regenerativo.
- Sem a trava de UI, transações do banco passam a ser serializadas na camada de dados (`src/db/transactionQueue.ts`, aplicada no `getDatabase`): o `withTransactionAsync` do expo-sqlite não é reentrante, e transações concorrentes no mesmo connection corrompem o par BEGIN/COMMIT de ambas (BEGIN aninhado + ROLLBACK que encerra a transação alheia). Era a causa do erro "não foi possível atualizar a quantidade" em toques rápidos.

## Alternativas consideradas

- **Aguardar a escrita antes de atualizar a UI (await-then-patch)**: mais simples, sem rollback, mas mantém a percepção de atraso do toque e o botão preso durante a escrita; o SQLite local é rápido, porém o patch otimista é mais barato ainda.
- **Rollback por patch inverso** (quantidade ∓1 + recálculo local): evita o reload, mas assume que o modelo local espelha o banco — exatamente a suposição que acabou de falhar; o reload cobre também estados imprevistos (item apagado por outro fluxo, por exemplo).
- **Manter o indicador de pendência por linha, sem trava global**: preservaria alguma noção de "gravando", mas com escritas de milissegundos vira flicker imperceptível e estado a mais em cada row.
- **Migração com coluna `updated_at` para pular o reload do refoco**: pularia a leitura inteira, mas todo escritor (add, remove, ±, override, rename, refresh de preços) precisaria manter a coluna; qualquer esquecimento viraria bug de UI desatualizada. A comparação estrutural resolve o problema real (re-render à toa) sem schema novo.
- **Flags booleanas separadas para os modais**: manteria seis estados soltos com hand-offs de duas escritas que podem dessincronizar; o union enforced um modal por vez.
- **Manter a trava global de toques para serializar as mutations**: funcionava por acidente (era a única coisa impedindo transações concorrentes), mas sacrificava toques rápidos; a serialização correta mora na camada de dados, uma vez para todos os usuários do banco (quantidade, scan, refresh de preços).
