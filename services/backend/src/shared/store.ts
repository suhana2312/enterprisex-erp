import { v4 as uuidv4 } from 'uuid';

export interface Vendor {
  id: string;
  orgId: string;
  code: string;
  name: string;
  email: string;
  paymentTermsDays: number;
}

export interface PurchaseOrderLine {
  id: string;
  itemId: string;
  sku: string;
  quantity: number;
  receivedQuantity: number;
  unitCost: number;
}

export interface PurchaseOrder {
  id: string;
  orgId: string;
  branchId: string;
  departmentId: string;
  vendorId: string;
  poNumber: string;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';
  totalAmount: number;
  lines: PurchaseOrderLine[];
  createdBy: string;
  approvedBy?: string;
  createdAt: string;
}

export interface StockLedgerEntry {
  id: string;
  orgId: string;
  warehouseId: string;
  itemId: string;
  sku: string;
  movementType: 'RECEIPT' | 'ISSUE' | 'ADJUSTMENT' | 'REVERSAL';
  quantityDelta: number;
  unitCost: number;
  referenceType: string;
  referenceId: string;
  createdBy: string;
  createdAt: string;
}

export interface JournalLine {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
}

export interface JournalEntry {
  id: string;
  orgId: string;
  periodCode: string;
  entryNumber: string;
  referenceType: string;
  referenceId: string;
  description: string;
  status: 'POSTED' | 'REVERSED';
  lines: JournalLine[];
  createdBy: string;
  createdAt: string;
}

export interface Invoice {
  id: string;
  orgId: string;
  type: 'AP_VENDOR' | 'AR_CUSTOMER';
  invoiceNumber: string;
  vendorId?: string;
  poId?: string;
  soId?: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  status: 'DRAFT' | 'POSTED' | 'PARTIALLY_PAID' | 'PAID' | 'VOID';
  idempotencyKey?: string;
  createdBy: string;
  createdAt: string;
}

export interface Payment {
  id: string;
  orgId: string;
  invoiceId: string;
  paymentNumber: string;
  amount: number;
  method: string;
  idempotencyKey?: string;
  createdBy: string;
  paidAt: string;
}

export interface SalesOrder {
  id: string;
  orgId: string;
  branchId: string;
  warehouseId: string;
  customerName: string;
  soNumber: string;
  status: 'DRAFT' | 'CONFIRMED' | 'FULFILLED' | 'CANCELLED';
  totalAmount: number;
  lines: { itemId: string; sku: string; quantity: number; unitPrice: number }[];
  createdBy: string;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  orgId: string;
  actorId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  correlationId?: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ErpState {
  vendors: Vendor[];
  purchaseOrders: PurchaseOrder[];
  stockLedger: StockLedgerEntry[];
  journalEntries: JournalEntry[];
  invoices: Invoice[];
  payments: Payment[];
  salesOrders: SalesOrder[];
  auditTrail: AuditEvent[];
  openPeriods: Set<string>;
}

const DEFAULT_ORG = '11111111-1111-1111-1111-111111111111';

export function createInitialState(): ErpState {
  const now = new Date().toISOString();
  return {
    vendors: [
      {
        id: 'vnd-001',
        orgId: DEFAULT_ORG,
        code: 'VND-001',
        name: 'Apex Industrial Components',
        email: 'ap@apex-sandbox.invalid',
        paymentTermsDays: 30,
      },
      {
        id: 'vnd-002',
        orgId: DEFAULT_ORG,
        code: 'VND-002',
        name: 'Nordic Logistics Hardware',
        email: 'billing@nordic-sandbox.invalid',
        paymentTermsDays: 45,
      },
    ],
    purchaseOrders: [
      {
        id: 'po-seed-003',
        orgId: DEFAULT_ORG,
        branchId: '22222222-2222-2222-2222-222222222222',
        departmentId: '33333333-3333-3333-3333-333333333333',
        vendorId: 'vnd-001',
        poNumber: 'PO-2026-003',
        status: 'PENDING_APPROVAL',
        totalAmount: 3600,
        lines: [{ id: 'pol-3', itemId: 'item-1001', sku: 'SKU-1001', quantity: 30, receivedQuantity: 0, unitCost: 120 }],
        createdBy: 'u-proc-01',
        createdAt: now,
      },
      {
        id: 'po-seed-002',
        orgId: DEFAULT_ORG,
        branchId: '22222222-2222-2222-2222-222222222222',
        departmentId: '33333333-3333-3333-3333-333333333333',
        vendorId: 'vnd-002',
        poNumber: 'PO-2026-002',
        status: 'APPROVED',
        totalAmount: 1800,
        lines: [{ id: 'pol-2', itemId: 'item-1002', sku: 'SKU-1002', quantity: 40, receivedQuantity: 0, unitCost: 45 }],
        createdBy: 'u-proc-01',
        approvedBy: 'u-mgr-01',
        createdAt: now,
      },
      {
        id: 'po-seed-001',
        orgId: DEFAULT_ORG,
        branchId: '22222222-2222-2222-2222-222222222222',
        departmentId: '33333333-3333-3333-3333-333333333333',
        vendorId: 'vnd-001',
        poNumber: 'PO-2026-001',
        status: 'RECEIVED',
        totalAmount: 2400,
        lines: [{ id: 'pol-1', itemId: 'item-1001', sku: 'SKU-1001', quantity: 20, receivedQuantity: 20, unitCost: 120 }],
        createdBy: 'u-proc-01',
        approvedBy: 'u-mgr-01',
        createdAt: now,
      },
    ],
    stockLedger: [
      {
        id: 'stk-seed-1',
        orgId: DEFAULT_ORG,
        warehouseId: '44444444-4444-4444-4444-444444444444',
        itemId: 'item-1001',
        sku: 'SKU-1001',
        movementType: 'RECEIPT',
        quantityDelta: 50,
        unitCost: 120,
        referenceType: 'OPENING_BALANCE',
        referenceId: 'seed-001',
        createdBy: 'u-adm-01',
        createdAt: now,
      },
      {
        id: 'stk-seed-2',
        orgId: DEFAULT_ORG,
        warehouseId: '44444444-4444-4444-4444-444444444444',
        itemId: 'item-1001',
        sku: 'SKU-1001',
        movementType: 'RECEIPT',
        quantityDelta: 20,
        unitCost: 120,
        referenceType: 'PURCHASE_ORDER',
        referenceId: 'po-seed-001',
        createdBy: 'u-wh-01',
        createdAt: now,
      },
      {
        id: 'stk-seed-3',
        orgId: DEFAULT_ORG,
        warehouseId: '44444444-4444-4444-4444-444444444444',
        itemId: 'item-1001',
        sku: 'SKU-1001',
        movementType: 'ISSUE',
        quantityDelta: -5,
        unitCost: 195,
        referenceType: 'SALES_ORDER',
        referenceId: 'so-seed-001',
        createdBy: 'u-sales-01',
        createdAt: now,
      },
    ],
    journalEntries: [
      {
        id: 'je-seed-001',
        orgId: DEFAULT_ORG,
        periodCode: '2026-12',
        entryNumber: 'JE-2026-001',
        referenceType: 'AP_INVOICE',
        referenceId: 'inv-seed-001',
        description: 'P2P Receipt & AP Invoice INV-AP-2026-001 for PO-2026-001',
        status: 'POSTED',
        lines: [
          { accountCode: '1400', accountName: 'Inventory Asset', debit: 2400, credit: 0 },
          { accountCode: '2000', accountName: 'Accounts Payable', debit: 0, credit: 2400 },
        ],
        createdBy: 'u-fin-01',
        createdAt: now,
      },
      {
        id: 'je-seed-002',
        orgId: DEFAULT_ORG,
        periodCode: '2026-12',
        entryNumber: 'JE-2026-002',
        referenceType: 'AR_INVOICE',
        referenceId: 'inv-seed-002',
        description: 'Order-to-Cash fulfillment for SO-2026-001',
        status: 'POSTED',
        lines: [
          { accountCode: '1200', accountName: 'Accounts Receivable', debit: 975, credit: 0 },
          { accountCode: '4000', accountName: 'Sales Revenue', debit: 0, credit: 975 },
        ],
        createdBy: 'u-sales-01',
        createdAt: now,
      },
    ],
    invoices: [
      {
        id: 'inv-seed-001',
        orgId: DEFAULT_ORG,
        type: 'AP_VENDOR',
        invoiceNumber: 'INV-AP-2026-001',
        vendorId: 'vnd-001',
        poId: 'po-seed-001',
        subtotal: 2400,
        taxAmount: 0,
        totalAmount: 2400,
        paidAmount: 2400,
        status: 'PAID',
        idempotencyKey: 'seed-ap-001',
        createdBy: 'u-fin-01',
        createdAt: now,
      },
      {
        id: 'inv-seed-002',
        orgId: DEFAULT_ORG,
        type: 'AR_CUSTOMER',
        invoiceNumber: 'INV-AR-2026-001',
        soId: 'so-seed-001',
        subtotal: 975,
        taxAmount: 0,
        totalAmount: 975,
        paidAmount: 0,
        status: 'POSTED',
        idempotencyKey: 'seed-ar-001',
        createdBy: 'u-sales-01',
        createdAt: now,
      },
    ],
    payments: [
      {
        id: 'pay-seed-001',
        orgId: DEFAULT_ORG,
        invoiceId: 'inv-seed-001',
        paymentNumber: 'PAY-2026-001',
        amount: 2400,
        method: 'ACH',
        idempotencyKey: 'seed-pay-001',
        createdBy: 'u-fin-01',
        paidAt: now,
      },
    ],
    salesOrders: [
      {
        id: 'so-seed-002',
        orgId: DEFAULT_ORG,
        branchId: '22222222-2222-2222-2222-222222222222',
        warehouseId: '44444444-4444-4444-4444-444444444444',
        customerName: 'Vertex Automation Inc',
        soNumber: 'SO-2026-002',
        status: 'CONFIRMED',
        totalAmount: 1950,
        lines: [{ itemId: 'item-1001', sku: 'SKU-1001', quantity: 10, unitPrice: 195 }],
        createdBy: 'u-sales-01',
        createdAt: now,
      },
      {
        id: 'so-seed-001',
        orgId: DEFAULT_ORG,
        branchId: '22222222-2222-2222-2222-222222222222',
        warehouseId: '44444444-4444-4444-4444-444444444444',
        customerName: 'Acme Robotics Ltd',
        soNumber: 'SO-2026-001',
        status: 'FULFILLED',
        totalAmount: 975,
        lines: [{ itemId: 'item-1001', sku: 'SKU-1001', quantity: 5, unitPrice: 195 }],
        createdBy: 'u-sales-01',
        createdAt: now,
      },
    ],
    auditTrail: [
      {
        id: 'aud-seed-4',
        orgId: DEFAULT_ORG,
        actorId: 'u-fin-01',
        actorRole: 'finance_officer',
        action: 'PAYMENT_RECORDED',
        entityType: 'payment',
        entityId: 'pay-seed-001',
        details: { amount: 2400 },
        createdAt: now,
      },
      {
        id: 'aud-seed-3',
        orgId: DEFAULT_ORG,
        actorId: 'u-sales-01',
        actorRole: 'sales_user',
        action: 'SO_FULFILLED',
        entityType: 'sales_order',
        entityId: 'so-seed-001',
        details: { arInvoiceId: 'inv-seed-002' },
        createdAt: now,
      },
      {
        id: 'aud-seed-2',
        orgId: DEFAULT_ORG,
        actorId: 'u-mgr-01',
        actorRole: 'department_manager',
        action: 'P2P_WORKFLOW_COMPLETED',
        entityType: 'purchase_order',
        entityId: 'po-seed-001',
        details: { invoiceId: 'inv-seed-001', journalEntryId: 'je-seed-001' },
        createdAt: now,
      },
      {
        id: 'aud-seed-1',
        orgId: DEFAULT_ORG,
        actorId: 'u-mgr-01',
        actorRole: 'department_manager',
        action: 'PO_APPROVED',
        entityType: 'purchase_order',
        entityId: 'po-seed-002',
        details: { totalAmount: 1800 },
        createdAt: now,
      },
    ],
    openPeriods: new Set(['2026-12']),
  };
}

export const erpStore: ErpState = createInitialState();

export function recordAudit(
  orgId: string,
  actorId: string,
  actorRole: string,
  action: string,
  entityType: string,
  entityId: string,
  details: Record<string, unknown>,
  correlationId?: string
) {
  erpStore.auditTrail.unshift({
    id: uuidv4(),
    orgId,
    actorId,
    actorRole,
    action,
    entityType,
    entityId,
    correlationId,
    details,
    createdAt: new Date().toISOString(),
  });
}
