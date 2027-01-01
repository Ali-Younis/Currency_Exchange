import { Injectable, NotFoundException, ForbiddenException, BadRequestException, ConflictException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';
import { CustomersService } from '../customers/customers.service';
import { AppSettingsService } from '../app-settings/app-settings.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { VoidTransactionDto } from './dto/void-transaction.dto';
import { Prisma } from '@prisma/client';
import { applySafeMovements, transactionMovements, checkSafeCoversOut } from '../balances/safe-ledger';

async function generateReceiptNumber(
  tx: { transaction: { count: (args: { where: object }) => Promise<number> } },
  type: string,
  sessionDate: string,
): Promise<string> {
  const typeCode = type === 'BUY' ? 'B' : type === 'SELL' ? 'S' : 'C';
  const date = new Date(sessionDate);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const count = await tx.transaction.count({ where: { sessionDate: date } });
  return `TXN-${typeCode}-${yyyy}-${mm}-${dd}-${count + 1}`;
}

@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly customers: CustomersService,
    private readonly settings: AppSettingsService,
  ) {}

  async create(dto: CreateTransactionDto, tellerId: string, role: string = 'ADMIN') {
    // Block same-currency cross transactions
    if (dto.currencyInId === dto.currencyOutId) {
      throw new BadRequestException('Currency In and Currency Out cannot be the same');
    }

    // Check section permission for non-admin users
    if (role !== 'ADMIN') {
      const permissionKey = dto.type === 'BUY' ? 'buy' : dto.type === 'SELL' ? 'sell' : 'cross';
      const dbUser = await this.prisma.user.findUnique({ where: { id: tellerId }, select: { permissions: true } });
      const userPerms = Array.isArray(dbUser?.permissions) ? (dbUser.permissions as string[]) : [];
      if (!userPerms.includes(permissionKey)) {
        throw new ForbiddenException(`You do not have permission to perform ${dto.type} transactions`);
      }
    }

    const sessionDateObj = new Date(dto.sessionDate);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let createdTx: any = null;
    let valueInGbpForAudit = new Prisma.Decimal(0);

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      createdTx = await this.prisma.$transaction(
        async (tx) => {
          const gbpCurrency = await tx.currency.findFirst({ where: { code: 'GBP' } });

          const isCross =
            gbpCurrency !== null &&
            dto.currencyInId !== gbpCurrency.id &&
            dto.currencyOutId !== gbpCurrency.id;

          let valueInGbp: Prisma.Decimal;
          let buyRateSnapshot: Prisma.Decimal | null = null;
          let sellRateSnapshot: Prisma.Decimal | null = null;
          let spreadProfitGbp: Prisma.Decimal | null = null;

          if (isCross) {
            // ── Cross-currency: SAR → EUR via GBP bridge ─────────────────────────
            const [inRate, outRate] = await Promise.all([
              tx.exchangeRate.findFirst({
                where: { currencyId: dto.currencyInId },
                orderBy: { effectiveDate: 'desc' },
              }),
              tx.exchangeRate.findFirst({
                where: { currencyId: dto.currencyOutId },
                orderBy: { effectiveDate: 'desc' },
              }),
            ]);

            if (inRate) {
              valueInGbp = new Prisma.Decimal(dto.amountIn).div(new Prisma.Decimal(inRate.buyRate));
              buyRateSnapshot = new Prisma.Decimal(inRate.buyRate);
              sellRateSnapshot = outRate ? new Prisma.Decimal(outRate.sellRate) : null;
              const spreadIn = new Prisma.Decimal(inRate.buyRate)
                .minus(new Prisma.Decimal(inRate.sellRate))
                .div(new Prisma.Decimal(inRate.buyRate));
              let totalSpread = spreadIn;
              if (outRate) {
                const spreadOut = new Prisma.Decimal(outRate.buyRate)
                  .minus(new Prisma.Decimal(outRate.sellRate))
                  .div(new Prisma.Decimal(outRate.buyRate));
                totalSpread = totalSpread.plus(spreadOut);
              }
              spreadProfitGbp = valueInGbp.mul(totalSpread);
              if (spreadProfitGbp.lt(0)) spreadProfitGbp = new Prisma.Decimal(0);
            } else {
              valueInGbp = new Prisma.Decimal(dto.amountIn).div(new Prisma.Decimal(dto.rateApplied));
            }
          } else {
            // ── Standard GBP-involved trade ──────────────────────────────────────
            if (gbpCurrency && dto.currencyInId === gbpCurrency.id) {
              valueInGbp = new Prisma.Decimal(dto.amountIn);
            } else if (gbpCurrency && dto.currencyOutId === gbpCurrency.id) {
              valueInGbp = new Prisma.Decimal(dto.amountOut);
            } else {
              valueInGbp = new Prisma.Decimal(0);
            }

            const foreignCurrencyId =
              gbpCurrency && dto.currencyInId === gbpCurrency.id ? dto.currencyOutId : dto.currencyInId;

            const latestRate = await tx.exchangeRate.findFirst({
              where: { currencyId: foreignCurrencyId },
              orderBy: { effectiveDate: 'desc' },
            });

            if (latestRate) {
              buyRateSnapshot = new Prisma.Decimal(latestRate.buyRate);
              sellRateSnapshot = new Prisma.Decimal(latestRate.sellRate);
              if (buyRateSnapshot.gt(0)) {
                const spread = buyRateSnapshot.minus(sellRateSnapshot);
                spreadProfitGbp = valueInGbp.mul(spread).div(buyRateSnapshot);
                if (spreadProfitGbp.lt(0)) spreadProfitGbp = new Prisma.Decimal(0);
              }
            }
          }

          valueInGbpForAudit = valueInGbp;

          // ── The Safe must cover the outgoing leg (no negative safe) ──
          const shortfall = await checkSafeCoversOut(tx, dto);
          if (shortfall) {
            const outCurrency = await tx.currency.findUnique({ where: { id: dto.currencyOutId } });
            const code = outCurrency?.code ?? '';
            throw new BadRequestException({
              code: 'INSUFFICIENT_SAFE_BALANCE',
              currencyCode: code,
              available: shortfall.available.toFixed(2),
              requested: shortfall.requested.toFixed(2),
              shortfall: shortfall.shortfall.toFixed(2),
              message: `Insufficient ${code} in The Safe: available ${shortfall.available.toFixed(2)} ${code}, this transaction needs ${shortfall.requested.toFixed(2)} ${code} (short by ${shortfall.shortfall.toFixed(2)} ${code}). Reduce the amount or top up The Safe.`,
            });
          }

          // ── Create transaction ────────────────────────────────────────────────
          const created = await tx.transaction.create({
            data: {
              receiptNumber: await generateReceiptNumber(tx, dto.type, dto.sessionDate),
              type: dto.type,
              customerName: dto.customerName,
              customerEmail: dto.customerEmail,
              customerPhone: dto.customerPhone,
              currencyInId: dto.currencyInId,
              amountIn: dto.amountIn,
              currencyOutId: dto.currencyOutId,
              amountOut: dto.amountOut,
              rateApplied: dto.rateApplied,
              valueInGbp,
              buyRateSnapshot,
              sellRateSnapshot,
              spreadProfitGbp,
              commission1: dto.commission1 ?? null,
              commission2: dto.commission2 ?? null,
              notes: dto.notes,
              tellerId,
              sessionDate: sessionDateObj,
            },
            include: {
              currencyIn: true,
              currencyOut: true,
              teller: { select: { id: true, fullName: true, receiptAlias: true, username: true } },
            },
          });

          // ── The Safe: one ledger entry per currency movement ───────────────
          // Commission is already deducted inside amountIn/amountOut.
          await applySafeMovements(tx, transactionMovements(dto), {
            type: dto.type,
            userId: tellerId,
            receiptNumber: created.receiptNumber,
            transactionId: created.id,
            sessionDate: sessionDateObj,
          });

          return created;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (e) {
      // P2034: serialization failure from concurrent transactions — ask teller to retry
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034') {
        throw new ConflictException('Transaction conflict due to concurrent request, please try again.');
      }
      throw e;
    }

    const result = createdTx!;

    // Find-or-create customer and link to this transaction (fire-and-forget — non-blocking)
    void this.customers
      .findOrCreate(dto.customerPhone, dto.customerName, dto.customerEmail)
      .then((customer) =>
        this.prisma.transaction.update({
          where: { id: result.id },
          data: { customerId: customer.id },
        }),
      )
      .catch(() => { /* non-critical — transaction is already saved */ });

    await this.audit.log({
      userId: tellerId,
      action: 'CREATE_TRANSACTION',
      entity: 'Transaction',
      entityId: result.id,
      payload: { receiptNumber: result.receiptNumber, type: result.type, valueInGbp: valueInGbpForAudit.toString() },
    });

    // Fire-and-forget email receipt
    if (dto.customerEmail) {
      void this.email.sendReceiptEmail({
        to: dto.customerEmail,
        receiptNumber: result.receiptNumber,
        customerName: dto.customerName,
        type: dto.type,
        amountIn: result.amountIn.toString(),
        currencyIn: result.currencyIn.code,
        amountOut: result.amountOut.toString(),
        currencyOut: result.currencyOut.code,
        rate: result.rateApplied.toString(),
        date: dto.sessionDate,
        time: result.createdAt.toISOString(),
        commission1: result.commission1?.toString() ?? undefined,
        commission2: result.commission2?.toString() ?? undefined,
        inRate: result.buyRateSnapshot?.toString() ?? undefined,
        outRate: result.sellRateSnapshot?.toString() ?? undefined,
        cashierName: result.teller ? (result.teller.receiptAlias || result.teller.fullName) : undefined,
      });
    }

    return result;
  }

  async findAll(params: {
    sessionDate?: string;
    type?: string;
    tellerId?: string;
    page?: number;
    pageSize?: number;
  }) {
    const { sessionDate, type, tellerId, page = 1, pageSize = 50 } = params;
    const where: Prisma.TransactionWhereInput = {};
    if (sessionDate) where.sessionDate = new Date(sessionDate);
    if (type) where.type = type as 'BUY' | 'SELL';
    if (tellerId) where.tellerId = tellerId;

    const [data, total] = await this.prisma.$transaction([
      this.prisma.transaction.findMany({
        where,
        include: {
          currencyIn: true,
          currencyOut: true,
          teller: { select: { id: true, fullName: true, receiptAlias: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.transaction.count({ where }),
    ]);

    return {
      data: data.map((tx) => ({
        ...tx,
        currencyInCode: tx.currencyIn?.code ?? '',
        currencyOutCode: tx.currencyOut?.code ?? '',
        tellerName: tx.teller?.fullName ?? '',
      })),
      total,
      page,
      pageSize,
    };
  }

  async findOne(id: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id },
      include: {
        currencyIn: true,
        currencyOut: true,
        teller: { select: { id: true, fullName: true } },
      },
    });
    if (!tx) throw new NotFoundException(`Transaction ${id} not found`);
    return tx;
  }

  async voidTransaction(id: string, dto: VoidTransactionDto, userId: string, userRole: string) {
    const tx = await this.findOne(id);
    if (tx.isVoided) throw new ForbiddenException('Transaction is already voided');
    if (userRole !== 'ADMIN') throw new ForbiddenException('Only admins can void transactions');

    const updated = await this.prisma.$transaction(
      async (tx) => {
        const voided = await tx.transaction.update({
          where: { id },
          data: { isVoided: true, voidedAt: new Date(), voidedReason: dto.reason },
        });
        // Reverse this transaction's safe movements (none for pre-Safe rows)
        const original = await tx.safeEntry.findMany({
          where: { transactionId: id, type: { in: ['BUY', 'SELL', 'CROSS'] } },
          orderBy: { createdAt: 'asc' },
        });
        await applySafeMovements(
          tx,
          original.map((e) => ({
            currencyId: e.currencyId,
            delta: new Prisma.Decimal(e.delta.toString()).negated(),
            commission: e.commission,
          })),
          {
            type: 'VOID',
            userId,
            note: dto.reason,
            receiptNumber: voided.receiptNumber,
            transactionId: id,
            sessionDate: voided.sessionDate,
          },
        );
        return voided;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    await this.audit.log({
      userId,
      action: 'VOID_TRANSACTION',
      entity: 'Transaction',
      entityId: id,
      payload: { reason: dto.reason },
    });

    // Delete the stored PDF receipt (best-effort — failure must not block the void)
    try {
      const dir = path.resolve((await this.settings.get('pdf_save_directory')) ?? '/app/pdf-receipts');
      const receiptFilename = `receipt-${tx.receiptNumber}.pdf`;
      const safeName = path.basename(receiptFilename).replace(/[^a-zA-Z0-9._-]/g, '_');
      const full = path.join(dir, safeName);
      // Guard against path traversal
      if (full.startsWith(dir + path.sep) || full === dir) {
        if (fs.existsSync(full)) fs.unlinkSync(full);
      }
    } catch { /* silently ignore — void is already committed */ }

    return updated;
  }
}
