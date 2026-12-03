import * as SQLite from 'expo-sqlite';
import { migrateDatabase } from './migrations';
import { enqueueTransaction } from './transactionQueue';

/** Banco único do app: cache de cartas + listas. */
export const DATABASE_NAME = 'mtg_scanner_cache.db';

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Transações do banco compartilhado passam por uma fila global: o
 * `withTransactionAsync` do expo-sqlite não é reentrante e transações
 * concorrentes se corrompem mutuamente (BEGIN aninhado + ROLLBACK que
 * encerra a transação alheia). Os demais métodos são delegados como estão.
 */
function serializeTransactions(
  db: SQLite.SQLiteDatabase,
): SQLite.SQLiteDatabase {
  return new Proxy(db, {
    get(target, property, receiver) {
      if (property === 'withTransactionAsync') {
        return ((task: () => Promise<void>) =>
          enqueueTransaction(() =>
            target.withTransactionAsync(task),
          )) as SQLite.SQLiteDatabase['withTransactionAsync'];
      }

      const value = Reflect.get(target, property, target);

      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/**
 * Abre (uma única vez) o banco compartilhado e garante que as migrations
 * estejam aplicadas. Todos os serviços devem usar esta função em vez de
 * chamar `openDatabaseAsync` diretamente.
 */
export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    const promise = (async () => {
      const db = await SQLite.openDatabaseAsync(DATABASE_NAME);

      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
      `);

      await migrateDatabase(db);

      return serializeTransactions(db);
    })();

    databasePromise = promise;

    // Se a abertura/migração falhar, permite tentar de novo na próxima chamada.
    promise.catch(() => {
      if (databasePromise === promise) {
        databasePromise = null;
      }
    });
  }

  return databasePromise;
}
