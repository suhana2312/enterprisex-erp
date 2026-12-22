import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { AppError, ok } from '../../shared/http.js';
import { erpStore, PurchaseOrder, recordAudit } from '../../shared/store.js';
import { authenticate, checkApprovalLimit, requireModule } from '../auth/rbac.js';
import { executePurchaseToPayWorkflow, receivePurchaseOrderLines } from '../workflows/p2p-engine.js';

const router = Router();
router.use(authenticate, requireModule('procurement'));

router.get('/vendors', (req, res) => {
  const search = String(req.query.q ?? '').toLowerCase();
  const vendors = erpStore.vendors.filter(
    (v) => v.orgId === req.user!.orgId && (!search || v.name.toLowerCase().includes(search) || v.code.toLowerCase().includes(search))
  );
  return ok(res, vendors);
});

const createVendorSchema = z.object({
  code: z.string().min(2).max(32),
  name: z.string().min(2).max(255),
  email: z.string().email(),
  taxId: z.string().optional(),
  paymentTermsDays: z.number().int().min(0).max(365).default(30),
});

router.post('/vendors', (req, res, next) => {
  try {
    const body = createVendorSchema.parse(req.body);
    const user = req.user!;
    if (erpStore.vendors.some((v) => v.orgId === user.orgId && v.code === body.code)) {
      throw new AppError(409, 'VENDOR_CODE_EXISTS', `Vendor code ${body.code} already exists`);
    }
    const vendor = { id: uuidv4(), orgId: user.orgId, ...body };
    erpStore.vendors.push(vendor);
    recordAudit(user.orgId, user.id, user.role, 'VENDOR_CREATED', 'vendor', vendor.id, body, res.locals.correlationId);
    return ok(res, vendor, 201);
  } catch (err) {
    return next(err);
  }
});

router.get('/purchase-orders', (req, res) => {
  const page = Math.max(1, Number(req.query.page ?? 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
  const status = req.query.status ? String(req.query.status) : null;
  const q = req.query.q ? String(req.query.q).toLowerCase() : null;
  const all = erpStore.purchaseOrders.filter(
    (p) =>
      p.orgId === req.user!.orgId &&
      (!status || p.status === status) &&
      (!q || p.poNumber.toLowerCase().includes(q))
  );
  return ok(res, all.slice((page - 1) * limit, page * limit), 200, { page, limit, total: all.length });
});

const createPoSchema = z.object({
  vendorId: z.string().min(1),
  lines: z.array(z.object({ itemId: z.string().min(1), sku: z.string().min(1), quantity: z.number().positive(), unitCost: z.number().nonnegative() })).min(1),
});

router.post('/purchase-orders', (req, res, next) => {
  try {
    const body = createPoSchema.parse(req.body);
    const user = req.user!;
    const vendor = erpStore.vendors.find((v) => v.id === body.vendorId && v.orgId === user.orgId);
    if (!vendor) throw new AppError(404, 'VENDOR_NOT_FOUND', 'Vendor does not exist in this organization');
    const lines = body.lines.map((l) => ({ id: uuidv4(), itemId: l.itemId, sku: l.sku, quantity: l.quantity, receivedQuantity: 0, unitCost: l.unitCost }));
    const totalAmount = Number(lines.reduce((sum, l) => sum + l.quantity * l.unitCost, 0).toFixed(2));
    const po: PurchaseOrder = {
      id: uuidv4(),
      orgId: user.orgId,
      branchId: user.branchId,
      departmentId: user.departmentId ?? '33333333-3333-3333-3333-333333333333',
      vendorId: vendor.id,
      poNumber: `PO-${Date.now().toString().slice(-6)}`,
      status: 'PENDING_APPROVAL',
      totalAmount,
      lines,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.purchaseOrders.unshift(po);
    recordAudit(user.orgId, user.id, user.role, 'PO_CREATED', 'purchase_order', po.id, { totalAmount, lineCount: lines.length }, res.locals.correlationId);
    return ok(res, po, 201);
  } catch (err) {
    return next(err);
  }
});

router.post('/purchase-orders/:id/approve', (req, res, next) => {
  try {
    const user = req.user!;
    const po = erpStore.purchaseOrders.find((p) => p.id === req.params.id && p.orgId === user.orgId);
    if (!po) throw new AppError(404, 'PO_NOT_FOUND', 'Purchase order not found');
    if (po.status !== 'PENDING_APPROVAL') throw new AppError(409, 'INVALID_PO_STATE', `Cannot approve PO in status ${po.status}`);
    if (!checkApprovalLimit(user, po.totalAmount)) throw new AppError(403, 'APPROVAL_LIMIT_EXCEEDED', `PO total ${po.totalAmount} exceeds user approval limit ${user.approvalLimit}`);
    po.status = 'APPROVED';
    po.approvedBy = user.id;
    recordAudit(user.orgId, user.id, user.role, 'PO_APPROVED', 'purchase_order', po.id, { totalAmount: po.totalAmount }, res.locals.correlationId);
    return ok(res, po);
  } catch (err) {
    return next(err);
  }
});

const receiveSchema = z.object({
  warehouseId: z.string().min(1),
  lines: z.array(z.object({ lineId: z.string().min(1), quantity: z.number().positive() })).min(1),
});

router.post('/purchase-orders/:id/receive', (req, res, next) => {
  try {
    const body = receiveSchema.parse(req.body);
    const result = receivePurchaseOrderLines(req.user!, req.params.id, body.warehouseId, body.lines, res.locals.correlationId);
    return ok(res, result, 201);
  } catch (err) {
    return next(err);
  }
});

const p2pSchema = z.object({
  warehouseId: z.string().min(1),
  invoiceNumber: z.string().min(3),
  idempotencyKey: z.string().min(6),
  periodCode: z.string().optional(),
  taxRate: z.number().min(0).max(1).optional(),
  simulateFailureAt: z.enum(['STOCK_POST', 'INVOICE_MATCH', 'JOURNAL_POST']).optional(),
});

router.post('/purchase-orders/:id/execute-p2p', (req, res, next) => {
  try {
    const body = p2pSchema.parse(req.body);
    const result = executePurchaseToPayWorkflow(req.user!, { ...body, poId: req.params.id }, res.locals.correlationId);
    return ok(res, result, 201);
  } catch (err) {
    return next(err);
  }
});

export default router;
