from __future__ import annotations

from typing import List
from pydantic import BaseModel, Field


class AnalyticsSnapshotInput(BaseModel):
    org_id: str
    purchase_orders: List[dict] = Field(default_factory=list)
    sales_orders: List[dict] = Field(default_factory=list)
    invoices: List[dict] = Field(default_factory=list)
    stock_ledger: List[dict] = Field(default_factory=list)


class ConsolidatedAnalyticsReport(BaseModel):
    org_id: str
    total_procurement_spend: float
    total_sales_revenue: float
    ap_outstanding: float
    ar_outstanding: float
    inventory_valuation: float
    total_units_on_hand: float
    po_count: int
    so_count: int


def compute_consolidated_analytics(data: AnalyticsSnapshotInput) -> ConsolidatedAnalyticsReport:
    total_spend = sum(float(po.get("totalAmount", 0)) for po in data.purchase_orders if po.get("status") != "CANCELLED")
    total_revenue = sum(float(so.get("totalAmount", 0)) for so in data.sales_orders if so.get("status") != "CANCELLED")

    ap_outstanding = sum(
        max(0.0, float(inv.get("totalAmount", 0)) - float(inv.get("paidAmount", 0)))
        for inv in data.invoices
        if inv.get("type") == "AP_VENDOR" and inv.get("status") != "VOID"
    )
    ar_outstanding = sum(
        max(0.0, float(inv.get("totalAmount", 0)) - float(inv.get("paidAmount", 0)))
        for inv in data.invoices
        if inv.get("type") == "AR_CUSTOMER" and inv.get("status") != "VOID"
    )

    units = sum(float(s.get("quantityDelta", 0)) for s in data.stock_ledger)
    valuation = sum(float(s.get("quantityDelta", 0)) * float(s.get("unitCost", 0)) for s in data.stock_ledger)

    return ConsolidatedAnalyticsReport(
        org_id=data.org_id,
        total_procurement_spend=round(total_spend, 2),
        total_sales_revenue=round(total_revenue, 2),
        ap_outstanding=round(ap_outstanding, 2),
        ar_outstanding=round(ar_outstanding, 2),
        inventory_valuation=round(valuation, 2),
        total_units_on_hand=round(units, 4),
        po_count=len(data.purchase_orders),
        so_count=len(data.sales_orders),
    )
