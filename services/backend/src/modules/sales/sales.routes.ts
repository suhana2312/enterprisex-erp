import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { AppError, ok } from '../../shared/http.js';
import { erpStore, recordAudit, SalesOrder } from '../../shared/store.js';
import { authenticate, requireModule } from '../auth/rbac.js';

const router = Router();
router.use(authenticate, requireModule('sales'));

router.get('/orders', (req, res) => {
  return ok(res, erpStore.salesOrders.filter((s) => s.orgId === req.user!.orgId));
});

const createSoSchema = z.object({
  customerName: z.string().min(2),
  warehouseId: z.string().min(1),
  lines: z
    .array(
      z.object({
        itemId: z.string().min(1),
        sku: z.string().min(1),
        quantity: z.number().positive(),
        unitPrice: z.number().nonnegative(),
      })
    )
    .min(1),
});

router.post('/orders', (req, res, next) => {
  try {
    const body = createSoSchema.parse(req.body);
    const user = req.user!;
    const totalAmount = body.lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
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
    recordAudit(user.orgId, user.id, user.role, 'SO_CREATED', 'sales_order', so.id, { totalAmount }, res.locals.correlationId);
    return ok(res, so, 201);
  } catch (err) {
    return next(err);
  }
});

router.post('/orders/:id/fulfill', (req, res, next) => {
  try {
    const user = req.user!;
    const so = erpStore.salesOrders.find((s) => s.id === req.params.id && s.orgId === user.orgId);
    if (!so) throw new AppError(404, 'SO_NOT_FOUND', 'Sales order not found');
    if (so.status !== 'CONFIRMED') {
      throw new AppError(409, 'INVALID_SO_STATE', `Sales order must be CONFIRMED to fulfill (current: ${so.status})`);
    }
    const line = so.lines[0];
    const available = erpStore.stockLedger
      .filter((s) => s.orgId === user.orgId && s.warehouseId === so.warehouseId && s.sku === line.sku)
      .reduce((sum, s) => sum + s.quantityDelta, 0);
    if (available < line.quantity) {
      throw new AppError(409, 'INSUFFICIENT_STOCK', `Insufficient stock for ${line.sku}: available=${available}, requested=${line.quantity}`);
    }

    // Issue stock + create AR invoice + post balanced journal
    erpStore.stockLedger.push({
      id: uuidv4(),
      orgId: user.orgId,
      warehouseId: so.warehouseId,
      itemId: line.itemId,
      sku: line.sku,
      movementType: 'ISSUE',
      quantityDelta: -line.quantity,
      unitCost: line.unitPrice,
      referenceType: 'SALES_ORDER',
      referenceId: so.id,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    });
    so.status = 'FULFILLED';

    const arInvoice = {
      id: uuidv4(),
      orgId: user.orgId,
      type: 'AR_CUSTOMER' as const,
      invoiceNumber: `INV-AR-${Date.now().toString().slice(-6)}`,
      soId: so.id,
      subtotal: so.totalAmount,
      taxAmount: 0,
      totalAmount: so.totalAmount,
      paidAmount: 0,
      status: 'POSTED' as const,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.invoices.push(arInvoice);

    erpStore.journalEntries.push({
      id: uuidv4(),
      orgId: user.orgId,
      periodCode: '2026-12',
      entryNumber: `JE-AR-${Date.now().toString().slice(-6)}`,
      referenceType: 'AR_INVOICE',
      referenceId: arInvoice.id,
      description: `Order-to-Cash fulfillment for ${so.soNumber}`,
      status: 'POSTED',
      lines: [
        { accountCode: '1200', accountName: 'Accounts Receivable', debit: so.totalAmount, credit: 0 },
        { accountCode: '4000', accountName: 'Sales Revenue', debit: 0, credit: so.totalAmount },
      ],
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    });

    recordAudit(user.orgId, user.id, user.role, 'SO_FULFILLED', 'sales_order', so.id, { arInvoiceId: arInvoice.id }, res.locals.correlationId);
    return ok(res, { salesOrder: so, invoice: arInvoice });
  } catch (err) {
    return next(err);
  }
});

export default router;
