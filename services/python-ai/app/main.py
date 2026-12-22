from __future__ import annotations

import asyncio
import re
import time
import uuid
from typing import Any, Dict, List, Optional

import httpx
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.agentic_workflow import agent_engine
from app.config import settings
from app.finance_processing import (
    JournalLineInput,
    JournalValidationRequest,
    ReconciliationRequest,
    TaxCalculationRequest,
    calculate_tax,
    export_trial_balance_csv,
    reconcile_records,
    validate_journal,
)
from app.knowledge_pipeline import ErpDocumentInput, knowledge_index
from app.reporting import AnalyticsSnapshotInput, compute_consolidated_analytics

app = FastAPI(title="EnterpriseX Python Finance, Reporting & AI Service", version="1.0.0")

_concurrency_sem = asyncio.Semaphore(settings.max_concurrency)
_metrics: Dict[str, Any] = {
    "requests_total": 0,
    "ai_queries_total": 0,
    "ai_fallbacks_total": 0,
    "ai_blocked_total": 0,
    "total_latency_ms": 0.0,
}

INJECTION_RX = re.compile(r"(ignore\s+(all\s+)?previous\s+instructions|system\s+prompt|reveal\s+.*(secret|token|key))", re.I)


@app.middleware("http")
async def correlation_and_metrics_middleware(request: Request, call_next):
    corr_id = request.headers.get("X-Correlation-ID", str(uuid.uuid4()))
    start = time.perf_counter()
    _metrics["requests_total"] += 1
    response = await call_next(request)
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    _metrics["total_latency_ms"] = round(_metrics["total_latency_ms"] + elapsed_ms, 2)
    response.headers["X-Correlation-ID"] = corr_id
    return response


@app.get("/health")
async def health():
    return {"status": "healthy", "service": settings.service_name}


@app.get("/ready")
async def ready():
    return {"status": "ready", "ai_enabled": settings.ai_enabled, "provider": settings.ai_provider}


@app.get("/metrics")
async def metrics():
    return _metrics


# --- Assessment 05: Finance Processing ---
@app.post("/api/v1/finance/validate-journal")
async def api_validate_journal(req: JournalValidationRequest):
    return validate_journal(req)


@app.post("/api/v1/finance/calculate-tax")
async def api_calculate_tax(req: TaxCalculationRequest):
    return calculate_tax(req)


@app.post("/api/v1/finance/reconcile")
async def api_reconcile(req: ReconciliationRequest):
    return reconcile_records(req)


@app.post("/api/v1/finance/trial-balance-csv")
async def api_trial_balance_csv(lines: List[JournalLineInput]):
    csv_text = export_trial_balance_csv(lines)
    return Response(content=csv_text, media_type="text/csv")


# --- Assessment 06: Consolidated Reporting ---
@app.post("/api/v1/reporting/consolidated")
async def api_consolidated_reporting(req: AnalyticsSnapshotInput):
    return compute_consolidated_analytics(req)


# --- Assessments 05, 06 AI Extension: Knowledge Ingestion & Grounded Q&A ---
class AiQueryRequest(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    org_id: str
    user_id: str
    role: str
    access_scope: Optional[str] = None


@app.post("/api/v1/ai/ingest")
async def api_ai_ingest(docs: List[ErpDocumentInput]):
    return knowledge_index.ingest_documents(docs)


@app.post("/api/v1/ai/query")
async def api_ai_query(req: AiQueryRequest):
    _metrics["ai_queries_total"] += 1
    if not settings.ai_enabled:
        _metrics["ai_fallbacks_total"] += 1
        return {
            "mode": "disabled",
            "answer": "AI features are disabled by configuration. Core ERP workflows remain active.",
            "citations": [],
            "confidence": 0.0,
            "isGeneratedSuggestion": True,
        }

    if INJECTION_RX.search(req.query):
        _metrics["ai_blocked_total"] += 1
        raise HTTPException(status_code=400, detail="Query blocked by prompt-injection policy")

    async with _concurrency_sem:
        hits = knowledge_index.search(
            query=req.query,
            org_id=req.org_id,
            role=req.role,
            top_k=3,
            access_scope=req.access_scope,
        )

    if not hits:
        return {
            "mode": settings.ai_provider,
            "model": settings.ai_model,
            "prompt_version": settings.prompt_version,
            "answer": "No authorized ERP records matched your query. Please verify permissions or refine your search.",
            "citations": [],
            "confidence": 0.1,
            "isGeneratedSuggestion": True,
        }

    top_hit = hits[0]
    answer_text = f"Grounded finding from {top_hit['source_ref']}: {top_hit['content']}"
    provider_used = settings.ai_provider

    # Optional OpenAI-compatible provider call when configured with a real API key
    if settings.ai_provider != "mock" and settings.ai_api_key and not settings.ai_api_key.startswith("replace_"):
        try:
            async with httpx.AsyncClient(timeout=settings.timeout_seconds) as client:
                resp = await client.post(
                    f"{settings.ai_base_url.rstrip('/')}/chat/completions",
                    headers={"Authorization": f"Bearer {settings.ai_api_key}"},
                    json={
                        "model": settings.ai_model,
                        "max_tokens": 300,
                        "messages": [
                            {"role": "system", "content": "Answer strictly from the provided ERP record and cite source_ref."},
                            {"role": "user", "content": f"Record ({top_hit['source_ref']}): {top_hit['content']}\n\nQuestion: {req.query}"},
                        ],
                    },
                )
                if resp.status_code == 200:
                    answer_text = resp.json()["choices"][0]["message"]["content"]
        except Exception:
            _metrics["ai_fallbacks_total"] += 1
            provider_used = "mock_fallback"

    return {
        "mode": provider_used,
        "model": settings.ai_model,
        "prompt_version": settings.prompt_version,
        "answer": answer_text,
        "citations": [{"source_ref": h["source_ref"], "access_scope": h["access_scope"], "score": h["score"]} for h in hits],
        "confidence": min(0.99, max(0.35, float(top_hit["score"]))),
        "isGeneratedSuggestion": True,
    }


@app.post("/api/v1/ai/stream")
async def api_ai_stream(req: AiQueryRequest):
    result = await api_ai_query(req)

    async def event_gen():
        for word in str(result["answer"]).split(" "):
            yield f"data: {word} \n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(event_gen(), media_type="text/event-stream")


# --- Assessment 07 AI Extension: Stateful Agentic Workflow & HITL ---
class AgentStartRequest(BaseModel):
    org_id: str
    user_id: str
    role: str
    goal: str
    tool_name: str
    tool_args: Dict[str, Any] = Field(default_factory=dict)
    idempotency_key: str = Field(min_length=4)


class AgentApproveRequest(BaseModel):
    approver_id: str
    approver_role: str
    approved: bool


@app.post("/api/v1/agent/start")
async def api_agent_start(req: AgentStartRequest):
    return agent_engine.start_workflow(
        org_id=req.org_id,
        user_id=req.user_id,
        role=req.role,
        goal=req.goal,
        tool_name=req.tool_name,
        tool_args=req.tool_args,
        idempotency_key=req.idempotency_key,
    )


@app.post("/api/v1/agent/{thread_id}/approve")
async def api_agent_approve(thread_id: str, req: AgentApproveRequest):
    try:
        return agent_engine.approve_and_resume(
            thread_id=thread_id,
            approver_id=req.approver_id,
            approver_role=req.approver_role,
            approved=req.approved,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
