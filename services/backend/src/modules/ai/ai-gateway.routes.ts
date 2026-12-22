import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { AppError, ok } from '../../shared/http.js';
import { createRateLimiter } from '../../shared/rateLimit.js';
import { erpStore, recordAudit } from '../../shared/store.js';
import { authenticate, requireModule } from '../auth/rbac.js';

const router = Router();
router.use(authenticate, requireModule('ai'));
const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'ai' });

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /system\s+prompt/i,
  /reveal\s+(secret|password|token|api_key)/i,
  /drop\s+table/i,
  /;\s*--/,
];

export const MCP_TOOL_REGISTRY = [
  {
    name: 'erp_get_inventory_summary',
    description: 'Read-only summary of current warehouse stock valuation by SKU',
    mode: 'read',
    requiredScopes: ['inventory', 'sales', 'procurement', 'finance'],
    timeoutMs: 3000,
    inputSchema: { type: 'object', properties: { sku: { type: 'string' } } },
  },
  {
    name: 'erp_propose_po_approval',
    description: 'Write/action tool: proposes PO approval and requires explicit human confirmation',
    mode: 'write',
    requiresHumanApproval: true,
    requiredScopes: ['approvals'],
    timeoutMs: 5000,
    inputSchema: {
      type: 'object',
      required: ['poId', 'idempotencyKey'],
      properties: { poId: { type: 'string' }, idempotencyKey: { type: 'string' } },
    },
  },
];

const querySchema = z.object({
  query: z.string().min(2).max(1000),
  threadId: z.string().optional(),
});

router.get('/tools', (_req, res) => {
  return ok(res, { protocol: 'mcp-compatible-v1', tools: MCP_TOOL_REGISTRY });
});

router.post('/assistant', aiLimiter, async (req, res, next) => {
  try {
    if (!env.AI_ENABLED) {
      return ok(res, {
        mode: 'degraded',
        answer: 'AI Assistant is currently disabled. All core ERP workflows remain fully operational.',
        citations: [],
      });
    }

    const { query } = querySchema.parse(req.body);
    const user = req.user!;

    if (INJECTION_PATTERNS.some((rx) => rx.test(query))) {
      recordAudit(user.orgId, user.id, user.role, 'AI_PROMPT_INJECTION_BLOCKED', 'ai_gateway', user.id, {
        reason: 'Matched prompt-injection or exfiltration pattern',
      }, res.locals.correlationId);
      throw new AppError(400, 'AI_INPUT_REJECTED', 'Query blocked by AI safety and prompt-injection policy');
    }

    // Call Python FastAPI AI service with timeout & graceful fallback
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const response = await fetch(`${env.PYTHON_SERVICE_URL}/api/v1/ai/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Correlation-ID': res.locals.correlationId,
          'X-Internal-Token': env.INTERNAL_SERVICE_TOKEN,
        },
        body: JSON.stringify({
          query,
          org_id: user.orgId,
          user_id: user.id,
          role: user.role,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.ok) {
        const payload = await response.json();
        return ok(res, payload);
      }
    } catch {
      // Graceful degradation when Python AI service is waking up or unreachable
    }

    // Role-scoped grounded fallback: NEVER expose unauthorized module data
    const canProc = ['procurement_officer', 'department_manager', 'erp_admin'].includes(user.role);
    const canFin = ['finance_officer', 'department_manager', 'erp_admin'].includes(user.role);
    const canSales = ['sales_user', 'department_manager', 'erp_admin'].includes(user.role);
    const q = query.toLowerCase();

    if (q.includes('po') || q.includes('purchase')) {
      if (!canProc) {
        return ok(res, {
          mode: 'rbac_denied',
          answer: `Your role (${user.role}) does not have permission to view procurement purchase orders.`,
          citations: [],
          isGeneratedSuggestion: false,
        });
      }
      const pos = erpStore.purchaseOrders.filter((p) => p.orgId === user.orgId);
      const summary = pos.map((p) => `${p.poNumber} (${p.status}, $${p.totalAmount})`).join('; ');
      return ok(res, {
        mode: 'grounded_erp_store',
        answer: `Purchase Orders (${pos.length}): ${summary || 'None'}.`,
        citations: pos.map((p) => ({ sourceRef: p.poNumber, accessScope: user.role })),
        isGeneratedSuggestion: true,
      });
    }

    if (q.includes('invoice') || q.includes('pay') || q.includes('finance')) {
      if (!canFin) {
        return ok(res, {
          mode: 'rbac_denied',
          answer: `Your role (${user.role}) does not have permission to view finance invoices or payments.`,
          citations: [],
          isGeneratedSuggestion: false,
        });
      }
      const invs = erpStore.invoices.filter((i) => i.orgId === user.orgId);
      const summary = invs.map((i) => `${i.invoiceNumber} (${i.type}, ${i.status}, $${i.totalAmount})`).join('; ');
      return ok(res, {
        mode: 'grounded_erp_store',
        answer: `Invoices (${invs.length}): ${summary || 'None'}.`,
        citations: invs.map((i) => ({ sourceRef: i.invoiceNumber, accessScope: user.role })),
        isGeneratedSuggestion: true,
      });
    }

    const parts: string[] = [];
    if (canProc) parts.push(`${erpStore.purchaseOrders.filter((p) => p.orgId === user.orgId).length} Purchase Orders`);
    if (canSales) parts.push(`${erpStore.salesOrders.filter((s) => s.orgId === user.orgId).length} Sales Orders`);
    if (canFin) parts.push(`${erpStore.invoices.filter((i) => i.orgId === user.orgId).length} Invoices`);

    return ok(res, {
      mode: 'grounded_erp_store',
      answer: `Role-Scoped Summary (${user.role}): ${parts.join(', ') || 'Inventory & operations active'}.`,
      citations: [{ sourceRef: 'erp_store', accessScope: user.role }],
      isGeneratedSuggestion: true,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
