import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SetOpeningBalanceDto } from './dto/set-balance.dto';
import { SetSafeDto } from './dto/set-safe.dto';
import { applySafeMovements } from './safe-ledger';

@Injectable()
export class BalancesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ── The Safe ──────────────────────────────────────────────

  async getSafe() {
    const [currencies, balances] = await Promise.all([
      this.prisma.currency.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.safeBalance.findMany(),
    ]);
    const map = new Map(balances.map((b) => [b.currencyId, b.amount]));
    return {
      initialized: balances.length > 0,
      rows: currencies.map((c) => ({
        currencyId: c.id,
        currencyCode: c.code,
        currencyNameEn: c.nameEn,
        currencyNameAr: c.nameAr,
        symbol: c.symbol,
        countryCode: c.countryCode,
        amount: new Prisma.Decimal(map.get(c.id)?.toString() ?? '0').toFixed(2),
      })),
    };
  }

  /** Manual absolute correction (admin only, enforced in controller). */
  async setSafe(dto: SetSafeDto, userId: string) {
    const result = await this.prisma.$transaction(
      async (tx) => {
        const movements = [];
        for (const e of dto.entries) {
          const current = await tx.safeBalance.findUnique({ where: { currencyId: e.currencyId } });
          const before = new Prisma.Decimal(current?.amount?.toString() ?? '0');
          const target = new Prisma.Decimal(e.amount);
          if (target.lt(0)) {
            throw new BadRequestException('Safe amounts cannot be negative.');
          }
          movements.push({ currencyId: e.currencyId, delta: target.minus(before) });
        }
        return applySafeMovements(tx, movements, {
          type: 'MANUAL',
          userId,
          note: dto.note,
          sessionDate: new Date(new Date().toISOString().split('T')[0]),
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await this.audit.log({
      userId,
      action: 'SET_SAFE_BALANCE',
      entity: 'SafeBalance',
      payload: {
        entries: dto.entries.map((e) => ({ currencyId: e.currencyId, amount: e.amount })),
        note: dto.note ?? null,
      },
    });
    return { updated: result.length, safe: await this.getSafe() };
  }

  async getSafeLog(params: { currencyId?: string; type?: string; page?: number; pageSize?: number }) {
    const page = Math.max(params.page ?? 1, 1);
    const pageSize = Math.min(Math.max(params.pageSize ?? 15, 1), 1000);
    const where = {
      ...(params.currencyId ? { currencyId: params.currencyId } : {}),
      ...(params.type ? { type: params.type } : {}),
    };
    const total = await this.prisma.safeEntry.count({ where });
    const entries = await this.prisma.safeEntry.findMany({
      where,
      include: {
        currency: { select: { code: true } },
        user: { select: { username: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { total, page, pageSize, totalPages: Math.max(Math.ceil(total / pageSize), 1), entries: entries.map((e) => ({
      id: e.id,
      createdAt: e.createdAt,
      type: e.type,
      currencyId: e.currencyId,
      currencyCode: e.currency.code,
      delta: e.delta.toFixed(2),
      balanceAfter: e.balanceAfter.toFixed(2),
      commission: e.commission?.toFixed(2) ?? null,
      note: e.note,
      receiptNumber: e.receiptNumber,
      transactionId: e.transactionId,
      sessionDate: e.sessionDate,
      user: e.user,
    })) };
  }

  // ── Compatibility (dashboard / reports) ───────────────────

  /** Live safe amounts, with today's transaction totals for context. */
  async getCurrentBalances(sessionDate?: string) {
    const today = sessionDate ?? new Date().toISOString().split('T')[0];
    const dateKey = new Date(today);
    const [safe, txns] = await Promise.all([
      this.getSafe(),
      this.prisma.transaction.findMany({ where: { sessionDate: dateKey, isVoided: false } }),
    ]);
    return safe.rows.map((r) => {
      const buys = txns
        .filter((t) => t.currencyInId === r.currencyId)
        .reduce((s, t) => s + parseFloat(t.amountIn.toString()), 0);
      const sells = txns
        .filter((t) => t.currencyOutId === r.currencyId)
        .reduce((s, t) => s + parseFloat(t.amountOut.toString()), 0);
      return {
        currencyId: r.currencyId,
        currencyCode: r.currencyCode,
        currencyNameEn: r.currencyNameEn,
        currencyNameAr: r.currencyNameAr,
        symbol: r.symbol,
        countryCode: r.countryCode,
        openingBalance: r.amount,
        totalBuys: buys.toFixed(2),
        totalSells: sells.toFixed(2),
        currentBalance: r.amount,
      };
    });
  }

  // ── Legacy opening balances (kept for historical reports) ──

  async getByDate(sessionDate: string) {
    const date = new Date(sessionDate);
    const all = await this.prisma.openingBalance.findMany({
      where: { sessionDate: { lte: date } },
      include: { currency: true },
      orderBy: [{ currency: { sortOrder: 'asc' } }, { sessionDate: 'desc' }],
    });
    const seen = new Set<string>();
    return all.filter((b) => {
      if (seen.has(b.currencyId)) return false;
      seen.add(b.currencyId);
      return true;
    });
  }

  async upsert(dto: SetOpeningBalanceDto, setById: string) {
    const balance = await this.prisma.openingBalance.upsert({
      where: {
        currencyId_sessionDate: {
          currencyId: dto.currencyId,
          sessionDate: new Date(dto.sessionDate),
        },
      },
      update: { amount: dto.amount, setById },
      create: {
        currencyId: dto.currencyId,
        amount: dto.amount,
        sessionDate: new Date(dto.sessionDate),
        setById,
      },
      include: { currency: true },
    });
    await this.audit.log({
      userId: setById,
      action: 'SET_OPENING_BALANCE',
      entity: 'OpeningBalance',
      entityId: balance.id,
      payload: { currencyId: dto.currencyId, amount: dto.amount, sessionDate: dto.sessionDate },
    });
    return balance;
  }

  async getHistory() {
    return this.audit.queryByEntity('OpeningBalance', 'SET_OPENING_BALANCE', 30);
  }
}
