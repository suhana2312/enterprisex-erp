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
    purchaseOrders: [],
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
        createdAt: new Date().toISOString(),
      },
    ],
    journalEntries: [],
    invoices: [],
    payments: [],
    salesOrders: [],
    auditTrail: [],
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
