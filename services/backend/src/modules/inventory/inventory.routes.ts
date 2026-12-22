import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { AppError, ok } from '../../shared/http.js';
import { erpStore, recordAudit } from '../../shared/store.js';
import { authenticate, requireModule } from '../auth/rbac.js';

const router = Router();
router.use(authenticate, requireModule('inventory'));

router.get('/items', (req, res) => {
  return ok(res, erpStore.items.filter((i) => i.orgId === req.user!.orgId));
});

const itemSchema = z.object({
  sku: z.string().min(2).max(64),
  name: z.string().min(2).max(255),
  unitOfMeasure: z.string().default('EA'),
  standardCost: z.number().nonnegative(),
  unitPrice: z.number().nonnegative(),
});

router.post('/items', (req, res, next) => {
  try {
    const body = itemSchema.parse(req.body);
    const user = req.user!;
    if (erpStore.items.some((i) => i.orgId === user.orgId && i.sku === body.sku)) {
      throw new AppError(409, 'SKU_EXISTS', `Item SKU ${body.sku} already exists`);
    }
    const item = { id: uuidv4(), orgId: user.orgId, ...body };
    erpStore.items.push(item);
    return ok(res, item, 201);
  } catch (err) {
    return next(err);
  }
});

router.get('/ledger', (req, res) => {
  const page = Math.max(1, Number(req.query.page ?? 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
  const all = erpStore.stockLedger.filter((s) => s.orgId === req.user!.orgId);
  return ok(res, all.slice((page - 1) * limit, page * limit), 200, { page, limit, total: all.length });
});

router.get('/valuation', (req, res) => {
  const bySku = new Map<string, { sku: string; onHand: number; totalValue: number }>();
  for (const s of erpStore.stockLedger.filter((x) => x.orgId === req.user!.orgId)) {
    const curr = bySku.get(s.sku) ?? { sku: s.sku, onHand: 0, totalValue: 0 };
    curr.onHand += s.quantityDelta;
    curr.totalValue = Number((curr.totalValue + s.quantityDelta * s.unitCost).toFixed(2));
    bySku.set(s.sku, curr);
  }
  return ok(res, Array.from(bySku.values()));
});

const adjustSchema = z.object({
  warehouseId: z.string().min(1),
  itemId: z.string().min(1),
  sku: z.string().min(1),
  quantityDelta: z.number().refine((v) => v !== 0, 'quantityDelta cannot be zero'),
  unitCost: z.number().nonnegative(),
  reason: z.string().min(3),
});

router.post('/adjustments', (req, res, next) => {
  try {
    const body = adjustSchema.parse(req.body);
    const user = req.user!;
    if (user.warehouseId && user.warehouseId !== body.warehouseId && user.role !== 'erp_admin') {
      throw new AppError(403, 'FORBIDDEN_WAREHOUSE', 'Cannot adjust stock for an unassigned warehouse');
    }
    const entry = {
      id: uuidv4(),
      orgId: user.orgId,
      warehouseId: body.warehouseId,
      itemId: body.itemId,
      sku: body.sku,
      movementType: 'ADJUSTMENT' as const,
      quantityDelta: body.quantityDelta,
      unitCost: body.unitCost,
      referenceType: 'MANUAL_ADJUSTMENT',
      referenceId: body.reason,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.stockLedger.push(entry);
    recordAudit(user.orgId, user.id, user.role, 'STOCK_ADJUSTED', 'stock_ledger', entry.id, body, res.locals.correlationId);
    return ok(res, entry, 201);
  } catch (err) {
    return next(err);
  }
});

export default router;
