import * as SQLite from 'expo-sqlite';
import { migrateDatabase } from './migrations';
import { enqueueTransaction } from './transactionQueue';

export const DATABASE_NAME = 'mtg_scanner_cache.db';

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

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

    promise.catch(() => {
      if (databasePromise === promise) {
        databasePromise = null;
      }
    });
  }

  return databasePromise;
}
