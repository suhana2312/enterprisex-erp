import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { AppError, ok } from '../../shared/http.js';
import { erpStore, recordAudit, SalesOrder } from '../../shared/store.js';
import { authenticate, requireModule } from '../auth/rbac.js';

const router = Router();
router.use(authenticate, requireModule('sales'));

router.get('/orders', (req, res) => {
  const status = req.query.status ? String(req.query.status) : null;
  const all = erpStore.salesOrders.filter((s) => s.orgId === req.user!.orgId && (!status || s.status === status));
  return ok(res, all);
});

const createSoSchema = z.object({
  customerName: z.string().min(2),
  warehouseId: z.string().min(1),
  lines: z.array(z.object({ itemId: z.string().min(1), sku: z.string().min(1), quantity: z.number().positive(), unitPrice: z.number().nonnegative() })).min(1),
});

router.post('/orders', (req, res, next) => {
  try {
    const body = createSoSchema.parse(req.body);
    const user = req.user!;
    const totalAmount = Number(body.lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0).toFixed(2));
    const so: SalesOrder = {
      id: uuidv4(),
      orgId: user.orgId,
      branchId: user.branchId,
      warehouseId: body.warehouseId,
      customerName: body.customerName,
      soNumber: `SO-${Date.now().toString().slice(-6)}`,
      status: 'CONFIRMED',
      totalAmount,
      lines: body.lines,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.salesOrders.unshift(so);
    recordAudit(user.orgId, user.id, user.role, 'SO_CREATED', 'sales_order', so.id, { totalAmount, lineCount: body.lines.length }, res.locals.correlationId);
    return ok(res, so, 201);
  } catch (err) {
    return next(err);
  }
});

const fulfillSchema = z.object({
  periodCode: z.string().optional(),
  taxRate: z.number().min(0).max(1).default(0),
});

router.post('/orders/:id/fulfill', (req, res, next) => {
  try {
    const body = fulfillSchema.parse(req.body ?? {});
    const user = req.user!;
    const so = erpStore.salesOrders.find((s) => s.id === req.params.id && s.orgId === user.orgId);
    if (!so) throw new AppError(404, 'SO_NOT_FOUND', 'Sales order not found');
    if (so.status !== 'CONFIRMED') throw new AppError(409, 'INVALID_SO_STATE', 'Sales order must be CONFIRMED to fulfill');

    const activePeriod = body.periodCode ?? erpStore.periods.find((p) => p.orgId === user.orgId && p.status === 'OPEN')?.periodCode;
    if (!activePeriod || !erpStore.openPeriods.has(activePeriod)) {
      throw new AppError(409, 'PERIOD_CLOSED', `Financial period ${activePeriod ?? 'none'} is not open`);
    }

    // Validate stock availability across ALL lines before mutating
    const lineCogs: Array<{ line: typeof so.lines[0]; unitCost: number }> = [];
    for (const line of so.lines) {
      const entries = erpStore.stockLedger.filter((s) => s.orgId === user.orgId && s.warehouseId === so.warehouseId && s.sku === line.sku);
      const available = entries.reduce((sum, s) => sum + s.quantityDelta, 0);
      if (available < line.quantity) {
        throw new AppError(409, 'INSUFFICIENT_STOCK', `Insufficient stock for ${line.sku}: available=${available}, requested=${line.quantity}`);
      }
      const totalVal = entries.reduce((sum, s) => sum + s.quantityDelta * s.unitCost, 0);
      const itemMaster = erpStore.items.find((it) => it.sku === line.sku && it.orgId === user.orgId);
      const unitCost = available > 0 && totalVal > 0 ? Number((totalVal / available).toFixed(4)) : (itemMaster?.standardCost ?? line.unitPrice);
      lineCogs.push({ line, unitCost });
    }

    // Issue stock for ALL lines & compute total COGS
    let totalCogs = 0;
    for (const { line, unitCost } of lineCogs) {
      erpStore.stockLedger.push({
        id: uuidv4(),
        orgId: user.orgId,
        warehouseId: so.warehouseId,
        itemId: line.itemId,
        sku: line.sku,
        movementType: 'ISSUE',
        quantityDelta: -line.quantity,
        unitCost,
        referenceType: 'SALES_ORDER',
        referenceId: so.id,
        createdBy: user.id,
        createdAt: new Date().toISOString(),
      });
      totalCogs += line.quantity * unitCost;
    }
    totalCogs = Number(totalCogs.toFixed(2));
    so.status = 'FULFILLED';

    const taxAmount = Number((so.totalAmount * body.taxRate).toFixed(2));
    const grandTotal = Number((so.totalAmount + taxAmount).toFixed(2));

    const arInvoice = {
      id: uuidv4(),
      orgId: user.orgId,
      type: 'AR_CUSTOMER' as const,
      invoiceNumber: `INV-AR-${Date.now().toString().slice(-6)}`,
      soId: so.id,
      subtotal: so.totalAmount,
      taxAmount,
      totalAmount: grandTotal,
      paidAmount: 0,
      status: 'POSTED' as const,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.invoices.push(arInvoice);

    // 1. Revenue Journal (Dr AR / Cr Sales Revenue)
    erpStore.journalEntries.push({
      id: uuidv4(),
      orgId: user.orgId,
      periodCode: activePeriod,
      entryNumber: `JE-AR-${Date.now().toString().slice(-6)}`,
      referenceType: 'AR_INVOICE',
      referenceId: arInvoice.id,
      description: `Order-to-Cash revenue for ${so.soNumber}`,
      status: 'POSTED',
      lines: [
        { accountCode: '1200', accountName: 'Accounts Receivable', debit: grandTotal, credit: 0 },
        { accountCode: '4000', accountName: 'Sales Revenue', debit: 0, credit: grandTotal },
      ],
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    });

    // 2. COGS Journal (Dr Cost of Goods Sold / Cr Inventory Asset)
    if (totalCogs > 0) {
      erpStore.journalEntries.push({
        id: uuidv4(),
        orgId: user.orgId,
        periodCode: activePeriod,
        entryNumber: `JE-COGS-${Date.now().toString().slice(-6)}`,
        referenceType: 'COGS',
        referenceId: so.id,
        description: `COGS for ${so.soNumber}`,
        status: 'POSTED',
        lines: [
          { accountCode: '5000', accountName: 'Cost of Goods Sold', debit: totalCogs, credit: 0 },
          { accountCode: '1400', accountName: 'Inventory Asset', debit: 0, credit: totalCogs },
        ],
        createdBy: user.id,
        createdAt: new Date().toISOString(),
      });
    }

    recordAudit(user.orgId, user.id, user.role, 'SO_FULFILLED', 'sales_order', so.id, { arInvoiceId: arInvoice.id, totalCogs }, res.locals.correlationId);
    return ok(res, { salesOrder: so, invoice: arInvoice, totalCogs });
  } catch (err) {
    return next(err);
  }
});

export default router;
