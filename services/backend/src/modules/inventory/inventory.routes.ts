import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { AppError, ok } from '../../shared/http.js';
import { erpStore, recordAudit } from '../../shared/store.js';
import { authenticate, requireModule } from '../auth/rbac.js';

const router = Router();
router.use(authenticate, requireModule('inventory'));

router.get('/ledger', (req, res) => {
  const entries = erpStore.stockLedger.filter((s) => s.orgId === req.user!.orgId);
  return ok(res, entries);
});

router.get('/valuation', (req, res) => {
  const bySku = new Map<string, { sku: string; onHand: number; totalValue: number }>();
  for (const s of erpStore.stockLedger.filter((x) => x.orgId === req.user!.orgId)) {
    const curr = bySku.get(s.sku) ?? { sku: s.sku, onHand: 0, totalValue: 0 };
    curr.onHand += s.quantityDelta;
    curr.totalValue += s.quantityDelta * s.unitCost;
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
