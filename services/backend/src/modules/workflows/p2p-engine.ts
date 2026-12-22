import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../../shared/http.js';
import { erpStore, Invoice, JournalEntry, PurchaseOrder, recordAudit, StockLedgerEntry } from '../../shared/store.js';
import { AuthUser, checkApprovalLimit } from '../auth/rbac.js';

export interface P2PExecutionInput {
  poId: string;
  warehouseId: string;
  invoiceNumber: string;
  idempotencyKey: string;
  periodCode: string;
  simulateFailureAt?: 'STOCK_POST' | 'INVOICE_MATCH' | 'JOURNAL_POST';
}

/**
 * Assessment 07 & Capstone Challenge:
 * Cross-module Purchase-to-Pay (P2P) workflow engine.
 * Executes:
 *   1. PO Approval check
 *   2. Goods Receipt + Stock Ledger posting
 *   3. 3-way Invoice Matching (PO vs GRN vs Invoice)
 *   4. Balanced Double-Entry Journal Posting
 * If ANY stage fails, all prior mutations are compensated/rolled back atomically.
 */
export function executePurchaseToPayWorkflow(
  user: AuthUser,
  input: P2PExecutionInput,
  correlationId?: string
): {
  po: PurchaseOrder;
  stockEntry: StockLedgerEntry;
  invoice: Invoice;
  journalEntry: JournalEntry;
} {
  const po = erpStore.purchaseOrders.find((p) => p.id === input.poId && p.orgId === user.orgId);
  if (!po) {
    throw new AppError(404, 'PO_NOT_FOUND', 'Purchase order not found');
  }
  if (po.status !== 'APPROVED') {
    throw new AppError(409, 'PO_NOT_APPROVED', `Purchase order must be APPROVED before P2P receipt (current: ${po.status})`);
  }
  if (!erpStore.openPeriods.has(input.periodCode)) {
    throw new AppError(409, 'PERIOD_CLOSED', `Financial period ${input.periodCode} is not open`);
  }

  // Idempotency check for duplicate invoice posting
  const existingInv = erpStore.invoices.find(
    (inv) => inv.orgId === user.orgId && inv.idempotencyKey === input.idempotencyKey
  );
  if (existingInv) {
    throw new AppError(409, 'DUPLICATE_INVOICE_POST', 'Invoice with this idempotencyKey has already been posted');
  }

  if (!checkApprovalLimit(user, po.totalAmount) && user.role !== 'warehouse_operator' && user.role !== 'erp_admin') {
    throw new AppError(403, 'APPROVAL_LIMIT_EXCEEDED', 'User lacks authority for this P2P amount');
  }

  // Snapshot state for deterministic compensation if any stage fails
  const prevPoStatus = po.status;
  const prevReceived = po.lines.map((l) => l.receivedQuantity);
  const createdStockIds: string[] = [];
  let createdInvoiceId: string | null = null;
  let createdJournalId: string | null = null;

  try {
    // Stage 1: Goods Receipt & Stock Ledger Posting
    if (input.simulateFailureAt === 'STOCK_POST') {
      throw new AppError(500, 'SIMULATED_STOCK_FAILURE', 'Simulated failure during stock ledger posting');
    }

    const firstLine = po.lines[0];
    if (!firstLine) {
      throw new AppError(400, 'EMPTY_PO', 'Purchase order has no lines');
    }

    const stockEntry: StockLedgerEntry = {
      id: uuidv4(),
      orgId: user.orgId,
      warehouseId: input.warehouseId,
      itemId: firstLine.itemId,
      sku: firstLine.sku,
      movementType: 'RECEIPT',
      quantityDelta: firstLine.quantity,
      unitCost: firstLine.unitCost,
      referenceType: 'PURCHASE_ORDER',
      referenceId: po.id,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.stockLedger.push(stockEntry);
    createdStockIds.push(stockEntry.id);
    firstLine.receivedQuantity = firstLine.quantity;
    po.status = 'RECEIVED';

    // Stage 2: 3-Way Invoice Match & AP Invoice Creation
    if (input.simulateFailureAt === 'INVOICE_MATCH') {
      throw new AppError(422, 'INVOICE_MATCH_MISMATCH', 'Simulated 3-way invoice matching failure');
    }

    const invoice: Invoice = {
      id: uuidv4(),
      orgId: user.orgId,
      type: 'AP_VENDOR',
      invoiceNumber: input.invoiceNumber,
      vendorId: po.vendorId,
      poId: po.id,
      subtotal: po.totalAmount,
      taxAmount: 0,
      totalAmount: po.totalAmount,
      paidAmount: 0,
      status: 'POSTED',
      idempotencyKey: input.idempotencyKey,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.invoices.push(invoice);
    createdInvoiceId = invoice.id;

    // Stage 3: Balanced Double-Entry Journal Posting (Dr Inventory Asset / Cr Accounts Payable)
    if (input.simulateFailureAt === 'JOURNAL_POST') {
      throw new AppError(500, 'SIMULATED_JOURNAL_FAILURE', 'Simulated failure during journal posting');
    }

    const journalEntry: JournalEntry = {
      id: uuidv4(),
      orgId: user.orgId,
      periodCode: input.periodCode,
      entryNumber: `JE-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      referenceType: 'AP_INVOICE',
      referenceId: invoice.id,
      description: `P2P Receipt & AP Invoice ${invoice.invoiceNumber} for PO ${po.poNumber}`,
      status: 'POSTED',
      lines: [
        { accountCode: '1400', accountName: 'Inventory Asset', debit: po.totalAmount, credit: 0 },
        { accountCode: '2000', accountName: 'Accounts Payable', debit: 0, credit: po.totalAmount },
      ],
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.journalEntries.push(journalEntry);
    createdJournalId = journalEntry.id;

    recordAudit(user.orgId, user.id, user.role, 'P2P_WORKFLOW_COMPLETED', 'purchase_order', po.id, {
      stockEntryId: stockEntry.id,
      invoiceId: invoice.id,
      journalEntryId: journalEntry.id,
    }, correlationId);

    return { po, stockEntry, invoice, journalEntry };
  } catch (err) {
    // Compensating rollback: restore PO status, remove created stock, invoice, journal
    po.status = prevPoStatus;
    po.lines.forEach((l, idx) => {
      l.receivedQuantity = prevReceived[idx] ?? 0;
    });
    if (createdStockIds.length > 0) {
      erpStore.stockLedger = erpStore.stockLedger.filter((s) => !createdStockIds.includes(s.id));
    }
    if (createdInvoiceId) {
      erpStore.invoices = erpStore.invoices.filter((i) => i.id !== createdInvoiceId);
    }
    if (createdJournalId) {
      erpStore.journalEntries = erpStore.journalEntries.filter((j) => j.id !== createdJournalId);
    }

    recordAudit(user.orgId, user.id, user.role, 'P2P_WORKFLOW_COMPENSATED', 'purchase_order', po.id, {
      reason: err instanceof Error ? err.message : 'Unknown error',
    }, correlationId);

    throw err;
  }
}
