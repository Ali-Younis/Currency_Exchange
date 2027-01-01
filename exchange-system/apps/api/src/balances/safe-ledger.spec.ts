// Prisma client is generated at Docker build time; mock its Decimal
// (the Decimal Prisma re-exports) so this unit test runs anywhere.
jest.mock('@prisma/client', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Prisma: { Decimal: require('@prisma/client/runtime/client').Decimal },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Decimal = require('@prisma/client/runtime/client').Decimal;
import { applySafeMovements, transactionMovements } from './safe-ledger';

function fakeTx(initial: Record<string, string> = {}) {
  const balances = new Map(Object.entries(initial));
  const entries: any[] = [];
  return {
    balances,
    entries,
    safeBalance: {
      findUnique: async ({ where }: any) =>
        balances.has(where.currencyId)
          ? { currencyId: where.currencyId, amount: new Decimal(balances.get(where.currencyId)!) }
          : null,
      upsert: async ({ where, update, create }: any) => {
        balances.set(where.currencyId, (update.amount ?? create.amount).toString());
      },
    },
    safeEntry: {
      create: async ({ data }: any) => {
        const e = { id: `e${entries.length + 1}`, ...data };
        entries.push(e);
        return e;
      },
    },
  };
}

describe('The Safe ledger', () => {
  it('BUY: foreign in, GBP out (commission already deducted, not added)', async () => {
    const tx = fakeTx({ GBP: '4065', USD: '1939' });
    await applySafeMovements(
      tx,
      transactionMovements({
        currencyInId: 'USD', amountIn: '100',
        currencyOutId: 'GBP', amountOut: '75', commission1: '5',
      }),
      { type: 'BUY', receiptNumber: 'TXN-B-1' },
    );
    expect(tx.balances.get('USD')).toBe('2039');
    expect(tx.balances.get('GBP')).toBe('3990');
    expect(tx.entries).toHaveLength(2);
    expect(tx.entries[0].commission.toString()).toBe('5');
  });

  it('CROSS: two cash movements, no separate GBP commission movement', async () => {
    const tx = fakeTx({ USD: '500', EUR: '500', GBP: '1000' });
    await applySafeMovements(
      tx,
      transactionMovements({
        currencyInId: 'USD', amountIn: '100',
        currencyOutId: 'EUR', amountOut: '85', commission1: '2', commission2: '3',
      }),
      { type: 'CROSS' },
    );
    expect(tx.balances.get('USD')).toBe('600');
    expect(tx.balances.get('EUR')).toBe('415');
    expect(tx.balances.get('GBP')).toBe('1000');
    expect(tx.entries).toHaveLength(2);
  });

  it('fresh start + manual correction logs delta with balanceAfter', async () => {
    const tx = fakeTx();
    await applySafeMovements(tx, [{ currencyId: 'GBP', delta: new Decimal('4065') }], { type: 'MANUAL' });
    await applySafeMovements(tx, [{ currencyId: 'GBP', delta: new Decimal('-65') }], { type: 'MANUAL' });
    expect(tx.balances.get('GBP')).toBe('4000');
    expect(tx.entries[1].balanceAfter.toString()).toBe('4000');
  });

  it('allows negative balances (warn in UI, never block)', async () => {
    const tx = fakeTx({ EUR: '10' });
    await applySafeMovements(tx, [{ currencyId: 'EUR', delta: new Decimal('-25') }], { type: 'SELL' });
    expect(tx.balances.get('EUR')).toBe('-15');
  });
});

describe('checkSafeCoversOut', () => {
  const { checkSafeCoversOut } = require('./safe-ledger');
  const txWith = (amount: string | null) => ({
    safeBalance: { findUnique: async () => (amount === null ? null : { amount }) },
  });
  it('allows when balance covers the out leg', async () => {
    await expect(checkSafeCoversOut(txWith('1000'), {
      currencyInId: 'gbp', amountIn: '500', currencyOutId: 'eur', amountOut: '580',
    })).resolves.toBeNull();
  });
  it('reports shortfall when it does not', async () => {
    const r = await checkSafeCoversOut(txWith('100'), {
      currencyInId: 'gbp', amountIn: '500', currencyOutId: 'eur', amountOut: '580',
    });
    expect(r.available.toString()).toBe('100');
    expect(r.shortfall.toString()).toBe('480');
  });
  it('treats a missing safe row as zero', async () => {
    const r = await checkSafeCoversOut(txWith(null), {
      currencyInId: 'gbp', amountIn: '10', currencyOutId: 'kwd', amountOut: '3',
    });
    expect(r.available.toString()).toBe('0');
  });
});
