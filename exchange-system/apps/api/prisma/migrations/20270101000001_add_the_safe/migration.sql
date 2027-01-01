-- The Safe: live cash position + ledger (additive only; rollback-safe)
CREATE TABLE "safe_balances" (
    "id" TEXT NOT NULL,
    "currencyId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "safe_balances_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "safe_balances_currencyId_key" ON "safe_balances"("currencyId");
ALTER TABLE "safe_balances" ADD CONSTRAINT "safe_balances_currencyId_fkey" FOREIGN KEY ("currencyId") REFERENCES "currencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "safe_entries" (
    "id" TEXT NOT NULL,
    "currencyId" TEXT NOT NULL,
    "type" VARCHAR(10) NOT NULL,
    "delta" DECIMAL(18,2) NOT NULL,
    "balanceAfter" DECIMAL(18,2) NOT NULL,
    "commission" DECIMAL(18,2),
    "note" TEXT,
    "receiptNumber" TEXT,
    "transactionId" TEXT,
    "userId" TEXT,
    "sessionDate" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "safe_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "safe_entries_currencyId_createdAt_idx" ON "safe_entries"("currencyId", "createdAt");
CREATE INDEX "safe_entries_transactionId_idx" ON "safe_entries"("transactionId");
CREATE INDEX "safe_entries_type_createdAt_idx" ON "safe_entries"("type", "createdAt");
ALTER TABLE "safe_entries" ADD CONSTRAINT "safe_entries_currencyId_fkey" FOREIGN KEY ("currencyId") REFERENCES "currencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "safe_entries" ADD CONSTRAINT "safe_entries_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "safe_entries" ADD CONSTRAINT "safe_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
