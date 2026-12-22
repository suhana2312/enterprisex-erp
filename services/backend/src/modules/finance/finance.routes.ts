import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { AppError, ok } from '../../shared/http.js';
import { erpStore, recordAudit } from '../../shared/store.js';
import { authenticate, requireModule } from '../auth/rbac.js';
import { exportAccountingCsv } from '../integrations/integrations.service.js';

const router = Router();
router.use(authenticate, requireModule('finance'));

// --- Chart of Accounts ---
router.get('/accounts', (req, res) => {
  return ok(res, erpStore.accounts.filter((a) => a.orgId === req.user!.orgId));
});

const accountSchema = z.object({
  code: z.string().min(2).max(32),
  name: z.string().min(2).max(255),
  type: z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE']),
});

router.post('/accounts', (req, res, next) => {
  try {
    const body = accountSchema.parse(req.body);
    const user = req.user!;
    if (erpStore.accounts.some((a) => a.orgId === user.orgId && a.code === body.code)) {
      throw new AppError(409, 'ACCOUNT_CODE_EXISTS', `Account code ${body.code} already exists`);
    }
    const acc = { id: uuidv4(), orgId: user.orgId, ...body, isActive: true };
    erpStore.accounts.push(acc);
    recordAudit(user.orgId, user.id, user.role, 'ACCOUNT_CREATED', 'chart_of_accounts', acc.id, body, res.locals.correlationId);
    return ok(res, acc, 201);
  } catch (err) {
    return next(err);
  }
});

// --- Financial Periods ---
router.get('/periods', (req, res) => {
  return ok(res, erpStore.periods.filter((p) => p.orgId === req.user!.orgId));
});

const periodSchema = z.object({
  periodCode: z.string().min(4).max(16),
  startDate: z.string().min(8),
  endDate: z.string().min(8),
});

router.post('/periods', (req, res, next) => {
  try {
    const body = periodSchema.parse(req.body);
    const user = req.user!;
    if (erpStore.periods.some((p) => p.orgId === user.orgId && p.periodCode === body.periodCode)) {
      throw new AppError(409, 'PERIOD_EXISTS', `Period ${body.periodCode} already exists`);
    }
    const period = { id: uuidv4(), orgId: user.orgId, ...body, status: 'OPEN' as const };
    erpStore.periods.push(period);
    erpStore.openPeriods.add(period.periodCode);
    return ok(res, period, 201);
  } catch (err) {
    return next(err);
  }
});

router.patch('/periods/:code', (req, res, next) => {
  try {
    const { status } = z.object({ status: z.enum(['OPEN', 'CLOSED', 'LOCKED']) }).parse(req.body);
    const user = req.user!;
    const period = erpStore.periods.find((p) => p.orgId === user.orgId && p.periodCode === req.params.code);
    if (!period) throw new AppError(404, 'PERIOD_NOT_FOUND', 'Financial period not found');
    period.status = status;
    if (status === 'OPEN') erpStore.openPeriods.add(period.periodCode);
    else erpStore.openPeriods.delete(period.periodCode);
    return ok(res, period);
  } catch (err) {
    return next(err);
  }
});

// --- Journal Entries ---
router.get('/journals', (req, res) => {
  return ok(res, erpStore.journalEntries.filter((j) => j.orgId === req.user!.orgId));
});

const journalSchema = z.object({
  periodCode: z.string().min(4),
  description: z.string().min(3),
  lines: z.array(z.object({ accountCode: z.string().min(1), accountName: z.string().min(1), debit: z.number().nonnegative(), credit: z.number().nonnegative() })).min(2),
});

router.post('/journals', (req, res, next) => {
  try {
    const body = journalSchema.parse(req.body);
    const user = req.user!;
    if (!erpStore.openPeriods.has(body.periodCode)) {
      throw new AppError(409, 'PERIOD_CLOSED', `Financial period ${body.periodCode} is closed or invalid`);
    }
    const totalDebit = body.lines.reduce((s, l) => s + l.debit, 0);
    const totalCredit = body.lines.reduce((s, l) => s + l.credit, 0);
    if (Math.abs(totalDebit - totalCredit) > 0.001 || totalDebit <= 0) {
      throw new AppError(422, 'UNBALANCED_JOURNAL', `Journal debits (${totalDebit}) must equal credits (${totalCredit})`);
    }
    const je = {
      id: uuidv4(),
      orgId: user.orgId,
      periodCode: body.periodCode,
      entryNumber: `JE-${Date.now().toString().slice(-6)}`,
      referenceType: 'MANUAL',
      referenceId: uuidv4(),
      description: body.description,
      status: 'POSTED' as const,
      lines: body.lines,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.journalEntries.push(je);
    recordAudit(user.orgId, user.id, user.role, 'JOURNAL_POSTED', 'journal_entry', je.id, { totalDebit }, res.locals.correlationId);
    return ok(res, je, 201);
  } catch (err) {
    return next(err);
  }
});

// --- Invoices & Partial/Full Payments with Accounting Journal ---
router.get('/invoices', (req, res) => {
  return ok(res, erpStore.invoices.filter((i) => i.orgId === req.user!.orgId));
});

const paymentSchema = z.object({
  invoiceId: z.string().min(1),
  amount: z.number().positive(),
  method: z.enum(['ACH', 'WIRE', 'CHECK']),
  idempotencyKey: z.string().min(6),
  periodCode: z.string().optional(),
});

router.post('/payments', (req, res, next) => {
  try {
    const body = paymentSchema.parse(req.body);
    const user = req.user!;
    const dup = erpStore.payments.find((p) => p.orgId === user.orgId && p.idempotencyKey === body.idempotencyKey);
    if (dup) throw new AppError(409, 'DUPLICATE_PAYMENT', 'Payment with this idempotencyKey already recorded');

    const inv = erpStore.invoices.find((i) => i.id === body.invoiceId && i.orgId === user.orgId);
    if (!inv) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
    if (inv.paidAmount + body.amount > inv.totalAmount + 0.001) {
      throw new AppError(422, 'OVERPAYMENT_NOT_ALLOWED', 'Payment exceeds remaining invoice balance');
    }

    const activePeriod = body.periodCode ?? erpStore.periods.find((p) => p.orgId === user.orgId && p.status === 'OPEN')?.periodCode ?? '2026-12';
    inv.paidAmount = Number((inv.paidAmount + body.amount).toFixed(2));
    inv.status = inv.paidAmount >= inv.totalAmount - 0.001 ? 'PAID' : 'PARTIALLY_PAID';

    const payment = {
      id: uuidv4(),
      orgId: user.orgId,
      invoiceId: inv.id,
      paymentNumber: `PAY-${Date.now().toString().slice(-6)}`,
      amount: body.amount,
      method: body.method,
      idempotencyKey: body.idempotencyKey,
      createdBy: user.id,
      paidAt: new Date().toISOString(),
    };
    erpStore.payments.push(payment);

    // Post balanced settlement journal (AR: Dr Cash / Cr AR; AP: Dr AP / Cr Cash)
    const lines =
      inv.type === 'AR_CUSTOMER'
        ? [
            { accountCode: '1000', accountName: 'Cash and Bank', debit: body.amount, credit: 0 },
            { accountCode: '1200', accountName: 'Accounts Receivable', debit: 0, credit: body.amount },
          ]
        : [
            { accountCode: '2000', accountName: 'Accounts Payable', debit: body.amount, credit: 0 },
            { accountCode: '1000', accountName: 'Cash and Bank', debit: 0, credit: body.amount },
          ];
    erpStore.journalEntries.push({
      id: uuidv4(),
      orgId: user.orgId,
      periodCode: activePeriod,
      entryNumber: `JE-PAY-${Date.now().toString().slice(-6)}`,
      referenceType: 'PAYMENT',
      referenceId: payment.id,
      description: `Payment ${payment.paymentNumber} for ${inv.invoiceNumber}`,
      status: 'POSTED',
      lines,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    });

    recordAudit(user.orgId, user.id, user.role, 'PAYMENT_RECORDED', 'payment', payment.id, { amount: body.amount, invoiceStatus: inv.status }, res.locals.correlationId);
    return ok(res, { payment, invoice: inv }, 201);
  } catch (err) {
    return next(err);
  }
});

// --- Financial Reports: Trial Balance, Income Statement (P&L), Balance Sheet ---
function aggregateAccountBalances(orgId: string) {
  const totals = new Map<string, { accountCode: string; accountName: string; debit: number; credit: number }>();
  for (const je of erpStore.journalEntries.filter((j) => j.orgId === orgId && j.status === 'POSTED')) {
    for (const l of je.lines) {
      const cur = totals.get(l.accountCode) ?? { accountCode: l.accountCode, accountName: l.accountName, debit: 0, credit: 0 };
      cur.debit = Number((cur.debit + l.debit).toFixed(2));
      cur.credit = Number((cur.credit + l.credit).toFixed(2));
      totals.set(l.accountCode, cur);
    }
  }
  return Array.from(totals.values()).sort((a, b) => a.accountCode.localeCompare(b.accountCode));
}

router.get('/reports/trial-balance', (req, res) => {
  const rows = aggregateAccountBalances(req.user!.orgId);
  const totalDebit = Number(rows.reduce((s, r) => s + r.debit, 0).toFixed(2));
  const totalCredit = Number(rows.reduce((s, r) => s + r.credit, 0).toFixed(2));
  return ok(res, { rows, totalDebit, totalCredit, isBalanced: Math.abs(totalDebit - totalCredit) < 0.01 });
});

router.get('/reports/income-statement', (req, res) => {
  const orgId = req.user!.orgId;
  const rows = aggregateAccountBalances(orgId);
  const acctTypes = new Map(erpStore.accounts.filter((a) => a.orgId === orgId).map((a) => [a.code, a.type]));
  let revenue = 0;
  let expenses = 0;
  for (const r of rows) {
    const t = acctTypes.get(r.accountCode);
    if (t === 'REVENUE') revenue += r.credit - r.debit;
    if (t === 'EXPENSE') expenses += r.debit - r.credit;
  }
  return ok(res, { revenue: Number(revenue.toFixed(2)), expenses: Number(expenses.toFixed(2)), netIncome: Number((revenue - expenses).toFixed(2)) });
});

router.get('/reports/balance-sheet', (req, res) => {
  const orgId = req.user!.orgId;
  const rows = aggregateAccountBalances(orgId);
  const acctTypes = new Map(erpStore.accounts.filter((a) => a.orgId === orgId).map((a) => [a.code, a.type]));
  let assets = 0;
  let liabilities = 0;
  let equity = 0;
  for (const r of rows) {
    const t = acctTypes.get(r.accountCode);
    if (t === 'ASSET') assets += r.debit - r.credit;
    if (t === 'LIABILITY') liabilities += r.credit - r.debit;
    if (t === 'EQUITY') equity += r.credit - r.debit;
  }
  return ok(res, { assets: Number(assets.toFixed(2)), liabilities: Number(liabilities.toFixed(2)), equity: Number(equity.toFixed(2)) });
});

router.get('/export/csv', (req, res) => {
  const csv = exportAccountingCsv(req.user!.orgId);
  res.setHeader('Content-Type', 'text/csv');
  return res.status(200).send(csv);
});

router.get('/audit-trail', (req, res) => {
  return ok(res, erpStore.auditTrail.filter((a) => a.orgId === req.user!.orgId).slice(0, 100));
});

export default router;
