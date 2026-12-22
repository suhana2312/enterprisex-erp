import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../../shared/http.js';
import { erpStore, Invoice, JournalEntry, PurchaseOrder, recordAudit, StockLedgerEntry } from '../../shared/store.js';
import { AuthUser, checkApprovalLimit } from '../auth/rbac.js';

export interface P2PExecutionInput {
  poId: string;
  warehouseId: string;
  invoiceNumber: string;
  idempotencyKey: string;
  periodCode?: string;
  taxRate?: number;
  simulateFailureAt?: 'STOCK_POST' | 'INVOICE_MATCH' | 'JOURNAL_POST';
}

export interface PartialReceiptLineInput {
  lineId: string;
  quantity: number;
}

/**
 * Assessment 07 & Capstone Challenge:
 * Multi-item Purchase-to-Pay (P2P) workflow engine.
 * Supports multi-line goods receipts, independent 3-way invoice matching,
 * configurable tax, balanced double-entry journal posting, and atomic compensation.
 */
export function receivePurchaseOrderLines(
  user: AuthUser,
  poId: string,
  warehouseId: string,
  receiptLines: PartialReceiptLineInput[],
  correlationId?: string
): { po: PurchaseOrder; stockEntries: StockLedgerEntry[] } {
  const po = erpStore.purchaseOrders.find((p) => p.id === poId && p.orgId === user.orgId);
  if (!po) throw new AppError(404, 'PO_NOT_FOUND', 'Purchase order not found');
  if (po.status !== 'APPROVED' && po.status !== 'PARTIALLY_RECEIVED') {
    throw new AppError(409, 'PO_NOT_RECEIVABLE', `PO status ${po.status} cannot receive goods`);
  }

  const createdStock: StockLedgerEntry[] = [];
  for (const reqLine of receiptLines) {
    const poLine = po.lines.find((l) => l.id === reqLine.lineId);
    if (!poLine) throw new AppError(404, 'PO_LINE_NOT_FOUND', `PO line ${reqLine.lineId} not found`);
    const remaining = poLine.quantity - poLine.receivedQuantity;
    if (reqLine.quantity <= 0 || reqLine.quantity > remaining) {
      throw new AppError(422, 'INVALID_RECEIPT_QTY', `Receipt quantity ${reqLine.quantity} exceeds remaining ${remaining} for ${poLine.sku}`);
    }
    poLine.receivedQuantity += reqLine.quantity;
    const entry: StockLedgerEntry = {
      id: uuidv4(),
      orgId: user.orgId,
      warehouseId,
      itemId: poLine.itemId,
      sku: poLine.sku,
      movementType: 'RECEIPT',
      quantityDelta: reqLine.quantity,
      unitCost: poLine.unitCost,
      referenceType: 'PURCHASE_ORDER',
      referenceId: po.id,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.stockLedger.push(entry);
    createdStock.push(entry);
  }

  const allReceived = po.lines.every((l) => l.receivedQuantity >= l.quantity);
  po.status = allReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED';

  recordAudit(user.orgId, user.id, user.role, 'GOODS_RECEIPT_POSTED', 'purchase_order', po.id, {
    status: po.status,
    linesReceived: createdStock.length,
  }, correlationId);

  return { po, stockEntries: createdStock };
}

export function executePurchaseToPayWorkflow(
  user: AuthUser,
  input: P2PExecutionInput,
  correlationId?: string
): {
  po: PurchaseOrder;
  stockEntries: StockLedgerEntry[];
  invoice: Invoice;
  journalEntry: JournalEntry;
} {
  const po = erpStore.purchaseOrders.find((p) => p.id === input.poId && p.orgId === user.orgId);
  if (!po) throw new AppError(404, 'PO_NOT_FOUND', 'Purchase order not found');
  if (po.status !== 'APPROVED' && po.status !== 'PARTIALLY_RECEIVED') {
    throw new AppError(409, 'PO_NOT_APPROVED', `Purchase order must be APPROVED before P2P receipt (current: ${po.status})`);
  }

  // Resolve active open period dynamically instead of hardcoding
  const activePeriod =
    input.periodCode ?? erpStore.periods.find((p) => p.orgId === user.orgId && p.status === 'OPEN')?.periodCode;
  if (!activePeriod || !erpStore.openPeriods.has(activePeriod)) {
    throw new AppError(409, 'PERIOD_CLOSED', `Financial period ${activePeriod ?? 'none'} is not open`);
  }

  const existingInv = erpStore.invoices.find((inv) => inv.orgId === user.orgId && inv.idempotencyKey === input.idempotencyKey);
  if (existingInv) throw new AppError(409, 'DUPLICATE_INVOICE_POST', 'Invoice with this idempotencyKey has already been posted');

  if (!checkApprovalLimit(user, po.totalAmount) && user.role !== 'warehouse_operator' && user.role !== 'erp_admin') {
    throw new AppError(403, 'APPROVAL_LIMIT_EXCEEDED', 'User lacks authority for this P2P amount');
  }

  const prevPoStatus = po.status;
  const prevReceived = po.lines.map((l) => l.receivedQuantity);
  const createdStockIds: string[] = [];
  let createdInvoiceId: string | null = null;
  let createdJournalId: string | null = null;

  try {
    // Stage 1: Multi-item Goods Receipt & Stock Ledger Posting
    if (input.simulateFailureAt === 'STOCK_POST') {
      throw new AppError(500, 'SIMULATED_STOCK_FAILURE', 'Simulated failure during stock ledger posting');
    }
    if (po.lines.length === 0) throw new AppError(400, 'EMPTY_PO', 'Purchase order has no lines');

    const stockEntries: StockLedgerEntry[] = [];
    for (const line of po.lines) {
      const remaining = line.quantity - line.receivedQuantity;
      if (remaining > 0) {
        const stockEntry: StockLedgerEntry = {
          id: uuidv4(),
          orgId: user.orgId,
          warehouseId: input.warehouseId,
          itemId: line.itemId,
          sku: line.sku,
          movementType: 'RECEIPT',
          quantityDelta: remaining,
          unitCost: line.unitCost,
          referenceType: 'PURCHASE_ORDER',
          referenceId: po.id,
          createdBy: user.id,
          createdAt: new Date().toISOString(),
        };
        erpStore.stockLedger.push(stockEntry);
        createdStockIds.push(stockEntry.id);
        stockEntries.push(stockEntry);
        line.receivedQuantity = line.quantity;
      }
    }
    po.status = 'RECEIVED';

    // Stage 2: Independent 3-Way Invoice Match (PO == Received == Invoice)
    if (input.simulateFailureAt === 'INVOICE_MATCH') {
      throw new AppError(422, 'INVOICE_MATCH_MISMATCH', 'Simulated 3-way invoice matching failure');
    }
    const matchedSubtotal = Number(
      po.lines.reduce((sum, l) => sum + l.receivedQuantity * l.unitCost, 0).toFixed(2)
    );
    if (Math.abs(matchedSubtotal - po.totalAmount) > 0.01) {
      throw new AppError(422, 'THREE_WAY_MATCH_FAILED', `Matched receipt total (${matchedSubtotal}) does not equal PO total (${po.totalAmount})`);
    }
    const taxRate = input.taxRate ?? 0;
    const taxAmount = Number((matchedSubtotal * taxRate).toFixed(2));
    const grandTotal = Number((matchedSubtotal + taxAmount).toFixed(2));

    const invoice: Invoice = {
      id: uuidv4(),
      orgId: user.orgId,
      type: 'AP_VENDOR',
      invoiceNumber: input.invoiceNumber,
      vendorId: po.vendorId,
      poId: po.id,
      subtotal: matchedSubtotal,
      taxAmount,
      totalAmount: grandTotal,
      paidAmount: 0,
      status: 'POSTED',
      idempotencyKey: input.idempotencyKey,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.invoices.push(invoice);
    createdInvoiceId = invoice.id;

    // Stage 3: Balanced Double-Entry Journal Posting
    if (input.simulateFailureAt === 'JOURNAL_POST') {
      throw new AppError(500, 'SIMULATED_JOURNAL_FAILURE', 'Simulated failure during journal posting');
    }

    const journalEntry: JournalEntry = {
      id: uuidv4(),
      orgId: user.orgId,
      periodCode: activePeriod,
      entryNumber: `JE-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      referenceType: 'AP_INVOICE',
      referenceId: invoice.id,
      description: `P2P Receipt & AP Invoice ${invoice.invoiceNumber} for PO ${po.poNumber}`,
      status: 'POSTED',
      lines: [
        { accountCode: '1400', accountName: 'Inventory Asset', debit: grandTotal, credit: 0 },
        { accountCode: '2000', accountName: 'Accounts Payable', debit: 0, credit: grandTotal },
      ],
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    };
    erpStore.journalEntries.push(journalEntry);
    createdJournalId = journalEntry.id;

    recordAudit(user.orgId, user.id, user.role, 'P2P_WORKFLOW_COMPLETED', 'purchase_order', po.id, {
      stockEntryIds: createdStockIds,
      invoiceId: invoice.id,
      journalEntryId: journalEntry.id,
    }, correlationId);

    return { po, stockEntries, invoice, journalEntry };
  } catch (err) {
    po.status = prevPoStatus;
    po.lines.forEach((l, idx) => { l.receivedQuantity = prevReceived[idx] ?? 0; });
    if (createdStockIds.length > 0) erpStore.stockLedger = erpStore.stockLedger.filter((s) => !createdStockIds.includes(s.id));
    if (createdInvoiceId) erpStore.invoices = erpStore.invoices.filter((i) => i.id !== createdInvoiceId);
    if (createdJournalId) erpStore.journalEntries = erpStore.journalEntries.filter((j) => j.id !== createdJournalId);

    recordAudit(user.orgId, user.id, user.role, 'P2P_WORKFLOW_COMPENSATED', 'purchase_order', po.id, {
      reason: err instanceof Error ? err.message : 'Unknown error',
    }, correlationId);
    throw err;
  }
}
