'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, ErpRole } from '../lib/api';

interface Vendor {
  id: string;
  code: string;
  name: string;
  email: string;
  paymentTermsDays: number;
}

interface PurchaseOrder {
  id: string;
  poNumber: string;
  vendorId: string;
  status: string;
  totalAmount: number;
  createdAt: string;
}

interface StockValuation {
  sku: string;
  onHand: number;
  totalValue: number;
}

interface SalesOrder {
  id: string;
  soNumber: string;
  customerName: string;
  status: string;
  totalAmount: number;
}

interface Invoice {
  id: string;
  invoiceNumber: string;
  type: string;
  totalAmount: number;
  paidAmount: number;
  status: string;
}

interface JournalEntry {
  id: string;
  entryNumber: string;
  periodCode: string;
  description: string;
  status: string;
  lines: { accountCode: string; debit: number; credit: number }[];
}

interface AuditEvent {
  id: string;
  action: string;
  actorRole: string;
  entityType: string;
  createdAt: string;
}

export function ErpWorkspace({
  tab,
  token,
  role,
}: {
  tab: string;
  token: string;
  role: ErpRole;
}) {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [valuation, setValuation] = useState<StockValuation[]>([]);
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [auditTrail, setAuditTrail] = useState<AuditEvent[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Form states
  const [poVendorId, setPoVendorId] = useState('vnd-001');
  const [poQty, setPoQty] = useState(5);
  const [poCost, setPoCost] = useState(120);

  const [soCustomer, setSoCustomer] = useState('Acme Robotics Ltd');
  const [soQty, setSoQty] = useState(2);
  const [soPrice, setSoPrice] = useState(195);

  const [adjQty, setAdjQty] = useState(5);
  const [adjReason, setAdjReason] = useState('Cycle count reconciliation');

  const refreshData = useCallback(async () => {
    setErrMsg(null);
    const canProc = ['procurement_officer', 'warehouse_operator', 'department_manager', 'erp_admin'].includes(role);
    const canInv = ['warehouse_operator', 'sales_user', 'erp_admin'].includes(role);
    const canSales = ['sales_user', 'warehouse_operator', 'department_manager', 'erp_admin'].includes(role);
    const canFin = ['finance_officer', 'department_manager', 'erp_admin'].includes(role);

    try {
      if (canProc) {
        const [v, p] = await Promise.all([
          apiFetch<Vendor[]>('/procurement/vendors', token),
          apiFetch<PurchaseOrder[]>('/procurement/purchase-orders', token),
        ]);
        setVendors(v);
        setPos(p);
      }
      if (canInv) {
        setValuation(await apiFetch<StockValuation[]>('/inventory/valuation', token));
      }
      if (canSales) {
        setSalesOrders(await apiFetch<SalesOrder[]>('/sales/orders', token));
      }
      if (canFin) {
        const [inv, j, aud] = await Promise.all([
          apiFetch<Invoice[]>('/finance/invoices', token),
          apiFetch<JournalEntry[]>('/finance/journals', token),
          apiFetch<AuditEvent[]>('/finance/audit-trail', token),
        ]);
        setInvoices(inv);
        setJournals(j);
        setAuditTrail(aud);
      }
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }, [role, token]);

  useEffect(() => {
    refreshData();
  }, [refreshData, tab]);

  async function runAction(label: string, fn: () => Promise<void>) {
    setBusy(true);
    setStatusMsg(null);
    setErrMsg(null);
    try {
      await fn();
      setStatusMsg(label);
      await refreshData();
    } catch (err) {
      setErrMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{tab} Workspace</h2>
          <p className="text-xs text-slate-500">Live connected to Express REST API (`/api/v1`)</p>
        </div>
        <button
          type="button"
          onClick={() => refreshData()}
          className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {statusMsg && <div className="rounded-md bg-emerald-50 p-2.5 text-xs text-emerald-800">{statusMsg}</div>}
      {errMsg && <div role="alert" className="rounded-md bg-rose-50 p-2.5 text-xs text-rose-700">{errMsg}</div>}

      {tab === 'Executive' && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="text-xs text-slate-500">Purchase Orders</div>
            <div className="mt-1 text-2xl font-bold">{pos.length}</div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="text-xs text-slate-500">Sales Orders</div>
            <div className="mt-1 text-2xl font-bold">{salesOrders.length}</div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="text-xs text-slate-500">Posted Invoices</div>
            <div className="mt-1 text-2xl font-bold">{invoices.length}</div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="text-xs text-slate-500">Journal Entries</div>
            <div className="mt-1 text-2xl font-bold">{journals.length}</div>
          </div>
        </div>
      )}

      {tab === 'Procurement' && (
        <div className="flex flex-col gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction('Purchase Order created.', () =>
                apiFetch('/procurement/purchase-orders', token, {
                  method: 'POST',
                  body: JSON.stringify({
                    vendorId: poVendorId,
                    lines: [{ itemId: 'item-1001', sku: 'SKU-1001', quantity: Number(poQty), unitCost: Number(poCost) }],
                  }),
                }).then(() => {})
              );
            }}
            className="grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-4"
          >
            <select value={poVendorId} onChange={(e) => setPoVendorId(e.target.value)} className="rounded border px-2 py-1.5 text-sm">
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
              {vendors.length === 0 && <option value="vnd-001">Apex Industrial Components</option>}
            </select>
            <input type="number" min={1} value={poQty} onChange={(e) => setPoQty(Number(e.target.value))} className="rounded border px-2 py-1.5 text-sm" placeholder="Qty" />
            <input type="number" min={1} value={poCost} onChange={(e) => setPoCost(Number(e.target.value))} className="rounded border px-2 py-1.5 text-sm" placeholder="Unit Cost" />
            <button type="submit" disabled={busy} className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700">
              Create PO
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b text-slate-500">
                <tr><th className="py-2">PO #</th><th>Status</th><th>Total</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {pos.map((po) => (
                  <tr key={po.id} className="border-b">
                    <td className="py-2 font-medium">{po.poNumber}</td>
                    <td><span className="rounded bg-slate-100 px-2 py-0.5">{po.status}</span></td>
                    <td>${po.totalAmount.toLocaleString()}</td>
                    <td className="flex flex-wrap gap-1.5 py-2">
                      {po.status === 'PENDING_APPROVAL' && (
                        <button
                          type="button"
                          onClick={() => runAction(`Approved ${po.poNumber}`, () => apiFetch(`/procurement/purchase-orders/${po.id}/approve`, token, { method: 'POST' }).then(() => {}))}
                          className="rounded bg-emerald-600 px-2 py-1 text-white"
                        >
                          Approve
                        </button>
                      )}
                      {po.status === 'APPROVED' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              runAction(`P2P completed for ${po.poNumber}`, () =>
                                apiFetch(`/procurement/purchase-orders/${po.id}/execute-p2p`, token, {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    warehouseId: '44444444-4444-4444-4444-444444444444',
                                    invoiceNumber: `INV-${po.poNumber}`,
                                    idempotencyKey: `idem-${po.id}-${Date.now()}`,
                                    periodCode: '2026-12',
                                  }),
                                }).then(() => {})
                              )
                            }
                            className="rounded bg-blue-600 px-2 py-1 text-white"
                          >
                            Execute P2P
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              runAction(`Simulated failure`, () =>
                                apiFetch(`/procurement/purchase-orders/${po.id}/execute-p2p`, token, {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    warehouseId: '44444444-4444-4444-4444-444444444444',
                                    invoiceNumber: `INV-FAIL-${po.poNumber}`,
                                    idempotencyKey: `idem-fail-${po.id}-${Date.now()}`,
                                    periodCode: '2026-12',
                                    simulateFailureAt: 'JOURNAL_POST',
                                  }),
                                }).then(() => {})
                              )
                            }
                            className="rounded bg-amber-600 px-2 py-1 text-white"
                          >
                            Test Rollback
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {pos.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-slate-400">No purchase orders yet. Create one above.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'Inventory' && (
        <div className="flex flex-col gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction('Stock adjustment recorded.', () =>
                apiFetch('/inventory/adjustments', token, {
                  method: 'POST',
                  body: JSON.stringify({
                    warehouseId: '44444444-4444-4444-4444-444444444444',
                    itemId: 'item-1001',
                    sku: 'SKU-1001',
                    quantityDelta: Number(adjQty),
                    unitCost: 120,
                    reason: adjReason,
                  }),
                }).then(() => {})
              );
            }}
            className="grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-3"
          >
            <input type="number" value={adjQty} onChange={(e) => setAdjQty(Number(e.target.value))} className="rounded border px-2 py-1.5 text-sm" placeholder="Qty Delta" />
            <input type="text" value={adjReason} onChange={(e) => setAdjReason(e.target.value)} className="rounded border px-2 py-1.5 text-sm" placeholder="Reason" />
            <button type="submit" disabled={busy} className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white">Adjust SKU-1001</button>
          </form>
          <table className="w-full text-left text-xs">
            <thead className="border-b text-slate-500"><tr><th className="py-2">SKU</th><th>On Hand</th><th>Total Value</th></tr></thead>
            <tbody>
              {valuation.map((v) => (
                <tr key={v.sku} className="border-b"><td className="py-2 font-medium">{v.sku}</td><td>{v.onHand}</td><td>${v.totalValue.toLocaleString()}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'Sales' && (
        <div className="flex flex-col gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction('Sales Order created.', () =>
                apiFetch('/sales/orders', token, {
                  method: 'POST',
                  body: JSON.stringify({
                    customerName: soCustomer,
                    warehouseId: '44444444-4444-4444-4444-444444444444',
                    lines: [{ itemId: 'item-1001', sku: 'SKU-1001', quantity: Number(soQty), unitPrice: Number(soPrice) }],
                  }),
                }).then(() => {})
              );
            }}
            className="grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-4"
          >
            <input type="text" value={soCustomer} onChange={(e) => setSoCustomer(e.target.value)} className="rounded border px-2 py-1.5 text-sm" placeholder="Customer" />
            <input type="number" min={1} value={soQty} onChange={(e) => setSoQty(Number(e.target.value))} className="rounded border px-2 py-1.5 text-sm" />
            <input type="number" min={1} value={soPrice} onChange={(e) => setSoPrice(Number(e.target.value))} className="rounded border px-2 py-1.5 text-sm" />
            <button type="submit" disabled={busy} className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white">Create SO</button>
          </form>
          <table className="w-full text-left text-xs">
            <thead className="border-b text-slate-500"><tr><th className="py-2">SO #</th><th>Customer</th><th>Status</th><th>Total</th><th>Action</th></tr></thead>
            <tbody>
              {salesOrders.map((so) => (
                <tr key={so.id} className="border-b">
                  <td className="py-2 font-medium">{so.soNumber}</td><td>{so.customerName}</td><td>{so.status}</td><td>${so.totalAmount.toLocaleString()}</td>
                  <td>
                    {so.status === 'CONFIRMED' && (
                      <button type="button" onClick={() => runAction(`Fulfilled ${so.soNumber}`, () => apiFetch(`/sales/orders/${so.id}/fulfill`, token, { method: 'POST' }).then(() => {}))} className="rounded bg-emerald-600 px-2 py-1 text-white">
                        Fulfill
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {salesOrders.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-slate-400">No sales orders yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'Finance' && (
        <div className="flex flex-col gap-4">
          <h3 className="text-sm font-semibold">Invoices (AP &amp; AR)</h3>
          <table className="w-full text-left text-xs">
            <thead className="border-b text-slate-500"><tr><th className="py-2">Invoice #</th><th>Type</th><th>Total</th><th>Paid</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id} className="border-b">
                  <td className="py-2 font-medium">{inv.invoiceNumber}</td><td>{inv.type}</td><td>${inv.totalAmount}</td><td>${inv.paidAmount}</td><td>{inv.status}</td>
                  <td>
                    {inv.status !== 'PAID' && (
                      <button
                        type="button"
                        onClick={() =>
                          runAction(`Paid ${inv.invoiceNumber}`, () =>
                            apiFetch('/finance/payments', token, {
                              method: 'POST',
                              body: JSON.stringify({
                                invoiceId: inv.id,
                                amount: inv.totalAmount - inv.paidAmount,
                                method: 'ACH',
                                idempotencyKey: `pay-${inv.id}-${Date.now()}`,
                              }),
                            }).then(() => {})
                          )
                        }
                        className="rounded bg-blue-600 px-2 py-1 text-white"
                      >
                        Pay Full
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {invoices.length === 0 && <tr><td colSpan={6} className="py-3 text-center text-slate-400">No invoices posted yet.</td></tr>}
            </tbody>
          </table>

          <h3 className="text-sm font-semibold">Posted Journal Entries</h3>
          <table className="w-full text-left text-xs">
            <thead className="border-b text-slate-500"><tr><th className="py-2">Entry #</th><th>Period</th><th>Description</th><th>Status</th></tr></thead>
            <tbody>
              {journals.map((j) => (
                <tr key={j.id} className="border-b"><td className="py-2 font-medium">{j.entryNumber}</td><td>{j.periodCode}</td><td>{j.description}</td><td>{j.status}</td></tr>
              ))}
              {journals.length === 0 && <tr><td colSpan={4} className="py-3 text-center text-slate-400">No journal entries yet.</td></tr>}
            </tbody>
          </table>

          <h3 className="text-sm font-semibold">Recent Audit Trail</h3>
          <ul className="max-h-40 overflow-y-auto text-xs text-slate-600">
            {auditTrail.slice(0, 10).map((a) => (
              <li key={a.id} className="border-b py-1">{a.action} — {a.entityType} ({a.actorRole})</li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'Vendors' && (
        <table className="w-full text-left text-xs">
          <thead className="border-b text-slate-500"><tr><th className="py-2">Code</th><th>Name</th><th>Email</th><th>Terms (Days)</th></tr></thead>
          <tbody>
            {vendors.map((v) => (
              <tr key={v.id} className="border-b"><td className="py-2 font-medium">{v.code}</td><td>{v.name}</td><td>{v.email}</td><td>{v.paymentTermsDays}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
