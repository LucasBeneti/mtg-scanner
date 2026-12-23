import assert from 'node:assert/strict';
import test from 'node:test';
import { enqueueTransaction } from '../transactionQueue.ts';

const NATIVE_OP = () => new Promise((resolve) => setImmediate(resolve));

class FakeSQLiteDatabase {
  constructor() {
    this.quantities = new Map([[1, 2]]);
    this.inTransaction = false;
  }

  async execAsync(sql: string): Promise<void> {
    if (sql === 'BEGIN') {
      if (this.inTransaction) {
        throw new Error('cannot start a transaction within a transaction');
      }
      this.inTransaction = true;
      return;
    }

    if (sql === 'COMMIT') {
      if (!this.inTransaction) {
        throw new Error('cannot commit - no transaction is active');
      }
      this.inTransaction = false;
      return;
    }

    if (sql === 'ROLLBACK') {
      if (!this.inTransaction) {
        throw new Error('cannot rollback - no transaction is active');
      }
      this.inTransaction = false;
      return;
    }

    throw new Error(`unexpected exec: ${sql}`);
  }

  async getFirstAsync(sql: string, params: unknown[]): Promise<unknown> {
    await NATIVE_OP();

    if (/SELECT quantity FROM list_items/.test(sql)) {
      return { quantity: this.quantities.get(params[0] as number) };
    }

    throw new Error(`unexpected select: ${sql}`);
  }

  async runAsync(sql: string, params: unknown[]): Promise<void> {
    await NATIVE_OP();

    if (/UPDATE list_items SET quantity = quantity \+ 1/.test(sql)) {
      const id = params[0] as number;
      this.quantities.set(id, (this.quantities.get(id) ?? 0) + 1);
      return;
    }

    if (/UPDATE list_items SET quantity = quantity - 1/.test(sql)) {
      const id = params[0] as number;
      this.quantities.set(id, (this.quantities.get(id) ?? 0) - 1);
      return;
    }

    throw new Error(`unexpected update: ${sql}`);
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    try {
      await this.execAsync('BEGIN');
      await task();
      await this.execAsync('COMMIT');
    } catch (error) {
      try {
        await this.execAsync('ROLLBACK');
      } catch {}
      throw error;
    }
  }
}

async function incrementItemQuantity(db: FakeSQLiteDatabase, itemId: number) {
  let nextQuantity = 0;

  await enqueueTransaction(() =>
    db.withTransactionAsync(async () => {
      const item = await db.getFirstAsync(
        'SELECT quantity FROM list_items WHERE id = ?',
        [itemId],
      );

      if (!item) {
        throw new Error('ListItemNotFoundError');
      }

      await db.runAsync(
        'UPDATE list_items SET quantity = quantity + 1 WHERE id = ?',
        [itemId],
      );

      nextQuantity = (item as { quantity: number }).quantity + 1;
    }),
  );

  return nextQuantity;
}

async function decrementItemQuantity(db: FakeSQLiteDatabase, itemId: number) {
  let nextQuantity = 0;

  await enqueueTransaction(() =>
    db.withTransactionAsync(async () => {
      const item = await db.getFirstAsync(
        'SELECT quantity FROM list_items WHERE id = ?',
        [itemId],
      );

      if (!item) {
        throw new Error('ListItemNotFoundError');
      }

      if (item.quantity <= 1) {
        nextQuantity = item.quantity;
        return;
      }

      await db.runAsync(
        'UPDATE list_items SET quantity = quantity - 1 WHERE id = ?',
        [itemId],
      );

      nextQuantity = item.quantity - 1;
    }),
  );

  return nextQuantity;
}

test('concurrent transactions without the queue fail (the original bug)', async () => {
  const db = new FakeSQLiteDatabase();

  const rawWithTransaction = async () => {
    let nextQuantity = 0;

    await db.withTransactionAsync(async () => {
      const item = await db.getFirstAsync(
        'SELECT quantity FROM list_items WHERE id = ?',
        [1],
      );

      await db.runAsync(
        'UPDATE list_items SET quantity = quantity + 1 WHERE id = ?',
        [1],
      );

      nextQuantity = item.quantity + 1;
    });

    return nextQuantity;
  };

  const outcomes = await Promise.allSettled([
    rawWithTransaction(),
    rawWithTransaction(),
  ]);

  for (const outcome of outcomes) {
    assert.equal(outcome.status, 'rejected');
  }
});

test('concurrent increments in the queue all add up', async () => {
  const db = new FakeSQLiteDatabase();

  const results = await Promise.all([
    incrementItemQuantity(db, 1),
    incrementItemQuantity(db, 1),
    incrementItemQuantity(db, 1),
  ]);

  assert.deepEqual(results, [3, 4, 5]);
  assert.equal(db.quantities.get(1), 5);
});

test('concurrent increment and decrement in the queue finish correctly', async () => {
  const db = new FakeSQLiteDatabase();

  const results = await Promise.all([
    incrementItemQuantity(db, 1),
    decrementItemQuantity(db, 1),
    incrementItemQuantity(db, 1),
    decrementItemQuantity(db, 1),
  ]);

  // Deterministic order: 2 → +1 → −1 → +1 → −1.
  assert.deepEqual(results, [3, 2, 3, 2]);
  assert.equal(db.quantities.get(1), 2);
});

test('a failing task does not block the queue for the next one', async () => {
  const db = new FakeSQLiteDatabase();

  await assert.rejects(
    enqueueTransaction(() =>
      db.withTransactionAsync(async () => {
        throw new Error('ListItemNotFoundError');
      }),
    ),
    /ListItemNotFoundError/,
  );

  const nextQuantity = await incrementItemQuantity(db, 1);

  assert.equal(nextQuantity, 3);
  assert.equal(db.quantities.get(1), 3);
});
