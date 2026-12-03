/**
 * Fila FIFO global para transações no banco único do app.
 *
 * O `withTransactionAsync` do expo-sqlite não é reentrante: um `BEGIN`
 * emitido enquanto outra transação está aberta falha com
 * "cannot start a transaction within a transaction", e o `ROLLBACK` do
 * catch encerra a transação do chamador anterior. Toques rápidos de
 * quantidade (ou qualquer par de mutations concorrentes) esbarram nisso.
 * Serializar as transações garante que cada par BEGIN/COMMIT fique
 * íntegro, sem reintroduzir trava de UI.
 *
 * Task não pode abrir outra transação via `enqueueTransaction` — isso
 * deixaria a fila esperando por si mesma (deadlock). Nenhuma task atual
 * aninha transações.
 */
let tail: Promise<unknown> = Promise.resolve();

export function enqueueTransaction<T>(task: () => Promise<T>): Promise<T> {
  // Ignora o resultado anterior (sucesso ou falha) para a fila nunca
  // parar; a falha da task corrente continua sendo propagada ao chamador.
  const run = tail.then(
    () => task(),
    () => task(),
  );

  tail = run.then(
    () => undefined,
    () => undefined,
  );

  return run;
}
