/**
 * Helpers for queue tests that run against a real database (testgemeente 9933_001).
 * Every row a test creates carries its own pass prefix, so cleanup touches nothing else.
 */

import assert from "node:assert/strict";
import { prisma } from "~/server/db";
import { passAccountIds, passTopAccountId } from "./account-service";
import { processQueuesForPassPrefix } from "./processor";

export const TEST_BIKEPARK_ID = "9933_001";
export const PROCESSED_OK = 1;

/** A whole second two hours back, so the queue processor takes the rows now. */
export function testMoment(): Date {
  return new Date(Math.floor((Date.now() - 2 * 60 * 60 * 1000) / 1000) * 1000);
}

export function minutesFrom(moment: Date, minutes: number, ms = 0): string {
  return new Date(moment.getTime() + minutes * 60 * 1000 + ms).toISOString();
}

export async function firstSectionID(bikeparkID = TEST_BIKEPARK_ID): Promise<string> {
  const stalling = await prisma.fietsenstallingen.findFirst({
    where: { StallingsID: bikeparkID },
    select: { ID: true },
  });
  assert.ok(stalling, `stalling ${bikeparkID} ontbreekt`);
  const section = await prisma.fietsenstalling_sectie.findFirst({
    where: { fietsenstallingsId: stalling.ID },
    orderBy: { sectieId: "asc" },
    select: { externalId: true },
  });
  assert.ok(section?.externalId, `sectie voor ${bikeparkID} ontbreekt`);
  return section.externalId;
}

export async function processPrefix(prefix: string): Promise<void> {
  await processQueuesForPassPrefix(prefix);
}

export async function saldoOf(passID: string): Promise<number | null> {
  const pasid = await prisma.accounts_pasids.findFirst({ where: { PasID: passID }, select: { AccountID: true } });
  const accountID = await passTopAccountId(prisma, pasid?.AccountID ?? null);
  if (!accountID) return null;
  const account = await prisma.accounts.findUnique({ where: { ID: accountID }, select: { saldo: true } });
  return account ? Number(account.saldo ?? 0) : null;
}

export async function ledgerForVisits(transactionIDs: number[]) {
  return prisma.financialtransactions.findMany({
    where: { transactionID: { in: transactionIDs } },
    select: { amount: true, code: true, transactionID: true },
  });
}

export function sumAmounts(rows: { amount: unknown }[]): number {
  return Math.round(rows.reduce((total, row) => total + Number(row.amount ?? 0), 0) * 100) / 100;
}

export function feeTotal(rows: { amount: unknown }[]): number {
  return sumAmounts(rows.filter((row) => Number(row.amount) < 0));
}

export function paidTotal(rows: { amount: unknown }[]): number {
  return sumAmounts(rows.filter((row) => Number(row.amount) > 0));
}

export async function managedQueueRows(externalIDs: string[]) {
  return prisma.new_wachtrij_managed_transacties.findMany({
    where: { externalTransactionID: { in: externalIDs } },
    select: { processed: true, error: true },
  });
}

export async function cleanupPrefix(prefix: string): Promise<void> {
  const pasids = await prisma.accounts_pasids.findMany({
    where: { PasID: { startsWith: prefix } },
    select: { ID: true, AccountID: true },
  });
  const { councilIDs, accountIDs } = await passAccountIds(pasids.map((p) => p.AccountID));
  if (accountIDs.length > 0) {
    await prisma.financialtransactions.deleteMany({ where: { accountID: { in: accountIDs } } });
    await prisma.abonnementen.deleteMany({ where: { AccountID: { in: accountIDs } } });
  }
  const txs = await prisma.transacties.findMany({ where: { PasID: { startsWith: prefix } }, select: { ID: true } });
  if (txs.length > 0) {
    await prisma.transacties_archief.deleteMany({ where: { ID: { in: txs.map((row) => row.ID) } } });
  }
  await prisma.transacties.deleteMany({ where: { PasID: { startsWith: prefix } } });
  await prisma.accounts_pasids.deleteMany({ where: { PasID: { startsWith: prefix } } });
  if (councilIDs.length > 0) {
    await prisma.gemeenteaccounts.deleteMany({ where: { ID: { in: councilIDs } } });
  }
  if (accountIDs.length > 0) {
    await prisma.accounts.deleteMany({ where: { ID: { in: accountIDs } } });
  }
  await prisma.new_wachtrij_pasids.deleteMany({ where: { passID: { startsWith: prefix } } });
  await prisma.new_wachtrij_betalingen.deleteMany({ where: { passID: { startsWith: prefix } } });
  await prisma.new_wachtrij_managed_transacties.deleteMany({
    where: { externalTransactionID: { startsWith: prefix } },
  });
  await prisma.barcoderegister.deleteMany({ where: { Barcode: { startsWith: prefix } } });
}
