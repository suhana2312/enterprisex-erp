# Assessment 15 – ERP & Agentic Incident Simulation Runbook

## Scenario A: Partial Purchase-to-Pay Failure (Capstone Challenge)
- **Symptom**: Goods receipt succeeds, but journal posting fails mid-transaction (`SIMULATED_JOURNAL_FAILURE`).
- **Diagnosis**: Inspect `X-Correlation-ID` in `audit_trail` (`P2P_WORKFLOW_COMPENSATED`).
- **Verification**: Confirm `stock_ledger`, `invoices`, and `journal_entries` contain zero orphaned rows and PO remains `APPROVED`.
- **Prevention**: Automated regression test in `services/backend/tests/erp.test.ts`.

## Scenario B: Duplicate Invoice / Payment Posting
- **Symptom**: Client retries `POST /api/v1/finance/payments` or `execute-p2p` with the same `idempotencyKey`.
- **Containment**: Server enforces unique `(org_id, idempotency_key)` constraint and returns HTTP `409 Conflict` (`DUPLICATE_PAYMENT` / `DUPLICATE_INVOICE_POST`).

## Scenario C: AI Provider Outage or Prompt Injection Spike
- **Detection**: Spike in `ai_fallbacks_total` or `ai_blocked_total` on `/metrics` and `AI_PROMPT_INJECTION_BLOCKED` audit events.
- **Containment**: Toggle `AI_ENABLED=false` or `AI_PROVIDER=mock` to preserve core non-AI ERP operations.
- **Recovery**: Roll back prompt version in `app/prompts/registry.json` and re-run `python app/eval_harness.py` before re-enabling.
