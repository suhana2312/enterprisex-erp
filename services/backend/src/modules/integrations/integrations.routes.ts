import { Router } from 'express';
import { z } from 'zod';
import { ok } from '../../shared/http.js';
import { authenticate, requireModule } from '../auth/rbac.js';
import {
  exportAccountingCsv,
  getOutbox,
  queryVendorApiMock,
  sendSandboxEmail,
  storeDocumentMetadata,
} from './integrations.service.js';

const router = Router();
router.use(authenticate);

router.post('/email', requireModule('procurement'), async (req, res, next) => {
  try {
    const body = z.object({ to: z.string().email(), subject: z.string().min(2), body: z.string().min(2) }).parse(req.body);
    const result = await sendSandboxEmail(body);
    return ok(res, result, 201);
  } catch (err) {
    return next(err);
  }
});

router.get('/email/outbox', requireModule('procurement'), (_req, res) => {
  return ok(res, getOutbox());
});

router.post('/documents', requireModule('procurement'), (req, res, next) => {
  try {
    const body = z.object({ name: z.string().min(1), contentType: z.string().min(3), sizeBytes: z.number().int().positive() }).parse(req.body);
    return ok(res, storeDocumentMetadata(body.name, body.contentType, body.sizeBytes), 201);
  } catch (err) {
    return next(err);
  }
});

router.get('/vendor-check/:code', requireModule('procurement'), async (req, res, next) => {
  try {
    const result = await queryVendorApiMock(String(req.params.code), req.query.simulateTimeout === 'true');
    return ok(res, result);
  } catch (err) {
    return next(err);
  }
});

router.get('/export/accounting', requireModule('finance'), (req, res) => {
  const csv = exportAccountingCsv(req.user!.orgId);
  res.setHeader('Content-Type', 'text/csv');
  return res.status(200).send(csv);
});

export default router;
