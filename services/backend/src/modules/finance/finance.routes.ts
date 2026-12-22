import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { AppError, ok } from '../../shared/http.js';
import { erpStore, recordAudit } from '../../shared/store.js';
import { authenticate, requireModule } from '../auth/rbac.js';
import { exportAccountingCsv } from '../integrations/integrations.service.js';

const router = Router();
router.use(authenticate, requireModule('finance'));

router.get('/journals', (req, res) => {
  return ok(res, erpStore.journalEntries.filter((j) => j.orgId === req.user!.orgId));
});

const journalSchema = z.object({
  periodCode: z.string().min(4),
  description: z.string().min(3),
  lines: z
    .array(
      z.object({
        accountCode: z.string().min(1),
        accountName: z.string().min(1),
        debit: z.number().nonnegative(),
        credit: z.number().nonnegative(),
      })
    )
    .min(2),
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

router.get('/invoices', (req, res) => {
  return ok(res, erpStore.invoices.filter((i) => i.orgId === req.user!.orgId));
});

const paymentSchema = z.object({
  invoiceId: z.string().min(1),
  amount: z.number().positive(),
  method: z.enum(['ACH', 'WIRE', 'CHECK']),
  idempotencyKey: z.string().min(6),
});

router.post('/payments', (req, res, next) => {
  try {
    const body = paymentSchema.parse(req.body);
    const user = req.user!;
    const dup = erpStore.payments.find((p) => p.orgId === user.orgId && p.idempotencyKey === body.idempotencyKey);
    if (dup) {
      throw new AppError(409, 'DUPLICATE_PAYMENT', 'Payment with this idempotencyKey already recorded');
    }
    const inv = erpStore.invoices.find((i) => i.id === body.invoiceId && i.orgId === user.orgId);
    if (!inv) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
    if (inv.paidAmount + body.amount > inv.totalAmount + 0.001) {
      throw new AppError(422, 'OVERPAYMENT_NOT_ALLOWED', 'Payment exceeds remaining invoice balance');
    }
    inv.paidAmount += body.amount;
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
    recordAudit(user.orgId, user.id, user.role, 'PAYMENT_RECORDED', 'payment', payment.id, { amount: body.amount }, res.locals.correlationId);
    return ok(res, payment, 201);
  } catch (err) {
    return next(err);
  }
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
