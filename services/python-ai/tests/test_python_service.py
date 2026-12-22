from decimal import Decimal

from fastapi.testclient import TestClient

from app.eval_harness import run_evaluation
from app.finance_processing import benchmark_journal_validation
from app.knowledge_pipeline import ErpDocumentInput, knowledge_index
from app.main import app

client = TestClient(app)


def test_health_and_readiness():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "healthy"
    assert client.get("/ready").status_code == 200


def test_finance_journal_validation_and_tax():
    valid_res = client.post(
        "/api/v1/finance/validate-journal",
        json={
            "period_code": "2026-12",
            "lines": [
                {"account_code": "1400", "account_name": "Inventory", "debit": "1200.00", "credit": "0"},
                {"account_code": "2000", "account_name": "AP", "debit": "0", "credit": "1200.00"},
            ],
        },
    )
    assert valid_res.status_code == 200
    assert valid_res.json()["is_valid"] is True

    imbalanced_res = client.post(
        "/api/v1/finance/validate-journal",
        json={
            "period_code": "2026-12",
            "lines": [
                {"account_code": "1400", "account_name": "Inventory", "debit": "1200.00", "credit": "0"},
                {"account_code": "2000", "account_name": "AP", "debit": "0", "credit": "1000.00"},
            ],
        },
    )
    assert imbalanced_res.status_code == 200
    assert imbalanced_res.json()["is_valid"] is False
    assert Decimal(imbalanced_res.json()["imbalance"]) == Decimal("200.00")

    tax_res = client.post(
        "/api/v1/finance/calculate-tax",
        json={"subtotal": "1000.00", "tax_rate": "0.08", "exempt_amount": "200.00"},
    )
    assert tax_res.status_code == 200
    assert Decimal(tax_res.json()["tax_amount"]) == Decimal("64.00")
    assert Decimal(tax_res.json()["total_amount"]) == Decimal("1064.00")


def test_reconciliation_and_benchmark():
    rec_res = client.post(
        "/api/v1/finance/reconcile",
        json={
            "ledger_records": [{"reference": "PAY-1", "amount": "500.00"}, {"reference": "PAY-2", "amount": "300.00"}],
            "bank_records": [{"reference": "PAY-1", "amount": "500.00"}, {"reference": "PAY-3", "amount": "150.00"}],
        },
    )
    assert rec_res.status_code == 200
    data = rec_res.json()
    assert data["is_reconciled"] is False
    assert data["matched_references"] == ["PAY-1"]
    assert data["missing_in_bank"] == ["PAY-2"]
    assert data["missing_in_ledger"] == ["PAY-3"]

    bench = benchmark_journal_validation(100)
    assert bench["iterations"] == 100.0
    assert bench["per_op_ms"] < 5.0


def test_consolidated_reporting():
    res = client.post(
        "/api/v1/reporting/consolidated",
        json={
            "org_id": "org-1",
            "purchase_orders": [{"totalAmount": 1200, "status": "RECEIVED"}],
            "sales_orders": [{"totalAmount": 1950, "status": "FULFILLED"}],
            "invoices": [
                {"type": "AP_VENDOR", "totalAmount": 1200, "paidAmount": 200, "status": "PARTIALLY_PAID"},
                {"type": "AR_CUSTOMER", "totalAmount": 1950, "paidAmount": 0, "status": "POSTED"},
            ],
            "stock_ledger": [{"quantityDelta": 10, "unitCost": 120}],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["total_procurement_spend"] == 1200.0
    assert body["total_sales_revenue"] == 1950.0
    assert body["ap_outstanding"] == 1000.0
    assert body["ar_outstanding"] == 1950.0
    assert body["inventory_valuation"] == 1200.0


def test_ai_tenant_and_role_isolation_and_soft_delete():
    knowledge_index._chunks.clear()
    knowledge_index.ingest_documents(
        [
            ErpDocumentInput(
                org_id="org-A",
                source_type="invoice",
                source_id="inv-secret-1",
                source_ref="INV-A-001",
                access_scope="finance",
                allowed_roles=["finance_officer"],
                content="Vendor payment INV-A-001 USD 9500.00 approved.",
            ),
            ErpDocumentInput(
                org_id="org-B",
                source_type="invoice",
                source_id="inv-other-tenant",
                source_ref="INV-B-999",
                access_scope="finance",
                allowed_roles=["finance_officer"],
                content="Tenant B confidential invoice INV-B-999.",
            ),
        ]
    )

    # Finance officer in org-A sees INV-A-001 but never org-B
    ok_res = client.post(
        "/api/v1/ai/query",
        json={"query": "INV-A-001 payment", "org_id": "org-A", "user_id": "u1", "role": "finance_officer"},
    )
    assert ok_res.status_code == 200
    assert any(c["source_ref"] == "INV-A-001" for c in ok_res.json()["citations"])
    assert all(c["source_ref"] != "INV-B-999" for c in ok_res.json()["citations"])

    # Sales user in org-A cannot retrieve finance-only chunk
    denied_res = client.post(
        "/api/v1/ai/query",
        json={"query": "INV-A-001 payment", "org_id": "org-A", "user_id": "u2", "role": "sales_user"},
    )
    assert denied_res.status_code == 200
    assert denied_res.json()["citations"] == []

    # Soft delete excludes document
    knowledge_index.ingest_documents(
        [
            ErpDocumentInput(
                org_id="org-A",
                source_type="invoice",
                source_id="inv-secret-1",
                source_ref="INV-A-001",
                access_scope="finance",
                allowed_roles=["finance_officer"],
                content="Vendor payment INV-A-001 USD 9500.00 approved.",
                deleted=True,
            )
        ]
    )
    after_del = client.post(
        "/api/v1/ai/query",
        json={"query": "INV-A-001 payment", "org_id": "org-A", "user_id": "u1", "role": "finance_officer"},
    )
    assert after_del.json()["citations"] == []


def test_agentic_workflow_hitl_and_idempotency():
    # Unauthorized tool for sales_user is escalated
    esc = client.post(
        "/api/v1/agent/start",
        json={
            "org_id": "org-A",
            "user_id": "u2",
            "role": "sales_user",
            "goal": "Approve PO",
            "tool_name": "approve_po",
            "tool_args": {"po_id": "po-1"},
            "idempotency_key": "idem-unauth-1",
        },
    )
    assert esc.status_code == 200
    assert esc.json()["current_node"] == "ESCALATED"

    # Consequential write tool pauses for HITL approval
    start = client.post(
        "/api/v1/agent/start",
        json={
            "org_id": "org-A",
            "user_id": "u1",
            "role": "department_manager",
            "goal": "Approve PO-101",
            "tool_name": "approve_po",
            "tool_args": {"po_id": "po-101"},
            "idempotency_key": "idem-hitl-101",
        },
    )
    assert start.status_code == 200
    thread_id = start.json()["thread_id"]
    assert start.json()["current_node"] == "AWAITING_HUMAN_APPROVAL"
    assert start.json()["pending_approval"] is True

    # Human manager approves and resumes
    resumed = client.post(
        f"/api/v1/agent/{thread_id}/approve",
        json={"approver_id": "u-mgr-01", "approver_role": "department_manager", "approved": True},
    )
    assert resumed.status_code == 200
    assert resumed.json()["current_node"] == "COMPLETED"
    assert resumed.json()["result"]["status"] == "executed_after_human_approval"


def test_evaluation_harness_passes_threshold():
    report = run_evaluation()
    assert report["pass_rate"] == 1.0
