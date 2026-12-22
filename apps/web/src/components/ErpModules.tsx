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
  lines: { id: string; sku: string; quantity: number; receivedQuantity: number; unitCost: number }[];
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
}

interface FinancialPeriod {
  id: string;
  periodCode: string;
  status: 'OPEN' | 'CLOSED' | 'LOCKED';
}

interface AuditEvent {
  id: string;
  action: string;
  actorRole: string;
  entityType: string;
}

export function ErpWorkspace({ tab, token, role }: { tab: string; token: string; role: ErpRole }) {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [valuation, setValuation] = useState<StockValuation[]>([]);
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [periods, setPeriods] = useState<FinancialPeriod[]>([]);
  const [auditTrail, setAuditTrail] = useState<AuditEvent[]>([]);
  const [pnl, setPnl] = useState<{ revenue: number; expenses: number; netIncome: number } | null>(null);
  const [tbBalanced, setTbBalanced] = useState<boolean>(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Filters & Pagination
  const [poSearch, setPoSearch] = useState('');
  const [poStatusFilter, setPoStatusFilter] = useState('');
  const [poPage, setPoPage] = useState(1);

  // Multi-line PO state
  const [poVendorId, setPoVendorId] = useState('vnd-001');
  const [poLines, setPoLines] = useState([{ itemId: 'item-1001', sku: 'SKU-1001', quantity: 5, unitCost: 120 }]);

  // Multi-line SO state
  const [soCustomer, setSoCustomer] = useState('Acme Robotics Ltd');
  const [soLines, setSoLines] = useState([{ itemId: 'item-1001', sku: 'SKU-1001', quantity: 2, unitPrice: 195 }]);

  // Vendor CRUD state
  const [vndCode, setVndCode] = useState('');
  const [vndName, setVndName] = useState('');
  const [vndEmail, setVndEmail] = useState('');

  // Inventory adjustment
  const [adjQty, setAdjQty] = useState(5);
  const [adjReason, setAdjReason] = useState('Cycle count reconciliation');

  // Partial payment input
  const [partialAmt, setPartialAmt] = useState<Record<string, string>>({});

  const refreshData = useCallback(async () => {
    setErrMsg(null);
    const canProc = ['procurement_officer', 'warehouse_operator', 'department_manager', 'erp_admin'].includes(role);
    const canInv = ['warehouse_operator', 'sales_user', 'erp_admin'].includes(role);
    const canSales = ['sales_user', 'warehouse_operator', 'department_manager', 'erp_admin'].includes(role);
    const canFin = ['finance_officer', 'department_manager', 'erp_admin'].includes(role);

    try {
      if (canProc) {
        const qs = new URLSearchParams({ page: String(poPage), limit: '10' });
        if (poSearch) qs.set('q', poSearch);
        if (poStatusFilter) qs.set('status', poStatusFilter);
        const [v, p] = await Promise.all([
          apiFetch<Vendor[]>('/procurement/vendors', token),
          apiFetch<PurchaseOrder[]>(`/procurement/purchase-orders?${qs.toString()}`, token),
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
        const [inv, j, per, aud, isRes, tbRes] = await Promise.all([
          apiFetch<Invoice[]>('/finance/invoices', token),
          apiFetch<JournalEntry[]>('/finance/journals', token),
          apiFetch<FinancialPeriod[]>('/finance/periods', token),
          apiFetch<AuditEvent[]>('/finance/audit-trail', token),
          apiFetch<{ revenue: number; expenses: number; netIncome: number }>('/finance/reports/income-statement', token),
          apiFetch<{ isBalanced: boolean }>('/finance/reports/trial-balance', token),
        ]);
        setInvoices(inv);
        setJournals(j);
        setPeriods(per);
        setAuditTrail(aud);
        setPnl(isRes);
        setTbBalanced(tbRes.isBalanced);
      }
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }, [poPage, poSearch, poStatusFilter, role, token]);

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
        <button type="button" onClick={() => refreshData()} className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium hover:bg-slate-50">
          Refresh
        </button>
      </div>

      {statusMsg && <div className="rounded-md bg-emerald-50 p-2.5 text-xs text-emerald-800">{statusMsg}</div>}
      {errMsg && <div role="alert" className="rounded-md bg-rose-50 p-2.5 text-xs text-rose-700">{errMsg}</div>}

      {tab === 'Executive' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Purchase Orders</div><div className="mt-1 text-2xl font-bold">{pos.length}</div></div>
            <div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Sales Orders</div><div className="mt-1 text-2xl font-bold">{salesOrders.length}</div></div>
            <div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Posted Invoices</div><div className="mt-1 text-2xl font-bold">{invoices.length}</div></div>
            <div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Trial Balance</div><div className="mt-1 text-lg font-bold text-emerald-700">{tbBalanced ? 'Balanced ✓' : 'Unbalanced'}</div></div>
          </div>
          {pnl && (
            <div className="grid grid-cols-3 gap-4 rounded-lg bg-slate-50 p-4 text-sm">
              <div><span className="text-xs text-slate-500">Revenue</span><div className="font-semibold">${pnl.revenue.toLocaleString()}</div></div>
              <div><span className="text-xs text-slate-500">COGS / Expenses</span><div className="font-semibold">${pnl.expenses.toLocaleString()}</div></div>
              <div><span className="text-xs text-slate-500">Net Income</span><div className="font-semibold text-blue-700">${pnl.netIncome.toLocaleString()}</div></div>
            </div>
          )}
        </div>
      )}

      {tab === 'Procurement' && (
        <div className="flex flex-col gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction('Multi-item Purchase Order created.', () =>
                apiFetch('/procurement/purchase-orders', token, {
                  method: 'POST',
                  body: JSON.stringify({ vendorId: poVendorId, lines: poLines }),
                }).then(() => {})
              );
            }}
            className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select value={poVendorId} onChange={(e) => setPoVendorId(e.target.value)} className="rounded border px-2 py-1.5 text-sm">
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                {vendors.length === 0 && <option value="vnd-001">Apex Industrial Components</option>}
              </select>
              <button
                type="button"
                onClick={() => setPoLines((prev) => [...prev, { itemId: 'item-1002', sku: 'SKU-1002', quantity: 10, unitCost: 45 }])}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
              >
                + Add Line
              </button>
            </div>
            {poLines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-3 gap-2">
                <select
                  value={line.sku}
                  onChange={(e) => {
                    const sku = e.target.value;
                    const itemId = sku === 'SKU-1001' ? 'item-1001' : 'item-1002';
                    setPoLines((prev) => prev.map((l, i) => (i === idx ? { ...l, sku, itemId } : l)));
                  }}
                  className="rounded border px-2 py-1 text-xs"
                >
                  <option value="SKU-1001">SKU-1001</option>
                  <option value="SKU-1002">SKU-1002</option>
                </select>
                <input type="number" min={1} value={line.quantity} onChange={(e) => setPoLines((prev) => prev.map((l, i) => (i === idx ? { ...l, quantity: Number(e.target.value) } : l)))} className="rounded border px-2 py-1 text-xs" />
                <input type="number" min={1} value={line.unitCost} onChange={(e) => setPoLines((prev) => prev.map((l, i) => (i === idx ? { ...l, unitCost: Number(e.target.value) } : l)))} className="rounded border px-2 py-1 text-xs" />
              </div>
            ))}
            <button type="submit" disabled={busy} className="self-start rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700">
              Create Purchase Order
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            <input type="text" value={poSearch} onChange={(e) => setPoSearch(e.target.value)} placeholder="Search PO#..." className="rounded border px-2 py-1 text-xs" />
            <select value={poStatusFilter} onChange={(e) => setPoStatusFilter(e.target.value)} className="rounded border px-2 py-1 text-xs">
              <option value="">All Statuses</option>
              <option value="PENDING_APPROVAL">PENDING_APPROVAL</option>
              <option value="APPROVED">APPROVED</option>
              <option value="PARTIALLY_RECEIVED">PARTIALLY_RECEIVED</option>
              <option value="RECEIVED">RECEIVED</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b text-slate-500">
                <tr><th className="py-2">PO #</th><th>Status</th><th>Lines</th><th>Total</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {pos.map((po) => (
                  <tr key={po.id} className="border-b">
                    <td className="py-2 font-medium">{po.poNumber}</td>
                    <td><span className="rounded bg-slate-100 px-2 py-0.5">{po.status}</span></td>
                    <td>{po.lines?.length ?? 1}</td>
                    <td>${po.totalAmount.toLocaleString()}</td>
                    <td className="flex flex-wrap gap-1.5 py-2">
                      {po.status === 'PENDING_APPROVAL' && (
                        <button type="button" onClick={() => runAction(`Approved ${po.poNumber}`, () => apiFetch(`/procurement/purchase-orders/${po.id}/approve`, token, { method: 'POST' }).then(() => {}))} className="rounded bg-emerald-600 px-2 py-1 text-white">
                          Approve
                        </button>
                      )}
                      {(po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED') && (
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
                              runAction(`Simulated rollback`, () =>
                                apiFetch(`/procurement/purchase-orders/${po.id}/execute-p2p`, token, {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    warehouseId: '44444444-4444-4444-4444-444444444444',
                                    invoiceNumber: `INV-FAIL-${po.poNumber}`,
                                    idempotencyKey: `idem-fail-${po.id}-${Date.now()}`,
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
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button type="button" disabled={poPage <= 1} onClick={() => setPoPage((p) => p - 1)} className="rounded border px-2 py-1 disabled:opacity-40">Prev</button>
            <span>Page {poPage}</span>
            <button type="button" onClick={() => setPoPage((p) => p + 1)} className="rounded border px-2 py-1">Next</button>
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
            <input type="number" value={adjQty} onChange={(e) => setAdjQty(Number(e.target.value))} className="rounded border px-2 py-1.5 text-sm" />
            <input type="text" value={adjReason} onChange={(e) => setAdjReason(e.target.value)} className="rounded border px-2 py-1.5 text-sm" />
            <button type="submit" disabled={busy} className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white">Adjust SKU-1001</button>
          </form>
          <table className="w-full text-left text-xs">
            <thead className="border-b text-slate-500"><tr><th className="py-2">SKU</th><th>On Hand</th><th>Total Value</th></tr></thead>
            <tbody>
              {valuation.map((v) => <tr key={v.sku} className="border-b"><td className="py-2 font-medium">{v.sku}</td><td>{v.onHand}</td><td>${v.totalValue.toLocaleString()}</td></tr>)}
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
                    lines: soLines,
                  }),
                }).then(() => {})
              );
            }}
            className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3"
          >
            <input type="text" value={soCustomer} onChange={(e) => setSoCustomer(e.target.value)} className="rounded border px-2 py-1.5 text-sm" placeholder="Customer Name" />
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min={1} value={soLines[0].quantity} onChange={(e) => setSoLines([{ ...soLines[0], quantity: Number(e.target.value) }])} className="rounded border px-2 py-1 text-xs" />
              <input type="number" min={1} value={soLines[0].unitPrice} onChange={(e) => setSoLines([{ ...soLines[0], unitPrice: Number(e.target.value) }])} className="rounded border px-2 py-1 text-xs" />
            </div>
            <button type="submit" disabled={busy} className="self-start rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white">Create SO</button>
          </form>
          <table className="w-full text-left text-xs">
            <thead className="border-b text-slate-500"><tr><th className="py-2">SO #</th><th>Customer</th><th>Status</th><th>Total</th><th>Action</th></tr></thead>
            <tbody>
              {salesOrders.map((so) => (
                <tr key={so.id} className="border-b">
                  <td className="py-2 font-medium">{so.soNumber}</td><td>{so.customerName}</td><td>{so.status}</td><td>${so.totalAmount.toLocaleString()}</td>
                  <td>
                    {so.status === 'CONFIRMED' && (
                      <button type="button" onClick={() => runAction(`Fulfilled ${so.soNumber}`, () => apiFetch(`/sales/orders/${so.id}/fulfill`, token, { method: 'POST', body: JSON.stringify({}) }).then(() => {}))} className="rounded bg-emerald-600 px-2 py-1 text-white">
                        Fulfill
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'Finance' && (
        <div className="flex flex-col gap-4">
          <h3 className="text-sm font-semibold">Invoices (AP &amp; AR) — Supports Partial &amp; Full Payments</h3>
          <table className="w-full text-left text-xs">
            <thead className="border-b text-slate-500"><tr><th className="py-2">Invoice #</th><th>Type</th><th>Total</th><th>Paid</th><th>Status</th><th>Payment</th></tr></thead>
            <tbody>
              {invoices.map((inv) => {
                const remaining = Number((inv.totalAmount - inv.paidAmount).toFixed(2));
                return (
                  <tr key={inv.id} className="border-b">
                    <td className="py-2 font-medium">{inv.invoiceNumber}</td><td>{inv.type}</td><td>${inv.totalAmount}</td><td>${inv.paidAmount}</td><td>{inv.status}</td>
                    <td className="flex items-center gap-1 py-1.5">
                      {inv.status !== 'PAID' && (
                        <>
                          <input
                            type="number"
                            min={1}
                            max={remaining}
                            placeholder={String(remaining)}
                            value={partialAmt[inv.id] ?? ''}
                            onChange={(e) => setPartialAmt((prev) => ({ ...prev, [inv.id]: e.target.value }))}
                            className="w-16 rounded border px-1 py-0.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const amt = Number(partialAmt[inv.id] || remaining);
                              runAction(`Recorded $${amt} payment on ${inv.invoiceNumber}`, () =>
                                apiFetch('/finance/payments', token, {
                                  method: 'POST',
                                  body: JSON.stringify({ invoiceId: inv.id, amount: amt, method: 'ACH', idempotencyKey: `pay-${inv.id}-${Date.now()}` }),
                                }).then(() => {})
                              );
                            }}
                            className="rounded bg-blue-600 px-2 py-1 text-white"
                          >
                            Pay
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <h3 className="text-sm font-semibold">Financial Periods</h3>
          <div className="flex flex-wrap gap-2 text-xs">
            {periods.map((p) => (
              <span key={p.id} className="rounded border bg-slate-50 px-2.5 py-1">
                {p.periodCode}: <strong>{p.status}</strong>
              </span>
            ))}
          </div>

          <h3 className="text-sm font-semibold">Posted Journal Entries</h3>
          <table className="w-full text-left text-xs">
            <thead className="border-b text-slate-500"><tr><th className="py-2">Entry #</th><th>Period</th><th>Description</th><th>Status</th></tr></thead>
            <tbody>
              {journals.map((j) => <tr key={j.id} className="border-b"><td className="py-2 font-medium">{j.entryNumber}</td><td>{j.periodCode}</td><td>{j.description}</td><td>{j.status}</td></tr>)}
            </tbody>
          </table>

          <h3 className="text-sm font-semibold">Recent Audit Trail</h3>
          <ul className="max-h-36 overflow-y-auto text-xs text-slate-600">
            {auditTrail.slice(0, 10).map((a) => <li key={a.id} className="border-b py-1">{a.action} — {a.entityType} ({a.actorRole})</li>)}
          </ul>
        </div>
      )}

      {tab === 'Vendors' && (
        <div className="flex flex-col gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction('Vendor created.', () =>
                apiFetch('/procurement/vendors', token, {
                  method: 'POST',
                  body: JSON.stringify({ code: vndCode, name: vndName, email: vndEmail, paymentTermsDays: 30 }),
                }).then(() => { setVndCode(''); setVndName(''); setVndEmail(''); })
              );
            }}
            className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-4"
          >
            <input type="text" required value={vndCode} onChange={(e) => setVndCode(e.target.value)} placeholder="Code (VND-003)" className="rounded border px-2 py-1 text-xs" />
            <input type="text" required value={vndName} onChange={(e) => setVndName(e.target.value)} placeholder="Vendor Name" className="rounded border px-2 py-1 text-xs" />
            <input type="email" required value={vndEmail} onChange={(e) => setVndEmail(e.target.value)} placeholder="Email" className="rounded border px-2 py-1 text-xs" />
            <button type="submit" disabled={busy} className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white">Add Vendor</button>
          </form>
          <table className="w-full text-left text-xs">
            <thead className="border-b text-slate-500"><tr><th className="py-2">Code</th><th>Name</th><th>Email</th><th>Terms (Days)</th></tr></thead>
            <tbody>
              {vendors.map((v) => <tr key={v.id} className="border-b"><td className="py-2 font-medium">{v.code}</td><td>{v.name}</td><td>{v.email}</td><td>{v.paymentTermsDays}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
