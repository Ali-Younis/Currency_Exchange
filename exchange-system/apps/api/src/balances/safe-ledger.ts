import { Decimal } from '@prisma/client/runtime/client';

/**
 * The Safe ledger helpers. Must be called inside a Prisma transaction so a
 * transaction and its safe movements commit or roll back together.
 * Commission is already deducted inside amountIn/amountOut, so it is stored
 * on entries for visibility only and never moves cash separately.
 */
export interface SafeMovement {
  currencyId: string;
  delta: Decimal;
  commission?: Decimal | null;
}

export async function applySafeMovements(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  movements: SafeMovement[],
  meta: {
    type: string;
    userId?: string;
    note?: string;
    receiptNumber?: string;
    transactionId?: string;
    sessionDate?: Date;
  },
) {
  const entries = [];
  for (const m of movements) {
    if (m.delta.isZero()) continue;
    const current = await tx.safeBalance.findUnique({ where: { currencyId: m.currencyId } });
    const before = new Decimal(current?.amount?.toString() ?? '0');
    const after = before.plus(m.delta);
    await tx.safeBalance.upsert({
      where: { currencyId: m.currencyId },
      update: { amount: after },
      create: { currencyId: m.currencyId, amount: after },
    });
    entries.push(
      await tx.safeEntry.create({
        data: {
          currencyId: m.currencyId,
          type: meta.type,
          delta: m.delta,
          balanceAfter: after,
          commission: m.commission ?? null,
          note: meta.note ?? null,
          receiptNumber: meta.receiptNumber ?? null,
          transactionId: meta.transactionId ?? null,
          userId: meta.userId ?? null,
          sessionDate: meta.sessionDate ?? null,
        },
      }),
    );
  }
  return entries;
}

/** Movements for a BUY/SELL/CROSS transaction: currency in +, currency out -. */
export function transactionMovements(dto: {
  currencyInId: string;
  amountIn: string;
  currencyOutId: string;
  amountOut: string;
  commission1?: string;
  commission2?: string;
}): SafeMovement[] {
  return [
    {
      currencyId: dto.currencyInId,
      delta: new Decimal(dto.amountIn),
      commission: dto.commission1 ? new Decimal(dto.commission1) : null,
    },
    {
      currencyId: dto.currencyOutId,
      delta: new Decimal(dto.amountOut).negated(),
      commission: dto.commission2 ? new Decimal(dto.commission2) : null,
    },
  ];
}

/**
 * Check the safe can cover the outgoing leg. Returns null when it can,
 * otherwise the shortfall details. Same-currency in/out nets off.
 * Must run inside the same serializable transaction as the movements.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function checkSafeCoversOut(tx: any, dto: {
  currencyInId: string; amountIn: string; currencyOutId: string; amountOut: string;
}): Promise<{ available: Decimal; requested: Decimal; shortfall: Decimal } | null> {
  const current = await tx.safeBalance.findUnique({ where: { currencyId: dto.currencyOutId } });
  let available = new Decimal(current?.amount?.toString() ?? '0');
  if (dto.currencyInId === dto.currencyOutId) available = available.plus(new Decimal(dto.amountIn));
  const requested = new Decimal(dto.amountOut);
  if (requested.lte(available)) return null;
  return { available, requested, shortfall: requested.minus(available) };
}
